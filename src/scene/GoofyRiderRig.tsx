import {
  Component,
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
}

interface ProfileKey {
  t: number;
  rx: number;
  rz: number;
  cx: number;
  cz: number;
}

/**
 * Smooth Catmull-Rom-like monotonic cubic interpolation over sorted profile keyframes.
 */
function sampleProfile(
  keys: ProfileKey[],
  t: number,
): { rx: number; rz: number; cx: number; cz: number } {
  if (t <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (t >= last.t) return last;

  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[i];
  const k1 = keys[i + 1];
  const u = (t - k0.t) / Math.max(1e-6, k1.t - k0.t);
  const s = u * u * (3 - 2 * u); // C1-smooth Hermite blend
  return {
    rx: k0.rx + (k1.rx - k0.rx) * s,
    rz: k0.rz + (k1.rz - k0.rz) * s,
    cx: k0.cx + (k1.cx - k0.cx) * s,
    cz: k0.cz + (k1.cz - k0.cz) * s,
  };
}

interface ProceduralMeshBuilder {
  positions: number[];
  uvs: number[];
  restPos: number[];
  regionWeights: number[];
  skinIndices: number[];
  skinWeights: number[];
  indices: number[];
}

function createMeshBuilder(): ProceduralMeshBuilder {
  return {
    positions: [],
    uvs: [],
    restPos: [],
    regionWeights: [],
    skinIndices: [],
    skinWeights: [],
    indices: [],
  };
}

function pushSkinnedVertex(
  b: ProceduralMeshBuilder,
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  reg: [number, number, number, number],
  bones: [number, number, number, number],
  weights: [number, number, number, number],
): number {
  const idx = b.positions.length / 3;
  b.positions.push(x, y, z);
  b.restPos.push(x, y, z);
  b.uvs.push(u, v);
  b.regionWeights.push(reg[0], reg[1], reg[2], reg[3]);

  const sum = weights[0] + weights[1] + weights[2] + weights[3];
  const inv = sum > 1e-6 ? 1 / sum : 1;
  b.skinIndices.push(bones[0], bones[1], bones[2], bones[3]);
  b.skinWeights.push(weights[0] * inv, weights[1] * inv, weights[2] * inv, weights[3] * inv);
  return idx;
}

function connectLoftRings(
  b: ProceduralMeshBuilder,
  ringStarts: number[],
  radialSegments: number,
  flipWinding = false,
): void {
  const stride = radialSegments + 1;
  for (let r = 0; r < ringStarts.length - 1; r++) {
    const a0 = ringStarts[r];
    const b0 = ringStarts[r + 1];
    for (let s = 0; s < radialSegments; s++) {
      const i00 = a0 + s;
      const i01 = a0 + s + 1;
      const i10 = b0 + s;
      const i11 = b0 + s + 1;
      if (flipWinding) {
        b.indices.push(i00, i01, i10);
        b.indices.push(i01, i11, i10);
      } else {
        b.indices.push(i00, i10, i01);
        b.indices.push(i01, i10, i11);
      }
    }
  }
  void stride;
}

function findBoneIndex(skeleton: THREE.Skeleton, suffix: string): number {
  for (let i = 0; i < skeleton.bones.length; i++) {
    const clean = skeleton.bones[i].name.replace(/:/g, '');
    if (clean.endsWith(suffix)) return i;
  }
  return 0;
}

/**
 * Builds a single continuous, welded procedural SkinnedMesh snowboarder outfit directly in
 * Xbot.glb's bind-pose meter space, bound to Xbot's exact Skeleton:
 * - Continuous tailored alpine ski jacket torso (storm collar -> rounded raglan shoulders ->
 *   athletic waist -> full draped mid-hip/upper-thigh snowboard jacket hem at y=0.775m).
 * - Continuous single-piece tapered raglan sleeves (shoulder -> upper arm -> elbow -> wrist cuff).
 * - Continuous single-piece draped matte-charcoal snow pants (inside jacket hem -> thigh ->
 *   smooth knee bend -> shin -> boot cuff).
 */
function buildProceduralSnowboarderOutfitGeometry(skeleton: THREE.Skeleton): THREE.BufferGeometry {
  const b = createMeshBuilder();

  const bHips = findBoneIndex(skeleton, 'Hips');
  const bSpine = findBoneIndex(skeleton, 'Spine');
  const bSpine1 = findBoneIndex(skeleton, 'Spine1');
  const bSpine2 = findBoneIndex(skeleton, 'Spine2');
  const bNeck = findBoneIndex(skeleton, 'Neck');
  const bLeftArm = findBoneIndex(skeleton, 'LeftArm');
  const bLeftForeArm = findBoneIndex(skeleton, 'LeftForeArm');
  const bRightArm = findBoneIndex(skeleton, 'RightArm');
  const bRightForeArm = findBoneIndex(skeleton, 'RightForeArm');
  const bLeftUpLeg = findBoneIndex(skeleton, 'LeftUpLeg');
  const bLeftLeg = findBoneIndex(skeleton, 'LeftLeg');
  const bLeftFoot = findBoneIndex(skeleton, 'LeftFoot');
  const bRightUpLeg = findBoneIndex(skeleton, 'RightUpLeg');
  const bRightLeg = findBoneIndex(skeleton, 'RightLeg');
  const bRightFoot = findBoneIndex(skeleton, 'RightFoot');

  // ---------------------------------------------------------------------------
  // 1. CONTINUOUS TAILORED ALPINE SKI JACKET TORSO (y = 0.822m .. 1.525m)
  // ---------------------------------------------------------------------------
  const torsoKeys: ProfileKey[] = [
    { t: 0.82, rx: 0.194, rz: 0.122, cx: 0, cz: 0.015 }, // subtle hem inner bevel
    { t: 0.83, rx: 0.212, rz: 0.135, cx: 0, cz: 0.015 }, // clean mid-hip snowboard hem (zero rear flap!)
    { t: 0.92, rx: 0.207, rz: 0.134, cx: 0, cz: 0.018 }, // full hip drape (zero pelvis gap!)
    { t: 1.045, rx: 0.195, rz: 0.128, cx: 0, cz: 0.019 }, // athletic waist
    { t: 1.215, rx: 0.202, rz: 0.132, cx: 0, cz: 0.011 }, // mid chest
    { t: 1.345, rx: 0.206, rz: 0.13, cx: 0, cz: -0.005 }, // upper chest / underarm
    { t: 1.425, rx: 0.178, rz: 0.118, cx: 0, cz: -0.016 }, // sleek rounded raglan shoulder slope
    { t: 1.478, rx: 0.13, rz: 0.102, cx: 0, cz: -0.022 }, // upper trapezius
    { t: 1.525, rx: 0.092, rz: 0.09, cx: 0, cz: -0.026 }, // storm neck collar entry
  ];

  const torsoRadial = 40;
  const torsoYs: number[] = [0.82];
  const torsoRings = 42;
  for (let i = 0; i <= torsoRings; i++) {
    torsoYs.push(0.83 + (1.525 - 0.83) * (i / torsoRings));
  }

  const torsoRingStarts: number[] = [];
  for (let r = 0; r < torsoYs.length; r++) {
    const y = torsoYs[r];
    const p = sampleProfile(torsoKeys, y);
    const ringStart = b.positions.length / 3;
    torsoRingStarts.push(ringStart);

    // Subtle organic fabric fullness near waist/hem
    const hemWaveMask = Math.exp(-Math.pow((y - 0.98) / 0.14, 2));
    const vCoord = (y - 0.82) / (1.525 - 0.82);

    for (let s = 0; s <= torsoRadial; s++) {
      const u = s / torsoRadial;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Gentle athletic superellipse cross-section (round, never boxy)
      const sq = 0.035 * (1 - smoothstep(1.36, 1.5, y));
      const rxMod = p.rx * (1 + sq * Math.cos(4 * theta));
      const rzMod = p.rz * (1 + sq * Math.cos(4 * theta));
      const drape = Math.sin(theta * 3 + y * 14) * 0.0016 * hemWaveMask;

      const x = p.cx + cosT * (rxMod + drape);
      const z = p.cz + sinT * (rzMod + drape);

      // Smooth spine & hip-skirt skin weights (hugs both front and back thighs naturally in squat)
      let bones: [number, number, number, number];
      let weights: [number, number, number, number];
      if (y < 1.04) {
        const skirtT = smoothstep(1.03, 0.825, y);
        const legFollow = skirtT * 0.36;
        const sideL = smoothstep(-0.065, 0.065, x);
        bones = [bHips, bLeftUpLeg, bRightUpLeg, bSpine];
        weights = [1 - legFollow, legFollow * sideL, legFollow * (1 - sideL), 0];
      } else if (y < 1.142) {
        const t = smoothstep(1.04, 1.142, y);
        bones = [bHips, bSpine, bSpine1, bSpine2];
        weights = [1 - t, t, 0, 0];
      } else if (y < 1.243) {
        const t = smoothstep(1.142, 1.243, y);
        bones = [bSpine, bSpine1, bSpine2, bHips];
        weights = [1 - t, t, 0, 0];
      } else if (y < 1.334) {
        const t = smoothstep(1.243, 1.334, y);
        bones = [bSpine1, bSpine2, bNeck, bSpine];
        weights = [1 - t, t, 0, 0];
      } else {
        const neckW = smoothstep(1.455, 1.525, y) * 0.42;
        bones = [bSpine2, bNeck, bSpine1, bHips];
        weights = [1 - neckW, neckW, 0, 0];
      }

      const isCollar = smoothstep(1.485, 1.52, y);
      pushSkinnedVertex(b, x, y, z, u * 1.4, vCoord * 1.2, [0, 0, 1, isCollar], bones, weights);
    }
  }
  connectLoftRings(b, torsoRingStarts, torsoRadial, true);

  // ---------------------------------------------------------------------------
  // 2. CONTINUOUS TAPERED RAGLAN SLEEVES (Left +X & Right -X)
  // ---------------------------------------------------------------------------
  const sleeveKeys: ProfileKey[] = [
    { t: 0.095, rx: 0.094, rz: 0.088, cx: 1.428, cz: -0.022 }, // rooted cleanly inside rounded raglan shoulder
    { t: 0.155, rx: 0.091, rz: 0.085, cx: 1.438, cz: -0.048 }, // rounded deltoid cap
    { t: 0.25, rx: 0.077, rz: 0.075, cx: 1.438, cz: -0.05 }, // upper arm
    { t: 0.43, rx: 0.068, rz: 0.068, cx: 1.438, cz: -0.05 }, // smooth continuous elbow
    { t: 0.585, rx: 0.06, rz: 0.06, cx: 1.438, cz: -0.05 }, // forearm
    { t: 0.7, rx: 0.053, rz: 0.053, cx: 1.438, cz: -0.05 }, // wrist cuff meeting SnowboardMitten
  ];

  const sleeveRings = 32;
  const sleeveRadial = 24;
  for (const side of [1, -1] as const) {
    const armBone = side > 0 ? bLeftArm : bRightArm;
    const foreArmBone = side > 0 ? bLeftForeArm : bRightForeArm;
    const ringStarts: number[] = [];

    for (let r = 0; r <= sleeveRings; r++) {
      const sDist = 0.095 + (0.7 - 0.095) * (r / sleeveRings);
      const p = sampleProfile(sleeveKeys, sDist);
      const ringStart = b.positions.length / 3;
      ringStarts.push(ringStart);

      const x = side * sDist;
      const vCoord = (sDist - 0.095) / (0.7 - 0.095);
      const elbowProx = Math.exp(-Math.pow((sDist - 0.43) / 0.08, 2));

      // Smooth 3-bone weights: Spine2 -> Arm -> ForeArm (zero shoulder pinch, zero elbow step!)
      const wSpine2 = 1 - smoothstep(0.095, 0.215, sDist);
      const wFore = smoothstep(0.355, 0.505, sDist);
      const wArm = Math.max(0, 1 - wSpine2 - wFore);

      for (let k = 0; k <= sleeveRadial; k++) {
        const u = k / sleeveRadial;
        const theta = u * Math.PI * 2;
        const fold = Math.sin(sDist * 42 + theta * 2) * 0.0014 * elbowProx;
        const y = p.cx + Math.cos(theta) * (p.rx + fold);
        const z = p.cz + Math.sin(theta) * (p.rz + fold);

        pushSkinnedVertex(
          b,
          x,
          y,
          z,
          u * 0.75,
          vCoord * 1.0,
          [1, 0, 0, 0],
          [bSpine2, armBone, foreArmBone, bSpine1],
          [wSpine2, wArm, wFore, 0],
        );
      }
    }
    // Right (-X) marches in -X so flip winding to keep outward normals on both sleeves
    connectLoftRings(b, ringStarts, sleeveRadial, side > 0);
  }

  // ---------------------------------------------------------------------------
  // 3. CONTINUOUS DRAPED MATTE-CHARCOAL SNOW PANTS (Left +X & Right -X)
  // ---------------------------------------------------------------------------
  const pantKeys: ProfileKey[] = [
    { t: 0.09, rx: 0.074, rz: 0.078, cx: 0.0821, cz: -0.021 }, // subtle inner boot-cuff bevel
    { t: 0.098, rx: 0.086, rz: 0.09, cx: 0.0821, cz: -0.021 }, // snow-pant cuff over boot top
    { t: 0.25, rx: 0.09, rz: 0.093, cx: 0.0821, cz: -0.011 }, // lower shin
    { t: 0.42, rx: 0.093, rz: 0.095, cx: 0.0821, cz: 0.001 }, // upper calf
    { t: 0.529, rx: 0.095, rz: 0.097, cx: 0.0821, cz: 0.0076 }, // smooth continuous knee (zero step!)
    { t: 0.72, rx: 0.102, rz: 0.106, cx: 0.0825, cz: 0.0064 }, // mid thigh
    { t: 0.88, rx: 0.105, rz: 0.112, cx: 0.0835, cz: 0.0054 }, // upper thigh tucked inside jacket hem
    { t: 0.97, rx: 0.098, rz: 0.108, cx: 0.084, cz: 0.0048 }, // hip root inside jacket
  ];

  const pantRadial = 28;
  const pantYs: number[] = [0.09];
  const pantRings = 44;
  for (let i = 0; i <= pantRings; i++) {
    pantYs.push(0.098 + (0.97 - 0.098) * (i / pantRings));
  }

  for (const side of [1, -1] as const) {
    const upLegBone = side > 0 ? bLeftUpLeg : bRightUpLeg;
    const legBone = side > 0 ? bLeftLeg : bRightLeg;
    const footBone = side > 0 ? bLeftFoot : bRightFoot;
    const ringStarts: number[] = [];

    for (let r = 0; r < pantYs.length; r++) {
      const y = pantYs[r];
      const p = sampleProfile(pantKeys, y);
      const ringStart = b.positions.length / 3;
      ringStarts.push(ringStart);

      const cx = side * p.cx;
      const vCoord = (y - 0.09) / (0.97 - 0.09);
      const kneeProx = Math.exp(-Math.pow((y - 0.529) / 0.09, 2));

      // Smooth hip -> thigh -> knee -> shin -> ankle skin weights (wide 19cm knee blend!)
      const wHips = 0.42 * smoothstep(0.84, 0.97, y);
      const wLeg = smoothstep(0.625, 0.435, y);
      const wFoot = 0.18 * smoothstep(0.145, 0.09, y);
      const wUpLeg = Math.max(0, 1 - wHips - wLeg - wFoot);

      for (let k = 0; k <= pantRadial; k++) {
        const u = k / pantRadial;
        const theta = u * Math.PI * 2;
        const fold = Math.sin(y * 36 + theta * 2) * 0.0015 * kneeProx;
        let x = cx + Math.cos(theta) * (p.rx + fold);
        const z = p.cz + Math.sin(theta) * (p.rz + fold);

        // Keep medial inner thigh cleanly separated near center plane
        if (side > 0 && x < 0.005) x = 0.005;
        if (side < 0 && x > -0.005) x = -0.005;

        pushSkinnedVertex(
          b,
          x,
          y,
          z,
          u * 0.9,
          vCoord * 1.4,
          [0, 1, 0, 0],
          [bHips, upLegBone, legBone, footBone],
          [wHips, wUpLeg, wLeg, wFoot],
        );
      }
    }
    connectLoftRings(b, ringStarts, pantRadial, true);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geom.setAttribute('aRestPos', new THREE.Float32BufferAttribute(b.restPos, 3));
  geom.setAttribute('aRegionWeights', new THREE.Float32BufferAttribute(b.regionWeights, 4));
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.skinIndices, 4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.skinWeights, 4));
  geom.setIndex(b.indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the opaque tailored ski-jacket & snow-pants MeshPhysicalMaterial with a fragment-level
 * `onBeforeCompile` shader so the glacier-white raglan yoke, slate seam piping, matte-navy jacket
 * body (#15253d), narrow center-front waterproof zipper placket, and matte charcoal snow pants
 * (#2e3744) are razor-sharp at pixel resolution with clean jacket-to-pant tonal separation.
 */
function createOpaqueGarmentMaterial(isErrorDemo: boolean): THREE.MeshPhysicalMaterial {
  const fabricMaps = getRipstopFabricMaps();
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    bumpMap: fabricMaps?.bumpMap ?? null,
    bumpScale: 0.0038,
    roughnessMap: fabricMaps?.roughnessMap ?? null,
    roughness: 0.86,
    metalness: 0.02,
    sheen: 0.26,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(isErrorDemo ? '#fda4af' : '#cbd5e1'),
    clearcoat: 0,
  });

  mat.userData.uIsErrorDemo = { value: isErrorDemo ? 1.0 : 0.0 };
  mat.customProgramCacheKey = () => 'alpine-garment-frag-v2';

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
          float isSleeve = vRegionWeights.x;
          float isPants  = vRegionWeights.y;
          float isTorso  = vRegionWeights.z;
          float isCollar = vRegionWeights.w;

          // Linear-space alpine colorway: deep matte navy jacket (#15253d) vs clearly distinct matte charcoal pants (#2e3744)
          vec3 glacierWhite = mix(vec3(0.84, 0.90, 0.96), vec3(0.95, 0.36, 0.44), uIsErrorDemo);
          vec3 seamPiping   = mix(vec3(0.24, 0.31, 0.41), vec3(0.28, 0.03, 0.09), uIsErrorDemo);
          vec3 alpineNavy   = mix(vec3(0.008, 0.022, 0.060), vec3(0.32, 0.02, 0.07), uIsErrorDemo);
          vec3 jacketHem    = mix(vec3(0.005, 0.012, 0.032), vec3(0.20, 0.015, 0.045), uIsErrorDemo);
          vec3 stormCollar  = mix(vec3(0.008, 0.014, 0.028), vec3(0.11, 0.01, 0.03), uIsErrorDemo);
          vec3 zipperTape   = mix(vec3(0.005, 0.009, 0.019), vec3(0.09, 0.008, 0.02), uIsErrorDemo);
          vec3 zipperTeeth  = mix(vec3(0.11, 0.15, 0.21), vec3(0.45, 0.14, 0.20), uIsErrorDemo);
          // Distinct neutral-cool matte charcoal snow pants so jacket-to-pant separation reads cleanly in daylight
          vec3 snowPants    = mix(vec3(0.068, 0.074, 0.084), vec3(0.22, 0.02, 0.045), uIsErrorDemo);
          vec3 cuffTrim     = mix(vec3(0.020, 0.024, 0.030), vec3(0.12, 0.01, 0.025), uIsErrorDemo);

          float aaY = max(fwidth(y), 0.0012);
          float aaX = max(fwidth(absX), 0.0012);

          // 1. Snow pants (distinct matte charcoal + boot-cuff reinforcement trim)
          float bootCuffMask = 1.0 - smoothstep(0.135 - aaY, 0.145 + aaY, y);
          vec3 pantsCol = mix(snowPants, cuffTrim, bootCuffMask * 0.65);

          // 2. Tailored Alpine Ski Jacket: glacier-white raglan yoke + slate piping + matte alpine navy
          float raglanSeamY = 1.320 + max(0.0, absX - 0.135) * 0.46;
          float sleeveCapMask = 1.0 - smoothstep(0.225 - aaX, 0.238 + aaX, absX);
          float aboveSeam = smoothstep(raglanSeamY - aaY, raglanSeamY + aaY, y) * sleeveCapMask;
          float pipingBand = (1.0 - smoothstep(0.0024, 0.0024 + aaY, abs(y - raglanSeamY))) * sleeveCapMask;

          vec3 jacketCol = mix(alpineNavy, glacierWhite, aboveSeam);
          jacketCol = mix(jacketCol, seamPiping, pipingBand * 0.85);

          // Subtle darker jacket bottom hem trim (y = 0.822..0.850 on torso)
          float hemBand = (1.0 - smoothstep(0.846 - aaY, 0.854 + aaY, y)) * isTorso;
          jacketCol = mix(jacketCol, jacketHem, hemBand * 0.85);

          // Subtle dark wrist cuff trim on outer sleeve end
          float wristCuff = smoothstep(0.645 - aaX, 0.655 + aaX, absX) * isSleeve;
          jacketCol = mix(jacketCol, cuffTrim, wristCuff * 0.75);

          // Clean narrow waterproof center-front zipper placket (torso front only)
          float frontMask = smoothstep(0.04, 0.075, z) * isTorso;
          float zipYMask = smoothstep(0.830, 0.838, y) * (1.0 - smoothstep(1.488, 1.496, y));
          float zipTapeMask = (1.0 - smoothstep(0.0062 - aaX, 0.0062 + aaX, absX)) * frontMask * zipYMask;
          float zipToothMask = (1.0 - smoothstep(0.0015 - aaX, 0.0015 + aaX, absX)) * frontMask * zipYMask;
          jacketCol = mix(jacketCol, zipperTape, zipTapeMask);
          jacketCol = mix(jacketCol, zipperTeeth, zipToothMask * 0.58);

          // Storm collar trim at neck entry
          jacketCol = mix(jacketCol, stormCollar, smoothstep(0.35, 0.65, isCollar));

          vec3 col = mix(jacketCol, pantsCol, step(0.5, isPants));
          diffuseColor.rgb *= col;
        }
        `,
      );
  };

  return mat;
}

/**
 * Builds the continuous head-to-boot X-Ray translucent glass shell material with Fresnel rim
 * shading and polygonOffset so the single frontmost silhouette renders cleanly over the
 * depth-only prepass with zero double-alpha overlap seams.
 */
function createXRayGlassMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#334155',
    roughness: 0.28,
    metalness: 0.06,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    polygonOffset: true,
    polygonOffsetFactor: -0.35,
    polygonOffsetUnits: -0.35,
  });

  mat.customProgramCacheKey = () => 'alpine-xray-fresnel-v2';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
      #include <dithering_fragment>
      {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPosition);
        float fresnel = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 1.85);
        vec3 rimColor = mix(vec3(0.08, 0.14, 0.24), vec3(0.16, 0.36, 0.56), fresnel);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, rimColor, fresnel * 0.78);
        gl_FragColor.a = clamp(0.22 + fresnel * 0.42, 0.20, 0.64);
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
  const hipOffset = upLeg.position
    .clone()
    .multiplyScalar(armatureScale)
    .applyQuaternion(hipsWorldQuat);
  const hipPos = hipsWorldPos.clone().add(hipOffset);

  const hipToAnkle = ankleTarget.clone().sub(hipPos);
  const maxReach = (thighLen + shinLen) * 0.992;
  const dist = clamp(hipToAnkle.length(), 0.14, maxReach);
  const dir =
    hipToAnkle.lengthSq() > 1e-6 ? hipToAnkle.clone().normalize() : new THREE.Vector3(0, -1, 0);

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
  const opacity = ghostMode ? 0.56 : xray ? 0.28 : 1;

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
      depthTest
      depthFunc={THREE.LessEqualDepth}
      polygonOffset={isTranslucent}
      polygonOffsetFactor={isTranslucent ? -0.35 : 0}
      polygonOffsetUnits={isTranslucent ? -0.35 : 0}
    />
  );
}

/**
 * Sculpted insulated dark snowboard mitten/glove portaled onto LeftHand / RightHand bone,
 * rendered in normal clad mode, Crimson Ghost mode, AND X-Ray mode (enclosed glass mittens).
 */
function SnowboardMitten({
  handDir,
  isErrorDemo,
  xray = false,
  ghostMode = false,
}: {
  handDir: THREE.Vector3;
  isErrorDemo: boolean;
  xray?: boolean;
  ghostMode?: boolean;
}) {
  const quat = useMemo(() => {
    const dir = handDir.lengthSq() > 1e-4 ? handDir.clone().normalize() : UP_AXIS;
    return new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
  }, [handDir]);

  const shellColor = isErrorDemo ? '#881337' : '#111827';
  const cuffColor = isErrorDemo ? '#4c0519' : '#1e293b';
  const accentColor = isErrorDemo ? '#fda4af' : '#334155';
  const isTranslucent = ghostMode || xray;
  const depthOrder = xray ? 2 : 1;
  const colorOrder = xray ? 3 : 2;

  if (isTranslucent) {
    return (
      <group quaternion={quat}>
        {/* Strict depth-only prepass + single-surface translucent pass (zero double-alpha seams) */}
        <mesh
          position={[0, 8.0, 0.4]}
          scale={[5.6, 9.2, 4.4]}
          geometry={UNIT_SPHERE}
          renderOrder={depthOrder}
        >
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh
          position={[0, 8.0, 0.4]}
          scale={[5.6, 9.2, 4.4]}
          geometry={UNIT_SPHERE}
          renderOrder={colorOrder}
        >
          <GearMaterial color="#334155" xray={xray} ghostMode={ghostMode} />
        </mesh>
        <mesh position={[0, -1.8, 0]} renderOrder={depthOrder}>
          <cylinderGeometry args={[5.5, 6.1, 10.2, 16]} />
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh position={[0, -1.8, 0]} renderOrder={colorOrder}>
          <cylinderGeometry args={[5.5, 6.1, 10.2, 16]} />
          <GearMaterial color="#334155" xray={xray} ghostMode={ghostMode} />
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
 * portaled onto the Neck bone, rendered in normal, Ghost, and X-Ray modes for full silhouette parity.
 */
function AlpineNeckGaiter({
  isErrorDemo,
  xray = false,
  ghostMode = false,
}: {
  isErrorDemo: boolean;
  xray?: boolean;
  ghostMode?: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const depthOrder = xray ? 2 : 1;
  const colorOrder = xray ? 3 : 2;

  if (isTranslucent) {
    return (
      <group name="alpine-neck-gaiter" position={[0, 4.2, 0.5]} scale={100}>
        {/* Single unified tapered neck-to-chin gaiter surface (zero jaw overlap band!) */}
        <mesh position={[0, 0.028, 0.008]} renderOrder={depthOrder}>
          <cylinderGeometry args={[0.088, 0.102, 0.168, 22]} />
          <meshBasicMaterial colorWrite={false} depthWrite />
        </mesh>
        <mesh position={[0, 0.028, 0.008]} renderOrder={colorOrder}>
          <cylinderGeometry args={[0.088, 0.102, 0.168, 22]} />
          <GearMaterial color="#334155" xray={xray} ghostMode={ghostMode} />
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
          {/* Exact-scale curved panoramic goggles visor depth prepass (matches visible visor 1:1!) */}
          <mesh position={[0, -0.014, 0.058]} scale={[0.112, 0.06, 0.088]} renderOrder={depthOrder}>
            <cylinderGeometry args={[1, 1, 1, 28, 1, true, -Math.PI * 0.4, Math.PI * 0.8]} />
            <meshBasicMaterial colorWrite={false} depthWrite side={THREE.FrontSide} />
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
          <mesh
            position={[0, -0.008, -0.01]}
            scale={[0.127, 0.034, 0.137]}
            geometry={UNIT_CYLINDER}
          >
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>

          {/* Matte dark curved panoramic goggle frame housing */}
          <mesh position={[0, -0.014, 0.052]} scale={[0.114, 0.068, 0.088]}>
            <cylinderGeometry args={[1, 1, 1, 28, 1, true, -Math.PI * 0.42, Math.PI * 0.84]} />
            <meshStandardMaterial color="#0f172a" roughness={0.76} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}

      {/* Iridescent sapphire-orange panoramic curved dual-lens ski goggles (solid curved visor in Ghost & X-Ray) */}
      <mesh
        position={[0, -0.014, 0.058]}
        scale={isTranslucent ? [0.112, 0.06, 0.088] : [0.108, 0.058, 0.086]}
        renderOrder={isTranslucent ? colorOrder : 0}
      >
        <cylinderGeometry
          args={
            isTranslucent
              ? [1, 1, 1, 28, 1, true, -Math.PI * 0.4, Math.PI * 0.8]
              : [1, 1, 1, 28, 1, true, -Math.PI * 0.39, Math.PI * 0.78]
          }
        />
        <meshPhysicalMaterial
          key={ghostMode ? 'goggle-ghost' : xray ? 'goggle-xray' : 'goggle-opaque'}
          map={!isTranslucent ? goggleLensMap : null}
          color={ghostMode ? '#e11d48' : isTranslucent ? '#38bdf8' : '#ffffff'}
          emissive={ghostMode ? '#881337' : xray ? '#0284c7' : '#f97316'}
          emissiveIntensity={ghostMode ? 0.18 : xray ? 0.22 : 0.12}
          metalness={isTranslucent ? 0.18 : 0.84}
          roughness={isTranslucent ? 0.16 : 0.08}
          clearcoat={isTranslucent ? 0 : 1}
          clearcoatRoughness={0.04}
          iridescence={isTranslucent ? 0 : 1}
          iridescenceIOR={1.42}
          iridescenceThicknessRange={[180, 480]}
          side={isTranslucent ? THREE.FrontSide : THREE.DoubleSide}
          transparent={isTranslucent}
          opacity={ghostMode ? 0.62 : xray ? 0.42 : 1}
          depthWrite={!isTranslucent}
          depthTest
          depthFunc={THREE.LessEqualDepth}
          polygonOffset={isTranslucent}
          polygonOffsetFactor={isTranslucent ? -0.35 : 0}
          polygonOffsetUnits={isTranslucent ? -0.35 : 0}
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
          <mesh position={[0, 0.102, 0.012]} rotation={[-0.08, 0, 0]} castShadow>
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

  componentDidCatch() {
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

  // Clone the rigged Xbot skeleton, hide disconnected Xbot armor shells (Beta_Surface & Beta_Joints),
  // and bind our continuous welded procedural SkinnedMesh snowboarder outfit to Xbot's exact Skeleton.
  const { clonedScene, bones, armatureScale, garmentRecords, sharedSkeleton } = useMemo(() => {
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

    let refSkinned: THREE.SkinnedMesh | null = null;
    cloned.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const skinned = obj as THREE.SkinnedMesh;
        if (!refSkinned || skinned.name.includes('Surface')) {
          refSkinned = skinned;
        }
        // Hide disconnected Xbot robot armor shells completely (use skeleton purely as animation rig)
        skinned.visible = false;
        skinned.castShadow = false;
        skinned.receiveShadow = false;
      }
    });

    const records: GarmentMeshRecord[] = [];
    let skeleton: THREE.Skeleton | null = null;
    if (refSkinned) {
      const ref = refSkinned as THREE.SkinnedMesh;
      if (ref.parent && ref.skeleton) {
        skeleton = ref.skeleton;
        const outfitGeom = buildProceduralSnowboarderOutfitGeometry(skeleton);
        const placeholderMat = new THREE.MeshBasicMaterial();
        const outfitMesh = new THREE.SkinnedMesh(outfitGeom, placeholderMat);
        outfitMesh.name = 'AlpineSnowboarderOutfit';
        outfitMesh.bind(skeleton, ref.bindMatrix);
        outfitMesh.frustumCulled = false;
        ref.parent.add(outfitMesh);

        const depthMat = new THREE.MeshBasicMaterial({
          colorWrite: false,
          depthWrite: true,
        });
        const depthPrepassMesh = new THREE.SkinnedMesh(outfitGeom, depthMat);
        depthPrepassMesh.name = 'AlpineSnowboarderOutfit_DepthPrepass';
        depthPrepassMesh.bind(skeleton, ref.bindMatrix);
        depthPrepassMesh.frustumCulled = false;
        depthPrepassMesh.visible = false;
        ref.parent.add(depthPrepassMesh);

        placeholderMat.dispose();
        records.push({ mesh: outfitMesh, depthPrepassMesh });
      }
    }

    return {
      clonedScene: cloned,
      bones: rigBones,
      armatureScale: scale,
      garmentRecords: records,
      sharedSkeleton: skeleton,
    };
  }, [gltf.scene]);

  // Dispose procedural BufferGeometry, depth prepass material, and cloned Skeleton on unmount
  useEffect(() => {
    return () => {
      for (const rec of garmentRecords) {
        rec.mesh.geometry.dispose();
        if (rec.depthPrepassMesh) {
          (rec.depthPrepassMesh.material as THREE.Material).dispose();
        }
      }
      sharedSkeleton?.dispose();
    };
  }, [garmentRecords, sharedSkeleton]);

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
        opacity: 0.56,
        depthWrite: false,
        depthTest: true,
        depthFunc: THREE.LessEqualDepth,
        polygonOffset: true,
        polygonOffsetFactor: -0.35,
        polygonOffsetUnits: -0.35,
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

    // Always keep finger bones collapsed so 5-fingered bare hands never appear (normal, Ghost, AND X-Ray)
    const fingerScale = 0.001;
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
      const maxLegReach =
        (rightLeg.position.length() + rightFoot.position.length()) * armatureScale * 0.965;
      for (let iter = 0; iter < 3; iter++) {
        const rHip = clampedPelvis
          .clone()
          .add(
            rightUpLeg.position
              .clone()
              .multiplyScalar(armatureScale)
              .applyQuaternion(hipsWorldQuat),
          );
        const lHip = clampedPelvis
          .clone()
          .add(
            leftUpLeg.position.clone().multiplyScalar(armatureScale).applyQuaternion(hipsWorldQuat),
          );
        const maxDist = Math.max(
          rHip.distanceTo(rightAnkleTarget),
          lHip.distanceTo(leftAnkleTarget),
        );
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

  return (
    <>
      <group name="xbot-rig-root" rotation={[0, Math.PI, 0]}>
        {/* Continuous welded procedural SkinnedMesh snowboarder outfit */}
        <primitive object={clonedScene} />

        {/* Fitted storm neck gaiter & contoured lower-face shield (full parity in normal, Ghost, and X-Ray) */}
        {bones.neck &&
          createPortal(
            <AlpineNeckGaiter isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.neck,
          )}

        {/* Sculpted insulated snowboard mittens over hands (enclosed mittens in normal, Ghost, AND X-Ray) */}
        {bones.rightHand &&
          createPortal(
            <SnowboardMitten
              handDir={rightHandDir}
              isErrorDemo={isErrorDemo}
              xray={xray}
              ghostMode={ghostMode}
            />,
            bones.rightHand,
          )}
        {bones.leftHand &&
          createPortal(
            <SnowboardMitten
              handDir={leftHandDir}
              isErrorDemo={isErrorDemo}
              xray={xray}
              ghostMode={ghostMode}
            />,
            bones.leftHand,
          )}

        {/* Sculpted helmet, brim & curved panoramic ski goggles (full parity in normal, Ghost, and X-Ray) */}
        {bones.head &&
          createPortal(
            <HeadMountedAlpineHelmet isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.head,
          )}
      </group>

      {/* Refined Glowing Amber COM 3D Orb (strictly vertical world -Y plumb line rendered in SnowboardStage) */}
      {!ghostMode && (
        <group name="biomech-com-indicator">
          {/* Refined 3D shaded glowing amber telemetry orb (radius 0.022 in X-Ray so it pops cleanly) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={xray ? [0.024, 0.024, 0.024] : [0.02, 0.02, 0.02]}
            renderOrder={12}
          >
            <meshStandardMaterial
              color="#fbbf24"
              emissive="#f59e0b"
              emissiveIntensity={xray ? 1.35 : 0.8}
              roughness={0.2}
              metalness={0.05}
              transparent
              opacity={xray ? 1.0 : 0.72}
              depthTest={false}
              toneMapped={false}
            />
          </mesh>
          {/* Soft subtle outer amber glow halo */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={xray ? [0.044, 0.044, 0.044] : [0.036, 0.036, 0.036]}
            renderOrder={11}
          >
            <meshBasicMaterial
              color="#fbbf24"
              transparent
              opacity={xray ? 0.28 : 0.18}
              depthWrite={false}
              depthTest={false}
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
