import {
  Component,
  type ErrorInfo,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { createPortal, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinnedScene } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { SkeletonPose, Vec3 } from '@/domain/types';
import { degToRad } from './math';

export interface GoofyRiderRigProps {
  pose: SkeletonPose;
  showSkeletonOverlay: boolean;
  isErrorDemo?: boolean;
  ghostMode?: boolean;
}

const MODEL_URL = `${import.meta.env.BASE_URL}models/Xbot.glb`;

// Shared unit geometries for helmet, goggles, boots, and X-Ray internal skeleton
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 18);
const UNIT_SPHERE = new THREE.SphereGeometry(1, 22, 22);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

let cachedGoggleLensTexture: THREE.CanvasTexture | null = null;
let cachedFabricMaps: {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

/**
 * Generates high-resolution (1024x1024) procedural technical ripstop / Gore-Tex
 * fabric micro-weave bump and roughness maps (100% offline).
 */
function getRipstopFabricMaps(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null {
  if (cachedFabricMaps) return cachedFabricMaps;
  if (typeof document === 'undefined') return null;

  const size = 1024;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  if (!bCtx || !rCtx) return null;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  // Fine plain micro-weave threads (every 4px)
  bCtx.fillStyle = 'rgba(205, 205, 205, 0.28)';
  for (let i = 0; i < size; i += 4) {
    bCtx.fillRect(i, 0, 1, size);
    bCtx.fillRect(0, i, size, 1);
  }

  // Signature technical ripstop reinforcement grid (every 32px)
  for (let i = 0; i < size; i += 32) {
    bCtx.fillStyle = 'rgba(245, 245, 245, 0.45)';
    bCtx.fillRect(i, 0, 2, size);
    bCtx.fillRect(0, i, size, 2);
    bCtx.fillStyle = 'rgba(55, 55, 55, 0.25)';
    bCtx.fillRect(i + 2, 0, 1, size);
    bCtx.fillRect(0, i + 2, size, 1);

    rCtx.fillStyle = 'rgba(175, 175, 175, 0.45)';
    rCtx.fillRect(i, 0, 2, size);
    rCtx.fillRect(0, i, size, 2);
  }

  // Deterministic subtle textile fiber variation
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 18000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const bright = rand() > 0.5;
    bCtx.fillStyle = bright ? 'rgba(220,220,220,0.18)' : 'rgba(90,90,90,0.18)';
    bCtx.fillRect(x, y, 2, 2);
    rCtx.fillStyle = bright ? 'rgba(240,240,240,0.16)' : 'rgba(185,185,185,0.16)';
    rCtx.fillRect(x, y, 2, 2);
  }

  const configure = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  cachedFabricMaps = {
    bumpMap: configure(bumpCanvas),
    roughnessMap: configure(roughCanvas),
  };
  return cachedFabricMaps;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface GarmentMeshRecord {
  mesh: THREE.SkinnedMesh;
  depthPrepassMesh: THREE.SkinnedMesh | null;
  isJoints: boolean;
}

// Region bitmask for anatomical garment classification
const REGION_ARM = 1;
const REGION_LEG = 2;
const REGION_HEAD = 4;
const REGION_NECK = 8;

/**
 * Classifies each Mixamo bone index into anatomical garment regions once per skeleton.
 */
function buildBoneRegionTable(skeleton: THREE.Skeleton): Uint8Array {
  const table = new Uint8Array(skeleton.bones.length);
  for (let i = 0; i < skeleton.bones.length; i++) {
    const name = skeleton.bones[i].name;
    if (name.includes('Arm') || name.includes('Hand')) {
      table[i] = REGION_ARM;
    } else if (name.includes('UpLeg') || name.includes('Leg') || name.includes('Foot') || name.includes('Toe')) {
      table[i] = REGION_LEG;
    } else if (name.includes('Head') || name.includes('Eye')) {
      table[i] = REGION_HEAD;
    } else if (name.includes('Neck')) {
      table[i] = REGION_NECK;
    }
  }
  return table;
}

/**
 * Performs welded iterative Laplacian smoothing on a BufferGeometry so UV seams stay sealed,
 * eliminating robotic knee armor ledges, flaring shin cuffs, boxy crotch/pelvis edges,
 * rear lower-back flaps, and shoulder pinch creases.
 */
function applyWeldedLaplacianSmoothing(
  geom: THREE.BufferGeometry,
  origPositions: Float32Array,
  smoothStrengths: Float32Array,
  iterations: number,
  lambda: number,
): void {
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;

  // 1. Weld coincident vertices on a 1mm grid based on original rest coordinates
  const keyToWeld = new Map<string, number>();
  const vertToWeld = new Int32Array(count);
  let weldCount = 0;

  for (let i = 0; i < count; i++) {
    const kx = Math.round(origPositions[i * 3] * 1000);
    const ky = Math.round(origPositions[i * 3 + 1] * 1000);
    const kz = Math.round(origPositions[i * 3 + 2] * 1000);
    const key = `${kx},${ky},${kz}`;
    let wid = keyToWeld.get(key);
    if (wid === undefined) {
      wid = weldCount++;
      keyToWeld.set(key, wid);
    }
    vertToWeld[i] = wid;
  }

  // 2. Average sculpted positions & strengths per welded vertex
  const weldPos = new Float32Array(weldCount * 3);
  const weldNext = new Float32Array(weldCount * 3);
  const weldStr = new Float32Array(weldCount);
  const weldCounts = new Uint16Array(weldCount);

  for (let i = 0; i < count; i++) {
    const w = vertToWeld[i];
    weldPos[w * 3] += posAttr.getX(i);
    weldPos[w * 3 + 1] += posAttr.getY(i);
    weldPos[w * 3 + 2] += posAttr.getZ(i);
    weldStr[w] += smoothStrengths[i];
    weldCounts[w]++;
  }
  for (let w = 0; w < weldCount; w++) {
    const inv = 1 / Math.max(1, weldCounts[w]);
    weldPos[w * 3] *= inv;
    weldPos[w * 3 + 1] *= inv;
    weldPos[w * 3 + 2] *= inv;
    weldStr[w] *= inv;
  }

  // 3. Build welded adjacency graph from triangle indices
  const neighbors: number[][] = Array.from({ length: weldCount }, () => []);
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    const listA = neighbors[a];
    if (!listA.includes(b)) listA.push(b);
    const listB = neighbors[b];
    if (!listB.includes(a)) listB.push(a);
  };

  const indexAttr = geom.index;
  if (indexAttr) {
    const idxArr = indexAttr.array;
    for (let t = 0; t < idxArr.length; t += 3) {
      const a = vertToWeld[idxArr[t]];
      const b = vertToWeld[idxArr[t + 1]];
      const c = vertToWeld[idxArr[t + 2]];
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
    }
  } else {
    for (let t = 0; t < count; t += 3) {
      const a = vertToWeld[t];
      const b = vertToWeld[t + 1];
      const c = vertToWeld[t + 2];
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
    }
  }

  // 4. Iterative Laplacian smoothing
  for (let iter = 0; iter < iterations; iter++) {
    for (let w = 0; w < weldCount; w++) {
      const nbs = neighbors[w];
      const str = weldStr[w] * lambda;
      if (nbs.length === 0 || str <= 1e-4) {
        weldNext[w * 3] = weldPos[w * 3];
        weldNext[w * 3 + 1] = weldPos[w * 3 + 1];
        weldNext[w * 3 + 2] = weldPos[w * 3 + 2];
        continue;
      }
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (let k = 0; k < nbs.length; k++) {
        const nb = nbs[k];
        ax += weldPos[nb * 3];
        ay += weldPos[nb * 3 + 1];
        az += weldPos[nb * 3 + 2];
      }
      const invN = 1 / nbs.length;
      const cx = weldPos[w * 3];
      const cy = weldPos[w * 3 + 1];
      const cz = weldPos[w * 3 + 2];
      weldNext[w * 3] = cx + (ax * invN - cx) * str;
      weldNext[w * 3 + 1] = cy + (ay * invN - cy) * str;
      weldNext[w * 3 + 2] = cz + (az * invN - cz) * str;
    }
    weldPos.set(weldNext);
  }

  // 5. Write smoothed positions back & compute seamless welded normals
  for (let i = 0; i < count; i++) {
    const w = vertToWeld[i];
    posAttr.setXYZ(i, weldPos[w * 3], weldPos[w * 3 + 1], weldPos[w * 3 + 2]);
  }
  posAttr.needsUpdate = true;
  geom.computeVertexNormals();

  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  const weldNorm = new Float32Array(weldCount * 3);
  for (let i = 0; i < count; i++) {
    const w = vertToWeld[i];
    weldNorm[w * 3] += normAttr.getX(i);
    weldNorm[w * 3 + 1] += normAttr.getY(i);
    weldNorm[w * 3 + 2] += normAttr.getZ(i);
  }
  for (let w = 0; w < weldCount; w++) {
    const nx = weldNorm[w * 3];
    const ny = weldNorm[w * 3 + 1];
    const nz = weldNorm[w * 3 + 2];
    const len = Math.hypot(nx, ny, nz) || 1;
    weldNorm[w * 3] = nx / len;
    weldNorm[w * 3 + 1] = ny / len;
    weldNorm[w * 3 + 2] = nz / len;
  }
  for (let i = 0; i < count; i++) {
    const w = vertToWeld[i];
    normAttr.setXYZ(i, weldNorm[w * 3], weldNorm[w * 3 + 1], weldNorm[w * 3 + 2]);
  }
  normAttr.needsUpdate = true;
}

/**
 * Clones and sculpts an Xbot SkinnedMesh BufferGeometry in bind-pose space into a continuous,
 * tailored single-piece alpine snowboarder garment:
 * - Direct radial target-blending (pulls protruding knee armor caps, flaring shin cuffs, and rear
 *   lower-back flaps INWARD while filling recessed waist/crotch/joint gaps OUTWARD).
 * - Smooth hip-to-thigh cross-fade (eliminates boxy crotch/pelvis block completely).
 * - Welded 8-iteration Laplacian smoothing + averaged seam normals.
 * - Stores post-sculpted bind-pose coordinates (`aRestPos`) and anatomical weights (`aRegionWeights`)
 *   for razor-sharp fragment-level color blocking & zipper rendering.
 */
function sculptContinuousGarmentGeometry(mesh: THREE.SkinnedMesh): GarmentMeshRecord {
  const isJoints = mesh.name.includes('Joints');
  // Subtle -1.5mm radial bias on Beta_Joints where it overlaps Beta_Surface prevents z-fighting
  // while letting Beta_Joints seamlessly bridge the waist, knee, elbow, and shoulder gaps
  const radiusBias = isJoints ? -0.0015 : 0;
  const geom = mesh.geometry.clone();
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  const skinIdxAttr = geom.attributes.skinIndex as THREE.BufferAttribute | undefined;
  const skinWgtAttr = geom.attributes.skinWeight as THREE.BufferAttribute | undefined;

  const count = posAttr.count;
  const origPositions = new Float32Array(count * 3);
  const regionWeights = new Float32Array(count * 4);
  const smoothStrengths = new Float32Array(count);
  const boneRegions = mesh.skeleton ? buildBoneRegionTable(mesh.skeleton) : new Uint8Array(0);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    origPositions[i * 3] = x;
    origPositions[i * 3 + 1] = y;
    origPositions[i * 3 + 2] = z;

    const nx = normAttr ? normAttr.getX(i) : 0;
    const ny = normAttr ? normAttr.getY(i) : 0;
    const nz = normAttr ? normAttr.getZ(i) : 1;

    // Accumulate anatomical region weights from skinning attributes
    let wArm = 0;
    let wLeg = 0;
    let wHead = 0;
    let wNeck = 0;
    if (skinIdxAttr && skinWgtAttr && boneRegions.length > 0) {
      for (let k = 0; k < 4; k++) {
        const idx = skinIdxAttr.getComponent(i, k);
        const w = skinWgtAttr.getComponent(i, k);
        const flag = boneRegions[idx] ?? 0;
        if (flag === REGION_ARM) wArm += w;
        else if (flag === REGION_LEG) wLeg += w;
        else if (flag === REGION_HEAD) wHead += w;
        else if (flag === REGION_NECK) wNeck += w;
      }
    }

    regionWeights[i * 4] = wArm;
    regionWeights[i * 4 + 1] = wLeg;
    regionWeights[i * 4 + 2] = wHead;
    regionWeights[i * 4 + 3] = wNeck;

    const absX = Math.abs(x);
    let tx = x;
    let ty = y;
    let tz = z;

    if (wHead > 0.5 && y > 1.56) {
      // Keep skull tucked cleanly inside alpine helmet
      const tuck = smoothstep(1.58, 1.66, y) * -0.005;
      tx = x + nx * tuck;
      ty = y + ny * tuck;
      tz = z + nz * tuck;
      smoothStrengths[i] = 0;
    } else if (wArm > 0.32 && absX > 0.16) {
      // Smooth continuous tailored ski-jacket sleeves + raglan shoulder yoke
      const handMask = smoothstep(0.65, 0.71, absX);
      const ay = y - 1.434;
      const az = z + 0.048;
      const rCur = Math.hypot(ay, az);
      const armT = clamp((absX - 0.17) / 0.49, 0, 1);
      const rTarget = 0.076 * (1 - armT) + 0.056 * armT + radiusBias;
      const elbowProx = Math.exp(-Math.pow((absX - 0.43) / 0.075, 2));
      const fold = Math.sin(absX * 58 + y * 22 + z * 24) * 0.0022 * elbowProx;
      const blend = (1 - handMask) * smoothstep(0.16, 0.225, absX) * 0.92;

      if (rCur > 1e-4 && handMask < 0.99) {
        const rNew = rCur + (rTarget + fold - rCur) * blend;
        const scaleR = rNew / rCur;
        ty = 1.434 + ay * scaleR;
        tz = -0.048 + az * scaleR;
      }
      // Extra smoothing right across the shoulder-to-sleeve yoke junction
      const shoulderYokeZone = 1 - smoothstep(0.22, 0.30, absX);
      smoothStrengths[i] = (1 - handMask) * (0.65 + shoulderYokeZone * 0.35);
    } else if (y < 0.095) {
      // Keep Xbot foot tucked cleanly inside SculptedSnowboardBoot
      const footTuck = -0.007 * (1 - smoothstep(0.06, 0.095, y));
      tx = x + nx * footTuck;
      ty = y + ny * footTuck;
      tz = z + nz * footTuck;
      smoothStrengths[i] = 0;
    } else {
      // Compute smooth torso/pelvis straight-draping athletic jacket envelope
      const zCenter = 0.008;
      const collarMask = smoothstep(1.47, 1.54, y) * (1 - smoothstep(0.10, 0.16, absX));
      const shoulderSideFade = 1 - smoothstep(0.18, 0.25, absX);

      const hemToChest = clamp((y - 0.86) / 0.58, 0, 1);
      // Smooth athletic ski jacket cross-section: straight drape over hips, zero pinched waist, zero rear flap
      const envRx =
        0.212 - Math.sin(hemToChest * Math.PI) * 0.008 + smoothstep(0.80, 1.0, hemToChest) * 0.012 + radiusBias;
      const envRz = 0.136 - Math.sin(hemToChest * Math.PI) * 0.005 + radiusBias;
      const hemProx = Math.exp(-Math.pow((y - 1.0) / 0.08, 2));
      const torsoFold = Math.sin(y * 40 + x * 18) * Math.cos(z * 22) * 0.002 * hemProx;

      const ang = Math.atan2(z - zCenter, x);
      const rCurTorso = Math.hypot(x, z - zCenter);
      const envTargetX = Math.cos(ang) * (envRx + torsoFold);
      const envTargetZ = zCenter + Math.sin(ang) * (envRz + torsoFold);
      const torsoBlend = (1 - collarMask) * shoulderSideFade * 0.94;

      const torsoX = rCurTorso > 1e-4 ? x + (envTargetX - x) * torsoBlend : x;
      const torsoZ = rCurTorso > 1e-4 ? z + (envTargetZ - z) * torsoBlend : z;

      // Compute smooth straight-relaxed snow-pant leg cylinder envelope (zero knee armor ledge, zero flaring shin cuff)
      const side = x >= 0 ? 1 : -1;
      const legCx = side * (0.092 + smoothstep(0.50, 0.88, y) * 0.012);
      const legCz = 0.004 - smoothstep(0.55, 0.12, y) * 0.006;
      const lx = x - legCx;
      const lz = z - legCz;
      const rCurLeg = Math.hypot(lx, lz);
      const legT = clamp((y - 0.11) / 0.77, 0, 1);
      // Clean straight-relaxed alpine snow pant profile: ~0.088m at boot top -> ~0.114m at upper thigh
      const rLegTarget = 0.088 + legT * 0.026 + radiusBias;
      const kneeProx = Math.exp(-Math.pow((y - 0.52) / 0.09, 2));
      const kneeFold = Math.sin(y * 48 + x * 22 + z * 20) * 0.002 * kneeProx;
      const legBlend = smoothstep(0.095, 0.145, y) * 0.94;

      let legX = x;
      let legZ = z;
      if (rCurLeg > 1e-4) {
        const rLegNew = rCurLeg + (rLegTarget + kneeFold - rCurLeg) * legBlend;
        const scaleR = rLegNew / rCurLeg;
        legX = legCx + lx * scaleR;
        legZ = legCz + lz * scaleR;
        // Prevent inner-thigh vertices from crossing center plane near crotch
        if (side > 0 && legX < 0.006) legX = 0.006;
        if (side < 0 && legX > -0.006) legX = -0.006;
      }

      // Smooth hip-to-thigh cross-fade over y in [0.80, 0.94] so jacket hem drapes continuously into pants
      const legWeight = smoothstep(0.94, 0.80, y);
      tx = torsoX * (1 - legWeight) + legX * legWeight;
      tz = torsoZ * (1 - legWeight) + legZ * legWeight;

      // Strong smoothing on knees/shins, pelvis/crotch/rear-back, and shoulder yoke
      const isKneeShin = y >= 0.12 && y <= 0.74;
      const isPelvisHip = y >= 0.74 && y <= 1.08;
      const isShoulderYoke = y >= 1.32 && y <= 1.52 && absX >= 0.11;
      smoothStrengths[i] =
        collarMask > 0.5
          ? 0.35
          : isKneeShin || isPelvisHip || isShoulderYoke
            ? 1.0
            : 0.72;
    }

    posAttr.setXYZ(i, tx, ty, tz);
  }

  posAttr.needsUpdate = true;

  applyWeldedLaplacianSmoothing(geom, origPositions, smoothStrengths, 8, 0.48);

  // Store post-sculpted bind-pose rest coordinates & region weights for fragment-level shading
  const sculptedRest = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    sculptedRest[i * 3] = posAttr.getX(i);
    sculptedRest[i * 3 + 1] = posAttr.getY(i);
    sculptedRest[i * 3 + 2] = posAttr.getZ(i);
  }
  geom.setAttribute('aRestPos', new THREE.BufferAttribute(sculptedRest, 3));
  geom.setAttribute('aRegionWeights', new THREE.BufferAttribute(regionWeights, 4));

  mesh.geometry = geom;

  // Create paired depth-only prepass SkinnedMesh for BOTH Beta_Surface & Beta_Joints
  // (writes frontmost depth before translucent Ghost / X-Ray pass -> zero double-alpha overlap!)
  let depthPrepassMesh: THREE.SkinnedMesh | null = null;
  if (mesh.parent && mesh.skeleton) {
    const depthMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    depthPrepassMesh = new THREE.SkinnedMesh(geom, depthMat);
    depthPrepassMesh.name = `${mesh.name}_DepthPrepass`;
    depthPrepassMesh.bind(mesh.skeleton, mesh.bindMatrix);
    depthPrepassMesh.frustumCulled = false;
    depthPrepassMesh.visible = false;
    mesh.parent.add(depthPrepassMesh);
  }

  return { mesh, depthPrepassMesh, isJoints };
}

/**
 * Builds the opaque tailored ski-jacket & snow-pants MeshPhysicalMaterial with a fragment-level
 * `onBeforeCompile` shader so the glacier-white raglan yoke, slate seam piping, matte-navy body,
 * narrow center-front waterproof zipper placket, and charcoal snow pants are razor-sharp at pixel
 * resolution (zero per-vertex triangulation sawtooth).
 */
function createOpaqueGarmentMaterial(isErrorDemo: boolean): THREE.MeshPhysicalMaterial {
  const fabricMaps = getRipstopFabricMaps();
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    bumpMap: fabricMaps?.bumpMap ?? null,
    bumpScale: 0.0042,
    roughnessMap: fabricMaps?.roughnessMap ?? null,
    roughness: 0.85,
    metalness: 0.02,
    sheen: 0.28,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(isErrorDemo ? '#fda4af' : '#cbd5e1'),
    clearcoat: 0,
  });

  mat.userData.uIsErrorDemo = { value: isErrorDemo ? 1.0 : 0.0 };
  mat.customProgramCacheKey = () => 'alpine-garment-frag-v1';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uIsErrorDemo = mat.userData.uIsErrorDemo;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute vec3 aRestPos;
        attribute vec4 aRegionWeights;
        varying vec3 vRestPos;
        varying vec4 vRegionWeights;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vRestPos = aRestPos;
        vRegionWeights = aRegionWeights;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uIsErrorDemo;
        varying vec3 vRestPos;
        varying vec4 vRegionWeights;
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        {
          float x = vRestPos.x;
          float y = vRestPos.y;
          float z = vRestPos.z;
          float absX = abs(x);
          float wArm = vRegionWeights.x;
          float wHead = vRegionWeights.z;
          float wNeck = vRegionWeights.w;

          // Linear-space alpine colorway (normal vs error demo)
          vec3 glacierWhite = mix(vec3(0.86, 0.91, 0.96), vec3(0.96, 0.36, 0.44), uIsErrorDemo);
          vec3 seamPiping   = mix(vec3(0.24, 0.31, 0.40), vec3(0.26, 0.03, 0.09), uIsErrorDemo);
          vec3 alpineNavy   = mix(vec3(0.015, 0.032, 0.072), vec3(0.32, 0.02, 0.07), uIsErrorDemo);
          vec3 jacketHem    = mix(vec3(0.009, 0.018, 0.040), vec3(0.20, 0.015, 0.045), uIsErrorDemo);
          vec3 stormCollar  = mix(vec3(0.008, 0.014, 0.028), vec3(0.11, 0.01, 0.03), uIsErrorDemo);
          vec3 zipperTape   = mix(vec3(0.006, 0.010, 0.020), vec3(0.09, 0.008, 0.02), uIsErrorDemo);
          vec3 zipperTeeth  = mix(vec3(0.09, 0.13, 0.18), vec3(0.45, 0.14, 0.20), uIsErrorDemo);
          vec3 snowPants    = mix(vec3(0.026, 0.036, 0.052), vec3(0.22, 0.018, 0.04), uIsErrorDemo);
          vec3 cuffTrim     = mix(vec3(0.012, 0.016, 0.026), vec3(0.12, 0.01, 0.025), uIsErrorDemo);
          vec3 balaclava    = vec3(0.012, 0.018, 0.032);

          // Antialiased pixel-width helper
          float aaY = max(fwidth(y), 0.0012);
          float aaX = max(fwidth(absX), 0.0012);

          // 1. Snow pants base (y < 0.915) with crisp cuff trim near boot top
          float cuffMask = smoothstep(0.095, 0.105, y) * (1.0 - smoothstep(0.145, 0.155, y));
          vec3 pantsCol = mix(snowPants, cuffTrim, cuffMask);

          // 2. Jacket body (y >= 0.915): crisp raglan glacier-white upper yoke + slate piping + matte navy
          float raglanSeamY = 1.305 + max(0.0, absX - 0.145) * 0.42;
          float sleeveCapMask = 1.0 - smoothstep(0.235 - aaX, 0.245 + aaX, absX);
          float aboveSeam = smoothstep(raglanSeamY - aaY, raglanSeamY + aaY, y) * sleeveCapMask;
          float pipingBand = (1.0 - smoothstep(0.0022, 0.0022 + aaY, abs(y - raglanSeamY))) * sleeveCapMask;

          vec3 jacketCol = mix(alpineNavy, glacierWhite, aboveSeam);
          jacketCol = mix(jacketCol, seamPiping, pipingBand * 0.85);

          // Crisp subtle jacket bottom hem trim
          float hemBand = smoothstep(0.912, 0.918, y) * (1.0 - smoothstep(0.934, 0.942, y));
          jacketCol = mix(jacketCol, jacketHem, hemBand * (1.0 - smoothstep(0.25, 0.35, wArm)));

          // Razor-sharp narrow waterproof center-front zipper placket (torso front only)
          float frontMask = smoothstep(0.04, 0.07, z) * (1.0 - smoothstep(0.25, 0.45, wArm));
          float zipYMask = smoothstep(0.915, 0.922, y) * (1.0 - smoothstep(1.488, 1.496, y));
          float zipTapeMask = (1.0 - smoothstep(0.0068 - aaX, 0.0068 + aaX, absX)) * frontMask * zipYMask;
          float zipToothMask = (1.0 - smoothstep(0.0016 - aaX, 0.0016 + aaX, absX)) * frontMask * zipYMask;
          jacketCol = mix(jacketCol, zipperTape, zipTapeMask);
          jacketCol = mix(jacketCol, zipperTeeth, zipToothMask * 0.55);

          // Blend jacket hem over snow pants crisply at y = 0.915
          float jacketMask = smoothstep(0.915 - aaY, 0.915 + aaY, y);
          vec3 col = mix(pantsCol, jacketCol, jacketMask);

          // Storm collar at neck
          float collarMask = max(
            smoothstep(0.42, 0.58, wNeck),
            smoothstep(1.488 - aaY, 1.494 + aaY, y) * (1.0 - smoothstep(0.11, 0.125, absX))
          );
          col = mix(col, stormCollar, collarMask);

          // Dark balaclava on head inside helmet
          float headMask = smoothstep(0.45, 0.62, wHead) * smoothstep(1.555, 1.565, y);
          col = mix(col, balaclava, headMask);

          diffuseColor.rgb *= col;
        }
        `,
      );
  };

  return mat;
}

/**
 * Builds the continuous head-to-boot X-Ray translucent glass shell material with Fresnel rim
 * shading so the entire body silhouette (head, torso, arms, hips, thighs, knees, calves)
 * reads clearly even against bright white alpine snow.
 */
function createXRayGlassMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#334155',
    roughness: 0.28,
    metalness: 0.06,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
  });

  mat.customProgramCacheKey = () => 'alpine-xray-fresnel-v1';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
      #include <dithering_fragment>
      {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPosition);
        float fresnel = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 1.85);
        // Deepen slate-navy edge contour so head-to-boot garment reads cleanly over white snow
        vec3 rimColor = mix(vec3(0.08, 0.14, 0.24), vec3(0.16, 0.36, 0.56), fresnel);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, rimColor, fresnel * 0.78);
        gl_FragColor.a = clamp(0.24 + fresnel * 0.42, 0.22, 0.66);
      }
      `,
    );
  };

  return mat;
}

/**
 * Generates an offline procedural iridescent sapphire-to-orange panoramic reflection texture
 * for the curved ski goggles visor lens.
 */
function getIridescentGoggleTexture(): THREE.CanvasTexture | null {
  if (cachedGoggleLensTexture) return cachedGoggleLensTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const horiz = ctx.createLinearGradient(0, 0, 256, 0);
  horiz.addColorStop(0.0, '#0c4a6e');
  horiz.addColorStop(0.18, '#0284c7');
  horiz.addColorStop(0.38, '#38bdf8');
  horiz.addColorStop(0.54, '#f97316');
  horiz.addColorStop(0.68, '#fb923c');
  horiz.addColorStop(0.84, '#0284c7');
  horiz.addColorStop(1.0, '#0c4a6e');
  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, 256, 64);

  // Subtle vertical horizon sheen across the panoramic curve
  const vert = ctx.createLinearGradient(0, 0, 0, 64);
  vert.addColorStop(0.0, 'rgba(186, 230, 253, 0.45)');
  vert.addColorStop(0.38, 'rgba(255, 255, 255, 0.22)');
  vert.addColorStop(0.65, 'rgba(251, 146, 60, 0.18)');
  vert.addColorStop(1.0, 'rgba(12, 74, 110, 0.45)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedGoggleLensTexture = tex;
  return tex;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const POS_X = new THREE.Vector3(1, 0, 0);
const NEG_X = new THREE.Vector3(-1, 0, 0);
const IDENTITY_QUAT = new THREE.Quaternion();

interface RigBones {
  hips?: THREE.Bone;
  spine?: THREE.Bone;
  spine1?: THREE.Bone;
  spine2?: THREE.Bone;
  neck?: THREE.Bone;
  head?: THREE.Bone;
  leftUpLeg?: THREE.Bone;
  leftLeg?: THREE.Bone;
  leftFoot?: THREE.Bone;
  leftToeBase?: THREE.Bone;
  rightUpLeg?: THREE.Bone;
  rightLeg?: THREE.Bone;
  rightFoot?: THREE.Bone;
  rightToeBase?: THREE.Bone;
  leftShoulder?: THREE.Bone;
  leftArm?: THREE.Bone;
  leftForeArm?: THREE.Bone;
  leftHand?: THREE.Bone;
  rightShoulder?: THREE.Bone;
  rightArm?: THREE.Bone;
  rightForeArm?: THREE.Bone;
  rightHand?: THREE.Bone;
}

/**
 * Converts a board-local Vec3 (+X Nose/Right, +Y Up, +Z Heel, -Z Toe)
 * into Xbot local space (before the 180° Y rotation on the rig root).
 */
function toXbotMeters(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(-v.x, v.y, -v.z);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function findBone(root: THREE.Object3D, suffix: string): THREE.Bone | undefined {
  let found: THREE.Bone | undefined;
  root.traverse((obj) => {
    if (found) return;
    if ((obj as THREE.Bone).isBone) {
      const clean = obj.name.replace(/:/g, '');
      if (clean.endsWith(suffix)) {
        found = obj as THREE.Bone;
      }
    }
  });
  return found;
}

/**
 * Analytical 2-bone IK solver for a leg in Xbot-space (meters).
 * Guarantees exact foot locking to the binding target with zero knee twist.
 */
function solveLegIK(params: {
  upLeg: THREE.Bone;
  leg: THREE.Bone;
  foot: THREE.Bone;
  hipsWorldPos: THREE.Vector3;
  hipsWorldQuat: THREE.Quaternion;
  ankleTarget: THREE.Vector3;
  poleTarget: THREE.Vector3;
  stanceAngleDeg: number;
  armatureScale: number;
}) {
  const {
    upLeg,
    leg,
    foot,
    hipsWorldPos,
    hipsWorldQuat,
    ankleTarget,
    poleTarget,
    stanceAngleDeg,
    armatureScale,
  } = params;

  const thighLen = Math.max(leg.position.length() * armatureScale, 0.35);
  const shinLen = Math.max(foot.position.length() * armatureScale, 0.35);

  // Hip joint position in Xbot-space (meters)
  const hipOffset = upLeg.position.clone().multiplyScalar(armatureScale).applyQuaternion(hipsWorldQuat);
  const hipPos = hipsWorldPos.clone().add(hipOffset);

  const hipToAnkle = ankleTarget.clone().sub(hipPos);
  const maxReach = (thighLen + shinLen) * 0.992;
  const dist = clamp(hipToAnkle.length(), 0.14, maxReach);
  const dir = hipToAnkle.lengthSq() > 1e-6 ? hipToAnkle.clone().normalize() : new THREE.Vector3(0, -1, 0);

  // Law of cosines for thigh angle relative to hip->ankle line
  const cosAlpha = clamp(
    (thighLen * thighLen + dist * dist - shinLen * shinLen) / (2 * thighLen * dist),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Pole direction (kneecap bends toward poleTarget, biased forward +Z in Xbot-space)
  const poleVec = poleTarget.clone().sub(hipPos);
  poleVec.z += 0.32;
  const bendDir = poleVec.sub(dir.clone().multiplyScalar(poleVec.dot(dir)));
  if (bendDir.lengthSq() < 1e-5) {
    bendDir.set(0, 0, 1).sub(dir.clone().multiplyScalar(dir.z));
  }
  bendDir.normalize();

  // Exact knee joint position in Xbot-space
  const kneePos = hipPos
    .clone()
    .addScaledVector(dir, thighLen * cosAlpha)
    .addScaledVector(bendDir, thighLen * sinAlpha);

  // Build twist-free thigh world basis (-Y along thigh, +Z kneecap forward, +X = Y x Z)
  const thighDown = kneePos.clone().sub(hipPos).normalize();
  const thighUp = thighDown.clone().negate();
  const thighFwdRaw = bendDir.clone().sub(thighUp.clone().multiplyScalar(bendDir.dot(thighUp)));
  const thighFwd =
    thighFwdRaw.lengthSq() > 1e-5 ? thighFwdRaw.normalize() : new THREE.Vector3(0, 0, 1);
  const thighLeft = new THREE.Vector3().crossVectors(thighUp, thighFwd).normalize();
  const thighFwdOrtho = new THREE.Vector3().crossVectors(thighLeft, thighUp).normalize();

  const thighWorldQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(thighLeft, thighUp, thighFwdOrtho),
  );
  upLeg.quaternion.copy(hipsWorldQuat).invert().multiply(thighWorldQuat);

  // Build shin world basis preserving the exact knee hinge axis (thighLeft)
  const shinDown = ankleTarget.clone().sub(kneePos).normalize();
  const shinUp = shinDown.clone().negate();
  const shinFwd = new THREE.Vector3().crossVectors(thighLeft, shinUp);
  if (shinFwd.lengthSq() < 1e-5) {
    shinFwd.copy(thighFwdOrtho);
  } else {
    shinFwd.normalize();
  }
  const shinLeft = new THREE.Vector3().crossVectors(shinUp, shinFwd).normalize();
  const shinWorldQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(shinLeft, shinUp, shinFwd),
  );
  leg.quaternion.copy(thighWorldQuat).invert().multiply(shinWorldQuat);

  // Lock foot flat on the snowboard deck at exact Goofy duck-stance binding angle (+15° right / -9° left)
  const footWorldQuat = new THREE.Quaternion().setFromAxisAngle(UP_AXIS, -degToRad(stanceAngleDeg));
  foot.quaternion.copy(shinWorldQuat).invert().multiply(footWorldQuat);
}

/**
 * Retargets a single 2-bone arm chain (Arm -> ForeArm) from board-local SkeletonPose points.
 */
function solveArmChain(params: {
  arm: THREE.Bone;
  foreArm: THREE.Bone;
  parentWorldQuat: THREE.Quaternion;
  restAxis: THREE.Vector3;
  shoulderPos: Vec3;
  elbowPos: Vec3;
  handPos: Vec3;
}) {
  const { arm, foreArm, parentWorldQuat, restAxis, shoulderPos, elbowPos, handPos } = params;

  const upperDir = toXbotMeters(elbowPos).sub(toXbotMeters(shoulderPos));
  const foreDir = toXbotMeters(handPos).sub(toXbotMeters(elbowPos));
  if (upperDir.lengthSq() < 1e-6 || foreDir.lengthSq() < 1e-6) return;
  upperDir.normalize();
  foreDir.normalize();

  const invParent = parentWorldQuat.clone().invert();
  const localUpper = upperDir.clone().applyQuaternion(invParent).normalize();
  arm.quaternion.setFromUnitVectors(restAxis, localUpper);

  const armWorldQuat = parentWorldQuat.clone().multiply(arm.quaternion);
  const localFore = foreDir.clone().applyQuaternion(armWorldQuat.clone().invert()).normalize();
  foreArm.quaternion.setFromUnitVectors(restAxis, localFore);
}

function GearMaterial({
  color,
  roughness = 0.72,
  metalness = 0.05,
  clearcoat = 0,
  sheen = 0.35,
  xray,
  ghostMode,
}: {
  color: string;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  sheen?: number;
  primary?: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const resolvedColor = ghostMode ? '#be123c' : xray ? '#334155' : color;
  const opacity = ghostMode ? 0.54 : xray ? 0.3 : 1;

  return (
    <meshPhysicalMaterial
      key={ghostMode ? 'ghost' : xray ? 'xray' : 'opaque'}
      color={resolvedColor}
      roughness={xray ? 0.28 : ghostMode ? 0.48 : roughness}
      metalness={xray ? 0.06 : ghostMode ? 0.04 : metalness}
      sheen={isTranslucent ? 0 : sheen}
      sheenRoughness={0.62}
      clearcoat={isTranslucent ? 0 : clearcoat}
      clearcoatRoughness={0.22}
      emissive={ghostMode ? '#881337' : '#000000'}
      emissiveIntensity={ghostMode ? 0.14 : 0}
      transparent={isTranslucent}
      opacity={opacity}
      depthWrite={!isTranslucent}
      depthFunc={isTranslucent ? THREE.LessEqualDepth : THREE.LessEqualDepth}
    />
  );
}

/**
 * Sculpted insulated dark snowboard mitten/glove portaled onto LeftHand / RightHand bone,
 * occluding the splayed 5-finger robot hand in both normal clad mode AND Crimson Ghost mode.
 */
function SnowboardMitten({
  handDir,
  isErrorDemo,
  ghostMode = false,
}: {
  handDir: THREE.Vector3;
  isErrorDemo: boolean;
  ghostMode?: boolean;
}) {
  const quat = useMemo(() => {
    const dir = handDir.lengthSq() > 1e-4 ? handDir.clone().normalize() : UP_AXIS;
    return new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
  }, [handDir]);

  const shellColor = isErrorDemo ? '#881337' : '#111827';
  const cuffColor = isErrorDemo ? '#4c0519' : '#1e293b';
  const accentColor = isErrorDemo ? '#fda4af' : '#334155';

  if (ghostMode) {
    return (
      <group quaternion={quat}>
        {/* Depth-only prepass (renderOrder 1) + single-surface crimson translucent pass (renderOrder 2) */}
        <mesh position={[0, 8.0, 0.4]} scale={[5.6, 9.2, 4.4]} geometry={UNIT_SPHERE} renderOrder={1}>
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh position={[0, 8.0, 0.4]} scale={[5.6, 9.2, 4.4]} geometry={UNIT_SPHERE} renderOrder={2}>
          <GearMaterial color="#be123c" xray={false} ghostMode />
        </mesh>
        <mesh position={[0, -1.8, 0]} renderOrder={1}>
          <cylinderGeometry args={[5.5, 6.1, 10.2, 16]} />
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh position={[0, -1.8, 0]} renderOrder={2}>
          <cylinderGeometry args={[5.5, 6.1, 10.2, 16]} />
          <GearMaterial color="#be123c" xray={false} ghostMode />
        </mesh>
      </group>
    );
  }

  return (
    <group quaternion={quat}>
      {/* Insulated gauntlet wrist cuff overlapping navy sleeve */}
      <mesh position={[0, -1.8, 0]} castShadow>
        <cylinderGeometry args={[5.5, 6.1, 10.2, 18]} />
        <meshPhysicalMaterial color={cuffColor} roughness={0.88} metalness={0.03} sheen={0.25} />
      </mesh>
      {/* Subtle matte cinch strap */}
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[5.75, 5.75, 1.6, 18]} />
        <meshStandardMaterial color={accentColor} roughness={0.62} />
      </mesh>
      {/* Rounded insulated mitten body */}
      <mesh position={[0, 8.2, 0.4]} scale={[5.6, 8.8, 4.3]} geometry={UNIT_SPHERE} castShadow>
        <meshPhysicalMaterial color={shellColor} roughness={0.84} metalness={0.03} sheen={0.22} />
      </mesh>
      {/* Sculpted insulated thumb contour */}
      <mesh
        position={[3.8, 6.2, 2.5]}
        rotation={[0.25, 0, -0.52]}
        scale={[2.4, 4.4, 2.3]}
        geometry={UNIT_SPHERE}
        castShadow
      >
        <meshPhysicalMaterial color={shellColor} roughness={0.84} metalness={0.03} />
      </mesh>
    </group>
  );
}

/**
 * Sculpted matte-dark storm neck gaiter & contoured lower-face chin/jaw fleece shield
 * portaled onto the Neck bone, with subtle two-tone contour separation for clean chin/jaw readability.
 */
function AlpineNeckGaiter({
  isErrorDemo,
  ghostMode = false,
}: {
  isErrorDemo: boolean;
  ghostMode?: boolean;
}) {
  if (ghostMode) {
    return (
      <group name="alpine-neck-gaiter" position={[0, 4.2, 0.5]} scale={100}>
        <mesh position={[0, 0.015, 0.005]} renderOrder={1}>
          <cylinderGeometry args={[0.088, 0.104, 0.135, 20]} />
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh position={[0, 0.015, 0.005]} renderOrder={2}>
          <cylinderGeometry args={[0.088, 0.104, 0.135, 20]} />
          <GearMaterial color="#be123c" xray={false} ghostMode />
        </mesh>
      </group>
    );
  }

  const neckTubeColor = isErrorDemo ? '#4c0519' : '#0f172a';
  const chinContourColor = isErrorDemo ? '#6b1029' : '#1e293b';
  const seamRimColor = isErrorDemo ? '#881337' : '#334155';

  return (
    <group name="alpine-neck-gaiter" position={[0, 4.2, 0.5]} scale={100}>
      {/* Fitted storm neck gaiter tube */}
      <mesh position={[0, 0.006, 0]} castShadow>
        <cylinderGeometry args={[0.088, 0.106, 0.132, 24]} />
        <meshPhysicalMaterial
          color={neckTubeColor}
          roughness={0.92}
          metalness={0.02}
          sheen={0.18}
        />
      </mesh>
      {/* Subtle sculpted jawline contour fold separating neck from lower face */}
      <mesh position={[0, 0.044, 0.014]} rotation={[0.22, 0, 0]}>
        <torusGeometry args={[0.082, 0.007, 10, 24]} />
        <meshStandardMaterial color={seamRimColor} roughness={0.85} />
      </mesh>
      {/* Contoured lower-face chin/jaw fleece shield meeting the goggle lower rim */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.072, 0.024]}
        scale={[0.087, 0.066, 0.086]}
        castShadow
      >
        <meshPhysicalMaterial
          color={chinContourColor}
          roughness={0.84}
          metalness={0.02}
          sheen={0.32}
          sheenColor="#64748b"
        />
      </mesh>
    </group>
  );
}

/**
 * Matte white alpine helmet with sleek brim + iridescent sapphire-orange panoramic curved ski goggles
 * + elastic goggle strap parented directly to Head bone.
 * In Ghost & X-Ray modes, preserves helmet + brim + panoramic goggles silhouette using a depth-only
 * prepass before the translucent pass so there are zero double-alpha overlap seams.
 */
function HeadMountedAlpineHelmet({
  isErrorDemo,
  xray,
  ghostMode,
}: {
  isErrorDemo: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const goggleLensMap = useMemo(() => getIridescentGoggleTexture(), []);
  const depthOrder = xray ? 2 : 1;
  const colorOrder = xray ? 3 : 2;

  return (
    <group name="alpine-ski-helmet" position={[0, 8.6, 1.0]} scale={100}>
      {/* Depth-only prepass for helmet + brim + goggles in translucent Ghost/X-Ray modes */}
      {isTranslucent && (
        <>
          <mesh
            geometry={UNIT_SPHERE}
            position={[0, 0.02, -0.008]}
            scale={[0.123, 0.126, 0.135]}
            renderOrder={depthOrder}
          >
            <meshBasicMaterial colorWrite={false} depthWrite />
          </mesh>
          <mesh
            position={[0, 0.032, 0.095]}
            rotation={[0.24, 0, 0]}
            scale={[0.112, 0.018, 0.058]}
            geometry={UNIT_SPHERE}
            renderOrder={depthOrder}
          >
            <meshBasicMaterial colorWrite={false} depthWrite />
          </mesh>
          <mesh position={[0, -0.014, 0.058]} scale={[0.112, 0.062, 0.088]} renderOrder={depthOrder}>
            <cylinderGeometry args={[1, 1, 1, 24, 1, true, -Math.PI * 0.4, Math.PI * 0.8]} />
            <meshBasicMaterial colorWrite={false} depthWrite side={THREE.DoubleSide} />
          </mesh>
        </>
      )}

      {/* Sculpted matte alpine-white half-shell helmet */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.02, -0.008]}
        scale={[0.123, 0.126, 0.135]}
        castShadow={!isTranslucent}
        renderOrder={isTranslucent ? colorOrder : 0}
      >
        <GearMaterial
          color={isErrorDemo ? '#be123c' : '#f8fafc'}
          roughness={0.64}
          metalness={0.02}
          clearcoat={0.08}
          sheen={0.18}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Sculpted front helmet brim — preserved in BOTH normal and Ghost/X-Ray modes for silhouette parity */}
      <mesh
        position={[0, 0.032, 0.095]}
        rotation={[0.24, 0, 0]}
        scale={[0.112, 0.018, 0.058]}
        geometry={UNIT_SPHERE}
        castShadow={!isTranslucent}
        renderOrder={isTranslucent ? colorOrder : 0}
      >
        <GearMaterial
          color={isErrorDemo ? '#be123c' : '#f8fafc'}
          roughness={0.64}
          metalness={0.02}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Secondary opaque helmet details (ear pads, top vent, strap, goggle frame) */}
      {!isTranslucent && (
        <>
          {/* Matte dark lower ear protection pads */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[-0.112, -0.032, -0.012]}
            scale={[0.026, 0.052, 0.048]}
          >
            <meshStandardMaterial color="#1e293b" roughness={0.86} />
          </mesh>
          <mesh
            geometry={UNIT_SPHERE}
            position={[0.112, -0.032, -0.012]}
            scale={[0.026, 0.052, 0.048]}
          >
            <meshStandardMaterial color="#1e293b" roughness={0.86} />
          </mesh>

          {/* Subtle recessed matte slate top vent channel */}
          <mesh position={[0, 0.132, -0.014]} scale={[0.018, 0.008, 0.11]} geometry={UNIT_BOX}>
            <meshStandardMaterial color={isErrorDemo ? '#881337' : '#334155'} roughness={0.75} />
          </mesh>

          {/* Elastic goggle strap wrapping cleanly around helmet */}
          <mesh position={[0, -0.008, -0.01]} scale={[0.127, 0.034, 0.137]} geometry={UNIT_CYLINDER}>
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>

          {/* Matte dark curved panoramic goggle frame housing */}
          <mesh position={[0, -0.014, 0.052]} scale={[0.114, 0.068, 0.088]}>
            <cylinderGeometry args={[1, 1, 1, 28, 1, true, -Math.PI * 0.42, Math.PI * 0.84]} />
            <meshStandardMaterial color="#0f172a" roughness={0.76} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}

      {/* Iridescent sapphire-orange panoramic curved dual-lens ski goggles */}
      <mesh
        position={[0, -0.014, 0.058]}
        scale={[0.108, 0.058, 0.086]}
        renderOrder={isTranslucent ? colorOrder : 0}
      >
        <cylinderGeometry args={[1, 1, 1, 28, 1, true, -Math.PI * 0.39, Math.PI * 0.78]} />
        <meshPhysicalMaterial
          key={ghostMode ? 'goggle-ghost' : xray ? 'goggle-xray' : 'goggle-opaque'}
          map={!isTranslucent ? goggleLensMap : null}
          color={ghostMode ? '#fb7185' : isTranslucent ? '#0ea5e9' : '#ffffff'}
          emissive={ghostMode ? '#9f1239' : '#f97316'}
          emissiveIntensity={ghostMode ? 0.16 : xray ? 0.12 : 0.12}
          metalness={isTranslucent ? 0.22 : 0.84}
          roughness={0.08}
          clearcoat={isTranslucent ? 0 : 1}
          clearcoatRoughness={0.04}
          iridescence={isTranslucent ? 0 : 1}
          iridescenceIOR={1.42}
          iridescenceThicknessRange={[180, 480]}
          side={THREE.DoubleSide}
          transparent={isTranslucent}
          opacity={ghostMode ? 0.64 : xray ? 0.34 : 1}
          depthWrite={!isTranslucent}
        />
      </mesh>
    </group>
  );
}

/**
 * Sculpted rounded snowboard boots locked at Goofy duck-stance binding angles (+15° right / -9° left)
 * with contoured toe-box, instep vamp, highback cuff, and BOA strap — pant cuffs drape cleanly onto the tops.
 */
function SculptedSnowboardBoot({
  ankle,
  stanceAngleDeg,
  isLead,
  xray,
  ghostMode,
}: {
  ankle: Vec3;
  stanceAngleDeg: number;
  isLead: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const accentColor = isLead ? '#38bdf8' : '#ea580c';
  const depthOrder = xray ? 2 : 1;
  const colorOrder = xray ? 3 : 2;

  return (
    <group position={[ankle.x, ankle.y, ankle.z]} rotation={[0, -degToRad(stanceAngleDeg), 0]}>
      {/* Depth-only prepass for translucent Ghost / X-Ray boot silhouette */}
      {isTranslucent && (
        <mesh
          geometry={UNIT_SPHERE}
          position={[0, 0.032, -0.022]}
          scale={[0.062, 0.054, 0.132]}
          renderOrder={depthOrder}
        >
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
      )}

      {/* Primary sculpted rounded boot foot-shell (single unified silhouette in X-Ray/Ghost) */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.032, -0.022]}
        scale={[0.062, 0.054, 0.132]}
        castShadow={!isTranslucent}
        renderOrder={isTranslucent ? colorOrder : 0}
      >
        <GearMaterial
          color="#1e293b"
          roughness={0.72}
          metalness={0.05}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Secondary sculpted boot details (hidden in X-Ray/Ghost to prevent double-alpha seams) */}
      {!isTranslucent && (
        <>
          {/* Rugged lugged rubber outsole flush on binding baseplate */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[0, -0.014, -0.02]}
            scale={[0.065, 0.022, 0.138]}
            castShadow
          >
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>
          {/* Rounded reinforced toe-box bumper (-Z toe side) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[0, 0.026, -0.118]}
            scale={[0.056, 0.044, 0.052]}
            castShadow
          >
            <meshStandardMaterial color="#0f172a" roughness={0.62} />
          </mesh>
          {/* Contoured upper ankle cuff & tongue meeting the snow-pant cuff cleanly */}
          <mesh
            position={[0, 0.102, 0.012]}
            rotation={[-0.08, 0, 0]}
            castShadow
          >
            <cylinderGeometry args={[0.064, 0.066, 0.135, 20]} />
            <meshPhysicalMaterial color="#334155" roughness={0.76} metalness={0.04} />
          </mesh>
          {/* Sculpted heel counter (+Z heel side) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[0, 0.045, 0.072]}
            scale={[0.058, 0.055, 0.046]}
            castShadow
          >
            <meshStandardMaterial color="#0f172a" roughness={0.68} />
          </mesh>
          {/* BOA power strap & Goofy lead/rear color accent */}
          <mesh position={[0, 0.086, -0.004]} rotation={[0.12, 0, 0]}>
            <cylinderGeometry args={[0.068, 0.068, 0.024, 20]} />
            <meshStandardMaterial color={accentColor} roughness={0.42} />
          </mesh>
        </>
      )}
    </group>
  );
}

interface XRaySegmentDef {
  from: keyof RigBones;
  to: keyof RigBones;
  radius: number;
  color: string;
}

interface XRayJointDef {
  bone: keyof RigBones;
  radius: number;
  color: string;
}

const XRAY_SEGMENTS: XRaySegmentDef[] = [
  { from: 'hips', to: 'spine2', radius: 0.02, color: '#38bdf8' },
  { from: 'spine2', to: 'head', radius: 0.015, color: '#38bdf8' },
  { from: 'leftShoulder', to: 'rightShoulder', radius: 0.015, color: '#38bdf8' },
  { from: 'rightFoot', to: 'rightLeg', radius: 0.016, color: '#0ea5e9' },
  { from: 'rightLeg', to: 'rightUpLeg', radius: 0.018, color: '#0ea5e9' },
  { from: 'rightUpLeg', to: 'hips', radius: 0.016, color: '#0ea5e9' },
  { from: 'leftFoot', to: 'leftLeg', radius: 0.016, color: '#f59e0b' },
  { from: 'leftLeg', to: 'leftUpLeg', radius: 0.018, color: '#f59e0b' },
  { from: 'leftUpLeg', to: 'hips', radius: 0.016, color: '#f59e0b' },
  { from: 'rightShoulder', to: 'rightArm', radius: 0.013, color: '#38bdf8' },
  { from: 'rightArm', to: 'rightForeArm', radius: 0.013, color: '#38bdf8' },
  { from: 'rightForeArm', to: 'rightHand', radius: 0.011, color: '#38bdf8' },
  { from: 'leftShoulder', to: 'leftArm', radius: 0.013, color: '#38bdf8' },
  { from: 'leftArm', to: 'leftForeArm', radius: 0.013, color: '#38bdf8' },
  { from: 'leftForeArm', to: 'leftHand', radius: 0.011, color: '#38bdf8' },
];

const XRAY_JOINTS: XRayJointDef[] = [
  { bone: 'hips', radius: 0.036, color: '#38bdf8' },
  { bone: 'spine2', radius: 0.034, color: '#38bdf8' },
  { bone: 'head', radius: 0.028, color: '#38bdf8' },
  { bone: 'rightLeg', radius: 0.028, color: '#0ea5e9' },
  { bone: 'leftLeg', radius: 0.028, color: '#f59e0b' },
  { bone: 'rightArm', radius: 0.024, color: '#38bdf8' },
  { bone: 'leftArm', radius: 0.024, color: '#38bdf8' },
  { bone: 'rightForeArm', radius: 0.02, color: '#38bdf8' },
  { bone: 'leftForeArm', radius: 0.02, color: '#38bdf8' },
];

class RiderModelErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Gracefully fall back if Xbot.glb fails to load
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

/**
 * Rigged GLTF humanoid SkinnedMesh driven in real time by SkeletonPose via
 * 2-bone foot-locking IK + full-body spine/arm/head bone retargeting.
 */
function RiggedXbotHumanoid({
  pose,
  xray,
  isErrorDemo,
  ghostMode,
}: {
  pose: SkeletonPose;
  xray: boolean;
  isErrorDemo: boolean;
  ghostMode: boolean;
}) {
  const gltf = useGLTF(MODEL_URL);
  const { invalidate } = useThree();
  const xraySegRefs = useRef<(THREE.Mesh | null)[]>([]);
  const xrayJointRefs = useRef<(THREE.Mesh | null)[]>([]);

  // Clone the skinned hierarchy per rig instance & sculpt continuous single-piece garment geometry
  const { clonedScene, bones, armatureScale, garmentRecords } = useMemo(() => {
    const cloned = cloneSkinnedScene(gltf.scene);
    const armature = cloned.getObjectByName('Armature');
    const scale = armature ? armature.scale.y : 0.01;

    const rigBones: RigBones = {
      hips: findBone(cloned, 'Hips'),
      spine: findBone(cloned, 'Spine'),
      spine1: findBone(cloned, 'Spine1'),
      spine2: findBone(cloned, 'Spine2'),
      neck: findBone(cloned, 'Neck'),
      head: findBone(cloned, 'Head'),
      leftUpLeg: findBone(cloned, 'LeftUpLeg'),
      leftLeg: findBone(cloned, 'LeftLeg'),
      leftFoot: findBone(cloned, 'LeftFoot'),
      leftToeBase: findBone(cloned, 'LeftToeBase'),
      rightUpLeg: findBone(cloned, 'RightUpLeg'),
      rightLeg: findBone(cloned, 'RightLeg'),
      rightFoot: findBone(cloned, 'RightFoot'),
      rightToeBase: findBone(cloned, 'RightToeBase'),
      leftShoulder: findBone(cloned, 'LeftShoulder'),
      leftArm: findBone(cloned, 'LeftArm'),
      leftForeArm: findBone(cloned, 'LeftForeArm'),
      leftHand: findBone(cloned, 'LeftHand'),
      rightShoulder: findBone(cloned, 'RightShoulder'),
      rightArm: findBone(cloned, 'RightArm'),
      rightForeArm: findBone(cloned, 'RightForeArm'),
      rightHand: findBone(cloned, 'RightHand'),
    };

    const skinnedMeshes: THREE.SkinnedMesh[] = [];
    cloned.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedMeshes.push(obj as THREE.SkinnedMesh);
      }
    });
    const records: GarmentMeshRecord[] = skinnedMeshes.map((skinned) =>
      sculptContinuousGarmentGeometry(skinned),
    );

    return {
      clonedScene: cloned,
      bones: rigBones,
      armatureScale: scale,
      garmentRecords: records,
    };
  }, [gltf.scene]);

  // Dispose cloned Skeleton.boneTexture, depth prepass material, and sculpted BufferGeometry cleanly on unmount
  useEffect(() => {
    return () => {
      for (const rec of garmentRecords) {
        rec.mesh.geometry.dispose();
        rec.mesh.skeleton?.dispose();
        if (rec.depthPrepassMesh) {
          (rec.depthPrepassMesh.material as THREE.Material).dispose();
        }
      }
    };
  }, [garmentRecords]);

  // Allocate & dispose fragment-crisp opaque, single-surface crimson ghost, or Fresnel X-Ray glass materials
  useEffect(() => {
    const isTranslucent = ghostMode || xray;
    const castShadows = !isTranslucent;

    let surfaceMat: THREE.MeshPhysicalMaterial;
    if (ghostMode) {
      surfaceMat = new THREE.MeshPhysicalMaterial({
        color: '#be123c',
        roughness: 0.48,
        metalness: 0.04,
        emissive: new THREE.Color('#881337'),
        emissiveIntensity: 0.14,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
        depthFunc: THREE.LessEqualDepth,
      });
    } else if (xray) {
      surfaceMat = createXRayGlassMaterial();
    } else {
      surfaceMat = createOpaqueGarmentMaterial(isErrorDemo);
    }

    for (const rec of garmentRecords) {
      const { mesh, depthPrepassMesh } = rec;
      mesh.visible = true;
      mesh.material = surfaceMat;
      mesh.castShadow = castShadows;
      mesh.receiveShadow = castShadows;
      mesh.frustumCulled = false;
      mesh.renderOrder = ghostMode ? 2 : xray ? 3 : 0;

      if (depthPrepassMesh) {
        // Depth-only prepass renders before translucent color pass (after internal X-Ray skeleton at order 1)
        depthPrepassMesh.visible = isTranslucent;
        depthPrepassMesh.renderOrder = ghostMode ? 1 : 2;
      }
    }
    invalidate();

    return () => {
      surfaceMat.dispose();
    };
  }, [garmentRecords, ghostMode, xray, isErrorDemo, invalidate]);

  // Pre-compute hand forward directions from child finger bones for mitten alignment
  const { leftHandDir, rightHandDir } = useMemo(() => {
    const computeHandDir = (handBone: THREE.Bone | undefined, fallback: THREE.Vector3) => {
      if (!handBone || handBone.children.length === 0) return fallback.clone();
      const midFinger =
        handBone.children.find((c) => c.name.includes('Middle')) ?? handBone.children[0];
      if (midFinger && midFinger.position.lengthSq() > 1e-4) {
        return midFinger.position.clone().normalize();
      }
      return fallback.clone();
    };
    return {
      leftHandDir: computeHandDir(bones.leftHand, POS_X),
      rightHandDir: computeHandDir(bones.rightHand, NEG_X),
    };
  }, [bones.leftHand, bones.rightHand]);

  // Real-time bone retargeting, 2-bone foot-locking IK, and bone-locked X-Ray sync
  useLayoutEffect(() => {
    const {
      hips,
      spine,
      spine1,
      spine2,
      neck,
      head,
      leftUpLeg,
      leftLeg,
      leftFoot,
      leftToeBase,
      rightUpLeg,
      rightLeg,
      rightFoot,
      rightToeBase,
      leftShoulder,
      leftArm,
      leftForeArm,
      leftHand,
      rightShoulder,
      rightArm,
      rightForeArm,
      rightHand,
    } = bones;

    if (!hips || !spine || !spine1 || !spine2) return;

    // 1. Reset rest quaternions to identity before computing absolute pose
    const allBones = [
      hips,
      spine,
      spine1,
      spine2,
      neck,
      head,
      leftUpLeg,
      leftLeg,
      leftFoot,
      rightUpLeg,
      rightLeg,
      rightFoot,
      leftShoulder,
      leftArm,
      leftForeArm,
      rightShoulder,
      rightArm,
      rightForeArm,
    ];
    for (const b of allBones) {
      if (b) b.quaternion.identity();
    }

    // Scale toes down so Xbot toes never poke through SculptedSnowboardBoot
    if (leftToeBase) leftToeBase.scale.setScalar(0.5);
    if (rightToeBase) rightToeBase.scale.setScalar(0.5);

    // Hide splayed 5-finger robot hands inside SnowboardMitten in BOTH normal clad mode AND Crimson Ghost mode
    const fingerScale = !xray ? 0.001 : 1;
    if (leftHand) {
      for (const child of leftHand.children) {
        if ((child as THREE.Bone).isBone) child.scale.setScalar(fingerScale);
      }
    }
    if (rightHand) {
      for (const child of rightHand.children) {
        if ((child as THREE.Bone).isBone) child.scale.setScalar(fingerScale);
      }
    }

    // 2. Target torso orthonormal basis in Xbot-space (+X = Left, +Y = Up, +Z = Forward/Toe)
    const pelvisTarget = toXbotMeters(pose.pelvis);
    const chestTarget = toXbotMeters(pose.chest);
    const rightShTarget = toXbotMeters(pose.rightShoulder);
    const leftShTarget = toXbotMeters(pose.leftShoulder);

    const torsoUp = chestTarget.clone().sub(pelvisTarget);
    if (torsoUp.lengthSq() < 1e-5) {
      torsoUp.set(0, 1, 0);
    } else {
      torsoUp.normalize();
    }

    const leftRaw = leftShTarget.clone().sub(rightShTarget);
    const torsoLeft = leftRaw.sub(torsoUp.clone().multiplyScalar(leftRaw.dot(torsoUp)));
    if (torsoLeft.lengthSq() < 1e-5) {
      torsoLeft.set(1, 0, 0);
    } else {
      torsoLeft.normalize();
    }
    const torsoFwd = new THREE.Vector3().crossVectors(torsoLeft, torsoUp).normalize();
    const torsoLeftOrtho = new THREE.Vector3().crossVectors(torsoUp, torsoFwd).normalize();

    const torsoTargetQuat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(torsoLeftOrtho, torsoUp, torsoFwd),
    );

    // Distribute spine bend & counter-rotation smoothly across Hips (25%) + Spine/Spine1/Spine2 (25% each)
    const hipsWorldQuat = IDENTITY_QUAT.clone().slerp(torsoTargetQuat, 0.25);
    hips.quaternion.copy(hipsWorldQuat);

    const spineRem = hipsWorldQuat.clone().invert().multiply(torsoTargetQuat);
    const spineStep = IDENTITY_QUAT.clone().slerp(spineRem, 1 / 3);
    spine.quaternion.copy(spineStep);
    spine1.quaternion.copy(spineStep);
    spine2.quaternion.copy(spineStep);

    // 3. Foot-locking pelvis height clamp so feet never float off bindings even at low kneeFlexion
    const rightAnkleTarget = toXbotMeters(pose.rightAnkle);
    rightAnkleTarget.y += 0.036;
    const leftAnkleTarget = toXbotMeters(pose.leftAnkle);
    leftAnkleTarget.y += 0.036;

    const clampedPelvis = pelvisTarget.clone();
    if (rightUpLeg && rightLeg && rightFoot && leftUpLeg && leftLeg && leftFoot) {
      const maxLegReach = (rightLeg.position.length() + rightFoot.position.length()) * armatureScale * 0.965;
      for (let iter = 0; iter < 3; iter++) {
        const rHip = clampedPelvis
          .clone()
          .add(rightUpLeg.position.clone().multiplyScalar(armatureScale).applyQuaternion(hipsWorldQuat));
        const lHip = clampedPelvis
          .clone()
          .add(leftUpLeg.position.clone().multiplyScalar(armatureScale).applyQuaternion(hipsWorldQuat));
        const maxDist = Math.max(rHip.distanceTo(rightAnkleTarget), lHip.distanceTo(leftAnkleTarget));
        if (maxDist > maxLegReach) {
          clampedPelvis.y -= (maxDist - maxLegReach) * 1.05;
        }
      }
    }

    // Position Hips bone (in Armature local cm units)
    hips.position.copy(clampedPelvis).divideScalar(armatureScale);

    // 4. Solve 2-bone analytical IK for both legs (exact binding lock + duck stance +15° / -9°)
    if (rightUpLeg && rightLeg && rightFoot) {
      solveLegIK({
        upLeg: rightUpLeg,
        leg: rightLeg,
        foot: rightFoot,
        hipsWorldPos: clampedPelvis,
        hipsWorldQuat,
        ankleTarget: rightAnkleTarget,
        poleTarget: toXbotMeters(pose.rightKnee),
        stanceAngleDeg: 15,
        armatureScale,
      });
    }
    if (leftUpLeg && leftLeg && leftFoot) {
      solveLegIK({
        upLeg: leftUpLeg,
        leg: leftLeg,
        foot: leftFoot,
        hipsWorldPos: clampedPelvis,
        hipsWorldQuat,
        ankleTarget: leftAnkleTarget,
        poleTarget: toXbotMeters(pose.leftKnee),
        stanceAngleDeg: -9,
        armatureScale,
      });
    }

    // 5. Retarget balancing arms with softened, relaxed athletic snowboarding elbow bend
    // Slightly closer elbows & hands for natural silhouette in both 3/4 and Front views
    if (rightArm && rightForeArm) {
      const relaxedRightElbow: Vec3 = {
        x: pose.rightElbow.x - 0.045,
        y: pose.rightElbow.y - 0.105,
        z: pose.rightElbow.z + 0.04,
      };
      const relaxedRightHand: Vec3 = {
        x: pose.rightHand.x - 0.115,
        y: pose.rightHand.y - 0.115,
        z: pose.rightHand.z - 0.14,
      };
      solveArmChain({
        arm: rightArm,
        foreArm: rightForeArm,
        parentWorldQuat: torsoTargetQuat,
        restAxis: NEG_X,
        shoulderPos: pose.rightShoulder,
        elbowPos: relaxedRightElbow,
        handPos: relaxedRightHand,
      });
    }
    if (leftArm && leftForeArm) {
      const relaxedLeftElbow: Vec3 = {
        x: pose.leftElbow.x + 0.045,
        y: pose.leftElbow.y - 0.105,
        z: pose.leftElbow.z + 0.04,
      };
      const relaxedLeftHand: Vec3 = {
        x: pose.leftHand.x + 0.115,
        y: pose.leftHand.y - 0.115,
        z: pose.leftHand.z - 0.14,
      };
      solveArmChain({
        arm: leftArm,
        foreArm: leftForeArm,
        parentWorldQuat: torsoTargetQuat,
        restAxis: POS_X,
        shoulderPos: pose.leftShoulder,
        elbowPos: relaxedLeftElbow,
        handPos: relaxedLeftHand,
      });
    }

    // 6. Retarget Neck & Head toward pose.gazeTarget (with anatomical neck yaw/pitch clamping)
    if (neck && head) {
      const gazeDir = toXbotMeters(pose.gazeTarget).sub(toXbotMeters(pose.head));
      if (gazeDir.lengthSq() > 1e-5) {
        gazeDir.normalize();
        const headLeftRaw = new THREE.Vector3().crossVectors(UP_AXIS, gazeDir);
        const headLeft =
          headLeftRaw.lengthSq() > 1e-5 ? headLeftRaw.normalize() : new THREE.Vector3(1, 0, 0);
        const headUp = new THREE.Vector3().crossVectors(gazeDir, headLeft).normalize();
        const headTargetQuat = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(headLeft, headUp, gazeDir),
        );

        const relHead = torsoTargetQuat.clone().invert().multiply(headTargetQuat);
        const relEuler = new THREE.Euler().setFromQuaternion(relHead, 'YXZ');
        relEuler.y = clamp(relEuler.y, -1.25, 1.25);
        relEuler.x = clamp(relEuler.x, -0.55, 0.72);
        relEuler.z = clamp(relEuler.z, -0.35, 0.35);
        const clampedRel = new THREE.Quaternion().setFromEuler(relEuler);

        neck.quaternion.copy(IDENTITY_QUAT).slerp(clampedRel, 0.35);
        head.quaternion.copy(IDENTITY_QUAT).slerp(clampedRel, 0.65);
      }
    }

    clonedScene.updateMatrixWorld(true);

    // 7. Lock X-Ray internal skeleton meshes directly to solved Xbot bone world positions
    if (xray) {
      const invScene = clonedScene.matrixWorld.clone().invert();
      const boneBoardPos = (key: keyof RigBones): THREE.Vector3 | null => {
        const b = bones[key];
        if (!b) return null;
        const v = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(invScene);
        // Convert from Xbot local space through xbot-rig-root's 180° Y rotation into board-local space
        return new THREE.Vector3(-v.x, v.y, -v.z);
      };

      const tmpDir = new THREE.Vector3();
      const tmpQuat = new THREE.Quaternion();
      for (let i = 0; i < XRAY_SEGMENTS.length; i++) {
        const mesh = xraySegRefs.current[i];
        if (!mesh) continue;
        const seg = XRAY_SEGMENTS[i];
        const a = boneBoardPos(seg.from);
        const b = boneBoardPos(seg.to);
        if (!a || !b) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        mesh.position.copy(a).add(b).multiplyScalar(0.5);
        tmpDir.copy(b).sub(a);
        const len = Math.max(tmpDir.length(), 0.001);
        tmpQuat.setFromUnitVectors(UP_AXIS, tmpDir.normalize());
        mesh.quaternion.copy(tmpQuat);
        mesh.scale.set(seg.radius, len, seg.radius);
      }

      for (let i = 0; i < XRAY_JOINTS.length; i++) {
        const mesh = xrayJointRefs.current[i];
        if (!mesh) continue;
        const j = XRAY_JOINTS[i];
        const p = boneBoardPos(j.bone);
        if (!p) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        mesh.position.copy(p);
        mesh.scale.setScalar(j.radius);
      }
    }

    invalidate();
  }, [bones, clonedScene, armatureScale, pose, xray, ghostMode, invalidate]);

  const showCladAccessories = !xray;

  return (
    <>
      <group name="xbot-rig-root" rotation={[0, Math.PI, 0]}>
        {/* Continuous sculpted single-piece SkinnedMesh snowboarder garment */}
        <primitive object={clonedScene} />

        {/* Fitted storm neck gaiter & contoured lower-face shield (shown in normal & Ghost for parity) */}
        {showCladAccessories && bones.neck &&
          createPortal(
            <AlpineNeckGaiter isErrorDemo={isErrorDemo} ghostMode={ghostMode} />,
            bones.neck,
          )}

        {/* Sculpted insulated snowboard mittens over hands (shown in normal & Ghost; fingers scaled to 0.001) */}
        {showCladAccessories && bones.rightHand &&
          createPortal(
            <SnowboardMitten
              handDir={rightHandDir}
              isErrorDemo={isErrorDemo}
              ghostMode={ghostMode}
            />,
            bones.rightHand,
          )}
        {showCladAccessories && bones.leftHand &&
          createPortal(
            <SnowboardMitten
              handDir={leftHandDir}
              isErrorDemo={isErrorDemo}
              ghostMode={ghostMode}
            />,
            bones.leftHand,
          )}

        {/* Sculpted helmet, brim & curved ski goggles (full silhouette parity in normal, Ghost, and X-Ray) */}
        {bones.head &&
          createPortal(
            <HeadMountedAlpineHelmet isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.head,
          )}
      </group>

      {/* Refined Glowing Amber COM 3D Orb (strictly vertical world -Y plumb line rendered in SnowboardStage) */}
      {!ghostMode && (
        <group name="biomech-com-indicator">
          {/* Refined 3D shaded glowing amber telemetry orb (radius 0.020) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={[0.020, 0.020, 0.020]}
            renderOrder={10}
          >
            <meshStandardMaterial
              color="#fbbf24"
              emissive="#f59e0b"
              emissiveIntensity={xray ? 1.15 : 0.8}
              roughness={0.22}
              metalness={0.05}
              transparent
              opacity={xray ? 0.96 : 0.72}
              depthTest={xray}
              toneMapped={false}
            />
          </mesh>
          {/* Soft subtle outer amber glow halo (radius 0.036) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={[0.036, 0.036, 0.036]}
            renderOrder={9}
          >
            <meshBasicMaterial
              color="#fbbf24"
              transparent
              opacity={0.18}
              depthWrite={false}
              depthTest={xray}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Bone-locked X-Ray Internal Biomechanical Skeleton (renderOrder 1 so outer glass shell wraps cleanly around it) */}
      {xray && (
        <group name="biomech-xray-skeleton">
          {XRAY_SEGMENTS.map((seg, idx) => (
            <mesh
              key={`${seg.from}-${seg.to}`}
              ref={(el) => {
                xraySegRefs.current[idx] = el;
              }}
              geometry={UNIT_CYLINDER}
              renderOrder={1}
            >
              <meshStandardMaterial
                color={seg.color}
                emissive={seg.color}
                emissiveIntensity={0.68}
                roughness={0.22}
              />
            </mesh>
          ))}
          {XRAY_JOINTS.map((joint, idx) => (
            <mesh
              key={joint.bone}
              ref={(el) => {
                xrayJointRefs.current[idx] = el;
              }}
              geometry={UNIT_SPHERE}
              renderOrder={1}
            >
              <meshStandardMaterial
                color={joint.color}
                emissive={joint.color}
                emissiveIntensity={0.78}
                roughness={0.2}
              />
            </mesh>
          ))}
        </group>
      )}
    </>
  );
}

/**
 * Minimal Suspense fallback while /models/Xbot.glb loads locally (instant on localhost/offline).
 */
function RiderLoadingFallback({ pose }: { pose: SkeletonPose }) {
  return (
    <mesh position={[pose.com.x, pose.com.y, pose.com.z]}>
      <capsuleGeometry args={[0.14, 0.6, 8, 12]} />
      <meshStandardMaterial color="#1e293b" transparent opacity={0.45} />
    </mesh>
  );
}

/**
 * High-craft rigged Goofy snowboarder driven purely by SkeletonPose coordinates.
 * - Uses offline-bundled Three.js Xbot.glb SkinnedMesh cloned via SkeletonUtils.clone.
 * - 2-bone analytical leg IK locks both feet into Goofy duck-stance bindings (+15° right / -9° left).
 * - showSkeletonOverlay === true: translucent outerwear (opacity 0.28) + bone-locked internal X-Ray skeleton & COM plumb line.
 * - ghostMode === true: deep crimson translucent comparison silhouette.
 */
export function GoofyRiderRig({
  pose,
  showSkeletonOverlay,
  isErrorDemo = false,
  ghostMode = false,
}: GoofyRiderRigProps) {
  const xray = showSkeletonOverlay && !ghostMode;

  return (
    <group name={ghostMode ? 'goofy-rider-ghost' : 'goofy-rider-rig'}>
      {/* Rigged GLB Humanoid SkinnedMesh wrapped in local ErrorBoundary & Suspense */}
      <RiderModelErrorBoundary fallback={<RiderLoadingFallback pose={pose} />}>
        <Suspense fallback={<RiderLoadingFallback pose={pose} />}>
          <RiggedXbotHumanoid
            pose={pose}
            xray={xray}
            isErrorDemo={isErrorDemo}
            ghostMode={ghostMode}
          />
        </Suspense>
      </RiderModelErrorBoundary>

      {/* Sculpted Snowboard Boots locked into Goofy duck-stance bindings (+15° Right/Lead, -9° Left/Rear) */}
      <SculptedSnowboardBoot
        ankle={pose.rightAnkle}
        stanceAngleDeg={15}
        isLead
        xray={xray}
        ghostMode={ghostMode}
      />
      <SculptedSnowboardBoot
        ankle={pose.leftAnkle}
        stanceAngleDeg={-9}
        isLead={false}
        xray={xray}
        ghostMode={ghostMode}
      />
    </group>
  );
}

useGLTF.preload(MODEL_URL);
