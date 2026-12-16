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
 * Tapered matte fabric tube portaled directly onto an Xbot bone, aligned strictly along
 * the bone-to-child vector (in Xbot cm units) so sleeves and snow-pant legs wrap limbs
 * with zero exposed robot ball-joints.
 */
function BoneCladTube({
  childPos,
  radiusStart,
  radiusEnd,
  extendStart = 2.5,
  extendEnd = 3.5,
  capStart,
  capEnd,
  color,
  capStartColor,
  roughness = 0.86,
  metalness = 0.03,
  sheen = 0.32,
}: {
  childPos: THREE.Vector3;
  radiusStart: number;
  radiusEnd: number;
  extendStart?: number;
  extendEnd?: number;
  capStart?: number;
  capEnd?: number;
  color: string;
  capStartColor?: string;
  roughness?: number;
  metalness?: number;
  sheen?: number;
}) {
  const { mid, quat, totalLen, endPos } = useMemo(() => {
    const len = Math.max(childPos.length(), 1);
    const dir = childPos.clone().normalize();
    const total = len + extendStart + extendEnd;
    const midpoint = dir.clone().multiplyScalar((len + extendEnd - extendStart) * 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
    return { mid: midpoint, quat: q, totalLen: total, endPos: childPos.clone() };
  }, [childPos, extendStart, extendEnd]);

  return (
    <group>
      <mesh position={mid} quaternion={quat} castShadow receiveShadow>
        <cylinderGeometry args={[radiusEnd, radiusStart, totalLen, 20]} />
        <meshPhysicalMaterial
          color={color}
          roughness={roughness}
          metalness={metalness}
          sheen={sheen}
          sheenRoughness={0.74}
        />
      </mesh>
      {capStart && (
        <mesh geometry={UNIT_SPHERE} scale={[capStart, capStart, capStart]} castShadow>
          <meshPhysicalMaterial
            color={capStartColor ?? color}
            roughness={roughness}
            metalness={metalness}
            sheen={sheen}
            sheenRoughness={0.74}
          />
        </mesh>
      )}
      {capEnd && (
        <mesh
          geometry={UNIT_SPHERE}
          position={endPos}
          scale={[capEnd, capEnd, capEnd]}
          castShadow
        >
          <meshPhysicalMaterial
            color={color}
            roughness={roughness}
            metalness={metalness}
            sheen={sheen}
            sheenRoughness={0.74}
          />
        </mesh>
      )}
    </group>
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
 * Matte dark fleece neck gaiter portaled onto Neck bone to bridge jacket collar and helmet cleanly.
 */
function AlpineNeckGaiter({ isErrorDemo }: { isErrorDemo: boolean }) {
  return (
    <group name="alpine-neck-gaiter" position={[0, 4.0, 0.2]} scale={100}>
      <mesh castShadow>
        <cylinderGeometry args={[0.092, 0.112, 0.125, 20]} />
        <meshPhysicalMaterial
          color={isErrorDemo ? '#4c0519' : '#0f172a'}
          roughness={0.9}
          metalness={0.02}
          sheen={0.2}
        />
      </mesh>
    </group>
  );
}

/**
 * Matte navy + ice-white color-block alpine ski jacket + snow-skirt parented to Spine1.
 * Crisp glacier-white chest/shoulder yoke + deep matte navy lower torso with dark matte collar,
 * draping seamlessly over matte charcoal snow pants (zero waist gap / zero exposed pelvis bowl).
 */
function AlpineSkiJacketShell({
  isErrorDemo,
}: {
  isErrorDemo: boolean;
}) {
  const navyLowerColor = isErrorDemo ? '#9f1239' : '#16263d';
  const navyHemColor = isErrorDemo ? '#881337' : '#111e33';
  const glacierWhiteYoke = isErrorDemo ? '#fda4af' : '#f1f5f9';
  const darkCollarColor = isErrorDemo ? '#4c0519' : '#0f172a';
  const zipperColor = isErrorDemo ? '#4c0519' : '#0f172a';

  return (
    <group name="alpine-ski-jacket" position={[0, 3.0, 0.3]} scale={100}>
      {/* Deep matte navy lower torso & snow-skirt draping generously past the waist/pelvis */}
      <mesh
        position={[0, -0.095, 0.004]}
        scale={[1, 1, 0.85]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.184, 0.214, 0.36, 24]} />
        <meshPhysicalMaterial
          color={navyLowerColor}
          roughness={0.86}
          metalness={0.03}
          sheen={0.34}
          sheenRoughness={0.74}
        />
      </mesh>

      {/* Reinforced lower snow-skirt hem band overlapping charcoal snow pants */}
      <mesh position={[0, -0.275, 0.004]} scale={[1, 1, 0.85]} castShadow>
        <cylinderGeometry args={[0.214, 0.218, 0.055, 24]} />
        <meshPhysicalMaterial color={navyHemColor} roughness={0.88} metalness={0.03} />
      </mesh>

      {/* Crisp glacier-white upper chest color-block panel */}
      <mesh
        position={[0, 0.142, 0.004]}
        scale={[1, 1, 0.84]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.172, 0.186, 0.145, 24]} />
        <meshPhysicalMaterial
          color={glacierWhiteYoke}
          roughness={0.82}
          metalness={0.02}
          sheen={0.32}
          sheenRoughness={0.7}
        />
      </mesh>

      {/* Sculpted glacier-white upper shoulder yoke */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.205, 0.004]}
        scale={[0.218, 0.118, 0.158]}
        castShadow
      >
        <meshPhysicalMaterial
          color={glacierWhiteYoke}
          roughness={0.82}
          metalness={0.02}
          sheen={0.32}
          sheenRoughness={0.7}
        />
      </mesh>

      {/* Dark matte high storm collar seated flush against the neck gaiter */}
      <mesh position={[0, 0.278, 0.004]} castShadow>
        <cylinderGeometry args={[0.112, 0.136, 0.078, 22]} />
        <meshPhysicalMaterial
          color={darkCollarColor}
          roughness={0.88}
          metalness={0.03}
          sheen={0.22}
        />
      </mesh>

      {/* Clean matte waterproof front zipper placket */}
      <mesh geometry={UNIT_BOX} position={[0, -0.02, 0.172]} scale={[0.009, 0.46, 0.008]}>
        <meshStandardMaterial color={zipperColor} roughness={0.62} metalness={0.06} />
      </mesh>

      {/* Minimalist taped chest zip accent */}
      <mesh geometry={UNIT_BOX} position={[0.074, 0.135, 0.156]} scale={[0.052, 0.011, 0.009]}>
        <meshStandardMaterial color={navyLowerColor} roughness={0.68} />
      </mesh>
    </group>
  );
}

/**
 * Matte charcoal technical snow-pants hip/pelvis connector parented to Hips bone
 * seamlessly joining the navy jacket snow-skirt to the articulated thigh pant-legs.
 */
function AlpineSnowPantsPelvis({
  isErrorDemo,
}: {
  isErrorDemo: boolean;
}) {
  const pantsColor = isErrorDemo ? '#7f1d1d' : '#232b36';

  return (
    <group name="alpine-snow-pants-pelvis" position={[0, -0.5, 0]} scale={100}>
      <mesh position={[0, 0.02, 0]} scale={[1, 1, 0.84]} castShadow receiveShadow>
        <cylinderGeometry args={[0.19, 0.194, 0.28, 22]} />
        <meshPhysicalMaterial
          color={pantsColor}
          roughness={0.88}
          metalness={0.03}
          sheen={0.26}
          sheenRoughness={0.78}
        />
      </mesh>
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, -0.075, 0]}
        scale={[0.184, 0.115, 0.148]}
        castShadow
      >
        <meshPhysicalMaterial
          color={pantsColor}
          roughness={0.88}
          metalness={0.03}
          sheen={0.26}
          sheenRoughness={0.78}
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

  // Clone the skinned hierarchy per rig instance so standard & ghost riders never share bones
  const { clonedScene, bones, armatureScale } = useMemo(() => {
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

    return { clonedScene: cloned, bones: rigBones, armatureScale: scale };
  }, [gltf.scene]);

  // Dispose cloned Skeleton.boneTexture GPU resources cleanly on unmount
  useEffect(() => {
    return () => {
      clonedScene.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          (obj as THREE.SkinnedMesh).skeleton?.dispose();
        }
      });
    };
  }, [clonedScene]);

  // Allocate & dispose PBR materials inside useEffect for React <StrictMode> safety
  useEffect(() => {
    const isTranslucent = ghostMode || xray;
    const castShadows = !isTranslucent;

    const surfaceMat = new THREE.MeshPhysicalMaterial({
      color: ghostMode ? '#9f1239' : isErrorDemo ? '#9f1239' : '#1e293b',
      roughness: ghostMode ? 0.52 : xray ? 0.28 : 0.85,
      metalness: ghostMode ? 0.05 : xray ? 0.06 : 0.04,
      sheen: isTranslucent ? 0 : 0.35,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(isErrorDemo ? '#fda4af' : '#94a3b8'),
      clearcoat: 0,
      emissive: new THREE.Color(ghostMode ? '#881337' : '#000000'),
      emissiveIntensity: ghostMode ? 0.1 : 0,
      transparent: isTranslucent,
      opacity: ghostMode ? 0.56 : xray ? 0.24 : 1,
      // Keep depthWrite enabled on unified outer silhouette so back-faces / internal overlaps never create double-alpha seams
      depthWrite: true,
    });

    clonedScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const mesh = obj as THREE.SkinnedMesh;
        const isJointMesh = mesh.name.includes('Joints');
        // In opaque mode, sculpted outerwear shells cover the body so hide Beta_Joints;
        // in translucent Ghost/X-Ray modes, keep Beta_Joints visible with depthWrite: true
        // so the waist/neck/joints form a continuous silhouette without hollow gaps or double-alpha seams.
        mesh.visible = isTranslucent ? true : !isJointMesh;
        mesh.material = surfaceMat;
        mesh.castShadow = castShadows && !isJointMesh;
        mesh.receiveShadow = castShadows && !isJointMesh;
        mesh.frustumCulled = false;
      }
    });
    invalidate();

    return () => {
      surfaceMat.dispose();
    };
  }, [clonedScene, ghostMode, xray, isErrorDemo, invalidate]);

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
    const fingerScale = !xray && !ghostMode ? 0.01 : 1;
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

    // 5. Retarget balancing arms with relaxed, natural athletic snowboarding bend (avoiding stiff T/A-pose)
    if (rightArm && rightForeArm) {
      const relaxedRightElbow: Vec3 = {
        x: pose.rightElbow.x - 0.04,
        y: pose.rightElbow.y - 0.08,
        z: pose.rightElbow.z + 0.02,
      };
      const relaxedRightHand: Vec3 = {
        x: pose.rightHand.x - 0.09,
        y: pose.rightHand.y - 0.12,
        z: pose.rightHand.z - 0.08,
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
        x: pose.leftElbow.x + 0.04,
        y: pose.leftElbow.y - 0.08,
        z: pose.leftElbow.z + 0.02,
      };
      const relaxedLeftHand: Vec3 = {
        x: pose.leftHand.x + 0.09,
        y: pose.leftHand.y - 0.12,
        z: pose.leftHand.z - 0.08,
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

  const showCladOuterwear = !xray && !ghostMode;
  const jacketSleeveColor = isErrorDemo ? '#9f1239' : '#16263d';
  const shoulderCapColor = isErrorDemo ? '#fda4af' : '#f1f5f9';
  const pantsColor = isErrorDemo ? '#7f1d1d' : '#232b36';

  return (
    <>
      <group name="xbot-rig-root" rotation={[0, Math.PI, 0]}>
        <primitive object={clonedScene} />

        {/* Full cohesive clad-snowboarder outerwear in normal mode (omitted in X-Ray/Ghost to avoid double-alpha seams) */}
        {showCladOuterwear && bones.hips &&
          createPortal(<AlpineSnowPantsPelvis isErrorDemo={isErrorDemo} />, bones.hips)}
        {showCladOuterwear && bones.spine1 &&
          createPortal(<AlpineSkiJacketShell isErrorDemo={isErrorDemo} />, bones.spine1)}
        {showCladOuterwear && bones.neck &&
          createPortal(<AlpineNeckGaiter isErrorDemo={isErrorDemo} />, bones.neck)}

        {/* Articulated deep matte navy jacket sleeves with glacier-white shoulder caps */}
        {showCladOuterwear && bones.rightArm && bones.rightForeArm &&
          createPortal(
            <BoneCladTube
              childPos={bones.rightForeArm.position}
              radiusStart={7.5}
              radiusEnd={6.3}
              extendStart={3.0}
              extendEnd={3.2}
              capStart={7.4}
              capStartColor={shoulderCapColor}
              capEnd={6.3}
              color={jacketSleeveColor}
            />,
            bones.rightArm,
          )}
        {showCladOuterwear && bones.rightForeArm && bones.rightHand &&
          createPortal(
            <BoneCladTube
              childPos={bones.rightHand.position}
              radiusStart={6.3}
              radiusEnd={5.5}
              extendStart={2.8}
              extendEnd={3.2}
              capEnd={5.4}
              color={jacketSleeveColor}
            />,
            bones.rightForeArm,
          )}
        {showCladOuterwear && bones.leftArm && bones.leftForeArm &&
          createPortal(
            <BoneCladTube
              childPos={bones.leftForeArm.position}
              radiusStart={7.5}
              radiusEnd={6.3}
              extendStart={3.0}
              extendEnd={3.2}
              capStart={7.4}
              capStartColor={shoulderCapColor}
              capEnd={6.3}
              color={jacketSleeveColor}
            />,
            bones.leftArm,
          )}
        {showCladOuterwear && bones.leftForeArm && bones.leftHand &&
          createPortal(
            <BoneCladTube
              childPos={bones.leftHand.position}
              radiusStart={6.4}
              radiusEnd={5.6}
              extendStart={2.8}
              extendEnd={3.2}
              capEnd={5.5}
              color={jacketSleeveColor}
            />,
            bones.leftForeArm,
          )}

        {/* Sculpted insulated snowboard mittens over hands */}
        {showCladOuterwear && bones.rightHand &&
          createPortal(
            <SnowboardMitten handDir={rightHandDir} isErrorDemo={isErrorDemo} />,
            bones.rightHand,
          )}
        {showCladOuterwear && bones.leftHand &&
          createPortal(
            <SnowboardMitten handDir={leftHandDir} isErrorDemo={isErrorDemo} />,
            bones.leftHand,
          )}

        {/* Relaxed matte charcoal snow pants covering thighs, knees & shins down over boot cuffs */}
        {showCladOuterwear && bones.rightUpLeg && bones.rightLeg &&
          createPortal(
            <BoneCladTube
              childPos={bones.rightLeg.position}
              radiusStart={11.8}
              radiusEnd={9.6}
              extendStart={5.0}
              extendEnd={4.2}
              capStart={11.4}
              capEnd={9.6}
              color={pantsColor}
            />,
            bones.rightUpLeg,
          )}
        {showCladOuterwear && bones.rightLeg && bones.rightFoot &&
          createPortal(
            <BoneCladTube
              childPos={bones.rightFoot.position}
              radiusStart={9.5}
              radiusEnd={10.0}
              extendStart={3.8}
              extendEnd={5.8}
              color={pantsColor}
            />,
            bones.rightLeg,
          )}
        {showCladOuterwear && bones.leftUpLeg && bones.leftLeg &&
          createPortal(
            <BoneCladTube
              childPos={bones.leftLeg.position}
              radiusStart={11.8}
              radiusEnd={9.6}
              extendStart={5.0}
              extendEnd={4.2}
              capStart={11.4}
              capEnd={9.6}
              color={pantsColor}
            />,
            bones.leftUpLeg,
          )}
        {showCladOuterwear && bones.leftLeg && bones.leftFoot &&
          createPortal(
            <BoneCladTube
              childPos={bones.leftFoot.position}
              radiusStart={9.5}
              radiusEnd={10.0}
              extendStart={3.8}
              extendEnd={5.8}
              color={pantsColor}
            />,
            bones.leftLeg,
          )}

        {/* Sculpted helmet & curved ski goggles (clean single shell in X-Ray/Ghost) */}
        {bones.head &&
          createPortal(
            <HeadMountedAlpineHelmet isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.head,
          )}
      </group>

      {/* Restrained Amber COM Sphere + Vertical Plumb Line (cleanly visible in both normal & X-Ray modes) */}
      {!ghostMode && (
        <group name="biomech-com-indicator">
          {/* Glowing amber COM sphere */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={[0.048, 0.048, 0.048]}
            renderOrder={10}
          >
            <meshBasicMaterial
              color="#f59e0b"
              transparent
              opacity={xray ? 0.96 : 0.88}
              depthTest={xray}
              toneMapped={false}
            />
          </mesh>
          {/* Subtle translucent outer halo around COM sphere */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[pose.com.x, pose.com.y, pose.com.z]}
            scale={[0.072, 0.072, 0.072]}
            renderOrder={9}
          >
            <meshBasicMaterial
              color="#fbbf24"
              transparent
              opacity={0.22}
              depthWrite={false}
              depthTest={xray}
              toneMapped={false}
            />
          </mesh>
          {/* Crisp vertical amber plumb line dropping to board/snow plane */}
          <XRayBone start={pose.com} end={pose.comGroundProjection} radius={0.0075} color="#f59e0b" />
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
