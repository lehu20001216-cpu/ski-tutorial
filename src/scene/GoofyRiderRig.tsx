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
  restPositions: Float32Array;
  regionFlags: Uint8Array;
}

// Region bitmask for fast anatomical color-blocking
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
 * Clones and sculpts an Xbot SkinnedMesh BufferGeometry in bind-pose space into a continuous,
 * tailored single-piece alpine snowboarder garment (relaxed jacket + raglan shoulders + snow pants
 * with subtle deterministic fabric folds — zero primitive cylinders/spheres).
 */
function sculptContinuousGarmentGeometry(mesh: THREE.SkinnedMesh): GarmentMeshRecord {
  const geom = mesh.geometry.clone();
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  const skinIdxAttr = geom.attributes.skinIndex as THREE.BufferAttribute | undefined;
  const skinWgtAttr = geom.attributes.skinWeight as THREE.BufferAttribute | undefined;

  const count = posAttr.count;
  const restPositions = new Float32Array(count * 3);
  const regionFlags = new Uint8Array(count);
  const boneRegions = mesh.skeleton ? buildBoneRegionTable(mesh.skeleton) : new Uint8Array(0);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    restPositions[i * 3] = x;
    restPositions[i * 3 + 1] = y;
    restPositions[i * 3 + 2] = z;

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

    let rFlag = 0;
    if (wArm > 0.35) rFlag |= REGION_ARM;
    if (wLeg > 0.35) rFlag |= REGION_LEG;
    if (wHead > 0.45) rFlag |= REGION_HEAD;
    if (wNeck > 0.35) rFlag |= REGION_NECK;
    regionFlags[i] = rFlag;

    const absX = Math.abs(x);
    let dx = 0;
    let dy = 0;
    let dz = 0;

    if (wHead > 0.5 && y > 1.56) {
      // Keep skull tucked cleanly inside the alpine helmet
      const tuck = smoothstep(1.58, 1.66, y) * -0.004;
      dx = nx * tuck;
      dy = ny * tuck;
      dz = nz * tuck;
    } else if (wArm > 0.32 && absX > 0.165) {
      // Continuous tailored ski jacket sleeves projected smoothly onto an elliptical sleeve envelope
      // (eliminates Xbot bicep/elbow/forearm armor steps while keeping 100% SkinnedMesh articulation)
      const handMask = smoothstep(0.65, 0.71, absX);
      const ay = y - 1.438;
      const az = z + 0.05;
      const rCur = Math.hypot(ay, az);
      const armT = clamp((absX - 0.17) / 0.50, 0, 1);
      const rTarget = 0.072 * (1 - armT) + 0.056 * armT;
      // Subtle deterministic elbow fabric folds around |x| ~ 0.43m
      const elbowProx = Math.exp(-Math.pow((absX - 0.43) / 0.075, 2));
      const fold = Math.sin(absX * 64 + y * 24 + z * 28) * 0.003 * elbowProx;
      const blend = (1 - handMask) * smoothstep(0.165, 0.22, absX) * 0.82;

      if (rCur > 1e-4 && handMask < 0.99) {
        const rDesired = Math.max(rCur + 0.012 * (1 - handMask), rTarget + fold);
        const rNew = rCur + (rDesired - rCur) * blend;
        const scaleR = rNew / rCur;
        dy = ay * (scaleR - 1);
        dz = az * (scaleR - 1);
        dx = nx * 0.006 * (1 - handMask);
      }
    } else if (y < 0.925 && (wLeg > 0.22 || y < 0.87)) {
      // Continuous relaxed snow pants projected smoothly onto a tailored pant-leg envelope
      // (eliminates Xbot robotic kneecap & thigh plate steps completely)
      if (y < 0.095) {
        // Keep Xbot robot foot tucked inside SculptedSnowboardBoot
        const footTuck = -0.006 * (1 - smoothstep(0.06, 0.095, y));
        dx = nx * footTuck;
        dy = ny * footTuck;
        dz = nz * footTuck;
      } else {
        const side = x >= 0 ? 1 : -1;
        const legCx = side * 0.088;
        const legCz = 0.006;
        const lx = x - legCx;
        const lz = z - legCz;
        const rCur = Math.hypot(lx, lz);

        // Smooth snow-pant radius profile from upper thigh down to flared boot cuff
        const legT = clamp((y - 0.12) / 0.78, 0, 1); // 0 = ankle, 1 = upper thigh
        const cuffFlare = smoothstep(0.28, 0.12, y) * 0.014;
        const rTarget = (0.092 + legT * 0.026) + cuffFlare;

        const kneeProx = Math.exp(-Math.pow((y - 0.53) / 0.085, 2));
        const kneeFold = Math.sin(y * 52 + x * 26 + z * 22) * 0.0032 * kneeProx;

        // Avoid inner-thigh overlap near x = 0 at crotch
        const innerCrotchGuard = smoothstep(0.015, 0.055, absX) * (1 - smoothstep(0.76, 0.92, y) * 0.45);
        const blend = smoothstep(0.095, 0.14, y) * 0.82 * innerCrotchGuard;

        if (rCur > 1e-4) {
          const rDesired = Math.max(rCur + 0.014, rTarget + kneeFold);
          const rNew = rCur + (rDesired - rCur) * blend;
          const scaleR = rNew / rCur;
          dx = lx * (scaleR - 1);
          dz = lz * (scaleR - 1);
          dy = ny * 0.004;
        }
      }
    } else {
      // Continuous tailored athletic alpine ski jacket torso (y in [0.925, 1.56])
      // Smoothly project recessed waist/mid-torso vertices outward onto a straight-draping
      // athletic ski-jacket elliptical envelope (ZERO pinched corset, ZERO hip shelf)
      const zCenter = 0.004;
      const collarMask = smoothstep(1.47, 1.54, y) * (1 - smoothstep(0.10, 0.16, absX));
      const shoulderMask = smoothstep(1.38, 1.48, y);

      // Smooth elliptical jacket cross-section: relaxed hem (0.93) -> athletic straight waist (1.15) -> chest (1.38)
      const hemToChest = clamp((y - 0.925) / 0.48, 0, 1);
      const envRx = 0.214 - Math.sin(hemToChest * Math.PI) * 0.010; // ~0.214 at hem/chest, ~0.204 at waist
      const envRz = 0.146 - Math.sin(hemToChest * Math.PI) * 0.006;

      // Subtle deterministic waist hem fabric drape folds
      const hemProx = Math.exp(-Math.pow((y - 1.02) / 0.08, 2));
      const torsoFold = Math.sin(y * 44 + x * 20) * Math.cos(z * 26) * 0.0028 * hemProx;

      const ang = Math.atan2(z - zCenter, x);
      const targetX = Math.cos(ang) * (envRx + torsoFold);
      const targetZ = zCenter + Math.sin(ang) * (envRz + torsoFold);
      const rCur = Math.hypot(x, z - zCenter);
      const rEnv = Math.hypot(targetX, targetZ - zCenter);

      // Strong envelope projection through waist & lower torso (y in [0.925, 1.38]), tapering gently at shoulders & collar
      const torsoEnvBlend =
        (1 - collarMask) *
        (1 - shoulderMask * 0.55) *
        (1 - smoothstep(0.175, 0.245, absX));

      if (rCur > 1e-4 && rEnv > rCur) {
        const push = (rEnv - rCur) * torsoEnvBlend;
        dx = (x / rCur) * push + nx * 0.010 * (1 - torsoEnvBlend);
        dz = ((z - zCenter) / rCur) * push + nz * 0.010 * (1 - torsoEnvBlend);
        dy = ny * 0.006;
      } else {
        const infl = 0.013 * (1 - collarMask * 0.3) + collarMask * 0.008 + torsoFold;
        dx = nx * infl;
        dy = ny * infl * 0.5;
        dz = nz * infl;
      }
    }

    posAttr.setXYZ(i, x + dx, y + dy, z + dz);
  }

  posAttr.needsUpdate = true;
  geom.computeVertexNormals();
  mesh.geometry = geom;

  return { mesh, restPositions, regionFlags };
}

/**
 * Paints crisp anatomical color-blocking directly onto the sculpted SkinnedMesh vertices:
 * - Glacier-white (#f1f5f9) upper chest & raglan shoulder yoke with tailored seam line
 * - Deep matte alpine navy (#15253d) lower torso & sleeves + baked waterproof front zipper track
 * - Matte charcoal-navy (#0f172a) storm collar
 * - Matte charcoal (#232c38) snow pants below the jacket hem with cuff reinforcement trim
 */
function paintGarmentVertexColors(record: GarmentMeshRecord, isErrorDemo: boolean): void {
  const { mesh, restPositions, regionFlags } = record;
  const geom = mesh.geometry;
  const count = restPositions.length / 3;

  let colorAttr = geom.attributes.color as THREE.BufferAttribute | undefined;
  if (!colorAttr || colorAttr.count !== count) {
    colorAttr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geom.setAttribute('color', colorAttr);
  }

  const glacierWhite = new THREE.Color(isErrorDemo ? '#fda4af' : '#f1f5f9');
  const seamLine = new THREE.Color(isErrorDemo ? '#881337' : '#94a3b8');
  const alpineNavy = new THREE.Color(isErrorDemo ? '#9f1239' : '#15253d');
  const jacketHem = new THREE.Color(isErrorDemo ? '#7f1d1d' : '#0f1b2d');
  const stormCollar = new THREE.Color(isErrorDemo ? '#4c0519' : '#0f172a');
  const zipperTrack = new THREE.Color(isErrorDemo ? '#4c0519' : '#0b1320');
  const snowPants = new THREE.Color(isErrorDemo ? '#7f1d1d' : '#232c38');
  const cuffTrim = new THREE.Color(isErrorDemo ? '#4c0519' : '#161d27');
  const balaclavaDark = new THREE.Color('#141c2b');
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = restPositions[i * 3];
    const y = restPositions[i * 3 + 1];
    const z = restPositions[i * 3 + 2];
    const absX = Math.abs(x);
    const flags = regionFlags[i];

    const isHead = (flags & REGION_HEAD) !== 0;
    const isNeck = (flags & REGION_NECK) !== 0;
    const isArm = (flags & REGION_ARM) !== 0;
    const isLeg = (flags & REGION_LEG) !== 0;

    if (isHead && y > 1.56) {
      tmp.copy(balaclavaDark);
    } else if (isNeck || (y >= 1.495 && absX < 0.115)) {
      tmp.copy(stormCollar);
    } else if (y < 0.925 && (isLeg || y < 0.89)) {
      // Matte charcoal snow pants with subtle cuff reinforcement trim at boot top
      tmp.copy(y >= 0.105 && y <= 0.155 ? cuffTrim : snowPants);
    } else {
      // Tailored ski jacket: crisp glacier-white upper chest/raglan yoke above seam line, deep matte navy below
      const raglanSeamY = 1.305 + Math.max(0, absX - 0.15) * 0.45;
      const inWhiteYoke = !isArm
        ? y >= raglanSeamY
        : absX < 0.245 && y >= raglanSeamY - 0.012;
      const distToSeam = Math.abs(y - raglanSeamY);

      if (distToSeam < 0.0065 && absX < 0.24) {
        tmp.copy(seamLine);
      } else if (inWhiteYoke) {
        tmp.copy(glacierWhite);
      } else if (y >= 0.925 && y < 0.955 && !isArm) {
        tmp.copy(jacketHem);
      } else {
        tmp.copy(alpineNavy);
      }

      // Clean baked waterproof front zipper track on jacket centerline (zero floating box)
      if (!isArm && z > 0.055 && absX < 0.010 && y >= 0.93 && y <= 1.505) {
        tmp.copy(zipperTrack);
      }
    }

    colorAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }

  colorAttr.needsUpdate = true;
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

interface SegmentTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  length: number;
}

function useSegmentTransform(start: Vec3, end: Vec3): SegmentTransform {
  return useMemo(() => {
    const a = new THREE.Vector3(start.x, start.y, start.z);
    const b = new THREE.Vector3(end.x, end.y, end.z);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const len = Math.max(dir.length(), 0.001);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir.clone().normalize());
    return { position: mid, quaternion: quat, length: len };
  }, [start.x, start.y, start.z, end.x, end.y, end.z]);
}

function GearMaterial({
  color,
  roughness = 0.72,
  metalness = 0.05,
  clearcoat = 0,
  sheen = 0.35,
  primary = false,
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
  const resolvedColor = ghostMode ? '#9f1239' : color;
  const opacity = ghostMode ? 0.6 : xray ? 0.28 : 1;
  const depthWrite = ghostMode ? primary : !xray;

  return (
    <meshPhysicalMaterial
      key={ghostMode ? 'ghost' : xray ? 'xray' : 'opaque'}
      color={resolvedColor}
      roughness={xray ? 0.26 : roughness}
      metalness={xray ? 0.08 : ghostMode ? 0.05 : metalness}
      sheen={isTranslucent ? 0 : sheen}
      sheenRoughness={0.62}
      clearcoat={isTranslucent ? 0 : clearcoat}
      clearcoatRoughness={0.22}
      emissive={ghostMode ? '#881337' : '#000000'}
      emissiveIntensity={ghostMode ? 0.08 : 0}
      transparent={isTranslucent}
      opacity={opacity}
      depthWrite={depthWrite}
    />
  );
}

/**
 * Sculpted insulated dark snowboard mitten/glove portaled onto LeftHand / RightHand bone,
 * occluding the splayed 5-finger robot hand in normal mode.
 */
function SnowboardMitten({
  handDir,
  isErrorDemo,
}: {
  handDir: THREE.Vector3;
  isErrorDemo: boolean;
}) {
  const quat = useMemo(() => {
    const dir = handDir.lengthSq() > 1e-4 ? handDir.clone().normalize() : UP_AXIS;
    return new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
  }, [handDir]);

  const shellColor = isErrorDemo ? '#881337' : '#111827';
  const cuffColor = isErrorDemo ? '#4c0519' : '#1e293b';
  const accentColor = isErrorDemo ? '#fda4af' : '#334155';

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
 * Sculpted matte-dark storm neck gaiter & fitted lower-face balaclava contour portaled onto
 * the Neck bone, rising cleanly to meet the panoramic goggles with zero black robot void.
 */
function AlpineNeckGaiter({ isErrorDemo }: { isErrorDemo: boolean }) {
  const gaiterColor = isErrorDemo ? '#4c0519' : '#111a28';
  return (
    <group name="alpine-neck-gaiter" position={[0, 4.2, 0.5]} scale={100}>
      {/* Fitted storm neck gaiter tube */}
      <mesh position={[0, 0.008, 0]} castShadow>
        <cylinderGeometry args={[0.088, 0.106, 0.132, 24]} />
        <meshPhysicalMaterial
          color={gaiterColor}
          roughness={0.9}
          metalness={0.02}
          sheen={0.22}
        />
      </mesh>
      {/* Contoured lower-face chin/jaw fleece shield meeting the goggle lower rim */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.072, 0.024]}
        scale={[0.088, 0.068, 0.086]}
        castShadow
      >
        <meshPhysicalMaterial
          color={gaiterColor}
          roughness={0.88}
          metalness={0.02}
          sheen={0.2}
        />
      </mesh>
    </group>
  );
}

/**
 * Matte white alpine helmet with sleek brim + iridescent sapphire-orange panoramic curved ski goggles
 * + elastic goggle strap parented directly to Head bone.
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

  return (
    <group name="alpine-ski-helmet" position={[0, 8.6, 1.0]} scale={100}>
      {/* Sculpted matte alpine-white half-shell helmet */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.02, -0.008]}
        scale={[0.123, 0.126, 0.135]}
        castShadow={!isTranslucent}
      >
        <GearMaterial
          color={isErrorDemo ? '#be123c' : '#f8fafc'}
          roughness={0.64}
          metalness={0.02}
          clearcoat={0.08}
          sheen={0.18}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Secondary helmet details (front brim, ear pads, goggle frame & strap) — hidden in X-Ray/Ghost to avoid double-alpha overlap seams */}
      {!isTranslucent && (
        <>
          {/* Subtle sculpted matte white front helmet brim */}
          <mesh
            position={[0, 0.032, 0.095]}
            rotation={[0.24, 0, 0]}
            scale={[0.112, 0.018, 0.058]}
            geometry={UNIT_SPHERE}
            castShadow
          >
            <meshPhysicalMaterial
              color={isErrorDemo ? '#be123c' : '#f8fafc'}
              roughness={0.64}
              metalness={0.02}
            />
          </mesh>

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
      <mesh position={[0, -0.014, 0.058]} scale={[0.108, 0.058, 0.086]}>
        <cylinderGeometry args={[1, 1, 1, 28, 1, true, -Math.PI * 0.39, Math.PI * 0.78]} />
        <meshPhysicalMaterial
          key={ghostMode ? 'goggle-ghost' : xray ? 'goggle-xray' : 'goggle-opaque'}
          map={!isTranslucent ? goggleLensMap : null}
          color={ghostMode ? '#9f1239' : isTranslucent ? '#0284c7' : '#ffffff'}
          emissive={ghostMode ? '#881337' : '#f97316'}
          emissiveIntensity={ghostMode ? 0.08 : xray ? 0.1 : 0.12}
          metalness={isTranslucent ? 0.18 : 0.84}
          roughness={0.08}
          clearcoat={isTranslucent ? 0 : 1}
          clearcoatRoughness={0.04}
          iridescence={isTranslucent ? 0 : 1}
          iridescenceIOR={1.42}
          iridescenceThicknessRange={[180, 480]}
          side={THREE.DoubleSide}
          transparent={isTranslucent}
          opacity={ghostMode ? 0.52 : xray ? 0.26 : 1}
          depthWrite={false}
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

  return (
    <group position={[ankle.x, ankle.y, ankle.z]} rotation={[0, -degToRad(stanceAngleDeg), 0]}>
      {/* Primary sculpted rounded boot foot-shell (single unified silhouette in X-Ray/Ghost) */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.032, -0.022]}
        scale={[0.062, 0.054, 0.132]}
        castShadow={!isTranslucent}
      >
        <GearMaterial
          color="#1e293b"
          roughness={0.72}
          metalness={0.05}
          primary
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

/**
 * Internal glowing bone segment for X-Ray biomechanical skeleton mode.
 */
function XRayBone({
  start,
  end,
  radius,
  color,
}: {
  start: Vec3;
  end: Vec3;
  radius: number;
  color: string;
}) {
  const { position, quaternion, length } = useSegmentTransform(start, end);
  return (
    <mesh
      geometry={UNIT_CYLINDER}
      position={position}
      quaternion={quaternion}
      scale={[radius, length, radius]}
    >
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.68}
        roughness={0.22}
      />
    </mesh>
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

    const records: GarmentMeshRecord[] = [];
    cloned.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const skinned = obj as THREE.SkinnedMesh;
        const record = sculptContinuousGarmentGeometry(skinned);
        paintGarmentVertexColors(record, false);
        records.push(record);
      }
    });

    return {
      clonedScene: cloned,
      bones: rigBones,
      armatureScale: scale,
      garmentRecords: records,
    };
  }, [gltf.scene]);

  // Dispose cloned Skeleton.boneTexture and sculpted BufferGeometry GPU resources cleanly on unmount
  useEffect(() => {
    return () => {
      for (const rec of garmentRecords) {
        rec.mesh.geometry.dispose();
        rec.mesh.skeleton?.dispose();
      }
    };
  }, [garmentRecords]);

  // Repaint vertex color blocking when isErrorDemo toggles (instant, zero geometry re-clone)
  useEffect(() => {
    for (const rec of garmentRecords) {
      paintGarmentVertexColors(rec, isErrorDemo);
    }
    invalidate();
  }, [garmentRecords, isErrorDemo, invalidate]);

  // Allocate & dispose continuous single-piece PBR fabric materials inside useEffect for StrictMode safety
  useEffect(() => {
    const isTranslucent = ghostMode || xray;
    const castShadows = !isTranslucent;
    const fabricMaps = !isTranslucent ? getRipstopFabricMaps() : null;

    const garmentMat = new THREE.MeshPhysicalMaterial({
      color: ghostMode ? '#be123c' : xray ? '#94a3b8' : '#ffffff',
      vertexColors: !isTranslucent,
      bumpMap: fabricMaps?.bumpMap ?? null,
      bumpScale: 0.0045,
      roughnessMap: fabricMaps?.roughnessMap ?? null,
      roughness: ghostMode ? 0.5 : xray ? 0.26 : 0.85,
      metalness: ghostMode ? 0.04 : xray ? 0.06 : 0.02,
      sheen: isTranslucent ? 0 : 0.28,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(isErrorDemo ? '#fda4af' : '#cbd5e1'),
      clearcoat: 0,
      emissive: new THREE.Color(ghostMode ? '#881337' : '#000000'),
      emissiveIntensity: ghostMode ? 0.12 : 0,
      transparent: isTranslucent,
      opacity: ghostMode ? 0.52 : xray ? 0.24 : 1,
      depthWrite: ghostMode ? true : !xray,
    });

    for (const rec of garmentRecords) {
      const mesh = rec.mesh;
      mesh.visible = true;
      mesh.material = garmentMat;
      mesh.castShadow = castShadows;
      mesh.receiveShadow = castShadows;
      mesh.frustumCulled = false;
    }
    invalidate();

    return () => {
      garmentMat.dispose();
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

    // Hide splayed 5-finger robot hands inside SnowboardMitten in normal clad mode
    const fingerScale = !xray && !ghostMode ? 0.001 : 1;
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

    // 5. Retarget balancing arms with natural ~25-35° athletic snowboarding elbow bend
    // Forearms angled gently forward/downward in relaxed balance over nose (+X) and tail (-X)
    if (rightArm && rightForeArm) {
      const relaxedRightElbow: Vec3 = {
        x: pose.rightElbow.x - 0.02,
        y: pose.rightElbow.y - 0.085,
        z: pose.rightElbow.z + 0.045,
      };
      const relaxedRightHand: Vec3 = {
        x: pose.rightHand.x - 0.085,
        y: pose.rightHand.y - 0.095,
        z: pose.rightHand.z - 0.145,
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
        x: pose.leftElbow.x + 0.02,
        y: pose.leftElbow.y - 0.085,
        z: pose.leftElbow.z + 0.045,
      };
      const relaxedLeftHand: Vec3 = {
        x: pose.leftHand.x + 0.085,
        y: pose.leftHand.y - 0.095,
        z: pose.leftHand.z - 0.145,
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

  const showCladAccessories = !xray && !ghostMode;

  return (
    <>
      <group name="xbot-rig-root" rotation={[0, Math.PI, 0]}>
        {/* Continuous sculpted single-piece SkinnedMesh snowboarder garment */}
        <primitive object={clonedScene} />

        {/* Fitted storm neck gaiter & lower-face balaclava contour meeting the goggles */}
        {showCladAccessories && bones.neck &&
          createPortal(<AlpineNeckGaiter isErrorDemo={isErrorDemo} />, bones.neck)}

        {/* Sculpted insulated snowboard mittens over hands (finger bones scaled to 0.001) */}
        {showCladAccessories && bones.rightHand &&
          createPortal(
            <SnowboardMitten handDir={rightHandDir} isErrorDemo={isErrorDemo} />,
            bones.rightHand,
          )}
        {showCladAccessories && bones.leftHand &&
          createPortal(
            <SnowboardMitten handDir={leftHandDir} isErrorDemo={isErrorDemo} />,
            bones.leftHand,
          )}

        {/* Sculpted helmet & curved ski goggles (clean single shell in X-Ray/Ghost) */}
        {bones.head &&
          createPortal(
            <HeadMountedAlpineHelmet isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.head,
          )}
      </group>

      {/* Refined Glowing Amber COM 3D Orb + Fine Plumb Line */}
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
          {/* Fine, crisp vertical amber plumb line dropping straight to board/snow plane */}
          <XRayBone start={pose.com} end={pose.comGroundProjection} radius={0.004} color="#f59e0b" />
        </group>
      )}

      {/* Bone-locked X-Ray Internal Biomechanical Skeleton */}
      {xray && (
        <group name="biomech-xray-skeleton">
          {XRAY_SEGMENTS.map((seg, idx) => (
            <mesh
              key={`${seg.from}-${seg.to}`}
              ref={(el) => {
                xraySegRefs.current[idx] = el;
              }}
              geometry={UNIT_CYLINDER}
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
