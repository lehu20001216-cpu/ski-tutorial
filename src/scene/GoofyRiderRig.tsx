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
 * Sleek matte alpine ski-jacket torso/waist shell parented to Spine1/Spine2
 * to bridge Xbot's waist gap so the rider reads unmistakably as a clad snowboarder.
 */
function AlpineSkiJacketShell({
  isErrorDemo,
  xray,
  ghostMode,
}: {
  isErrorDemo: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const shellColor = isErrorDemo ? '#9f1239' : '#273549';
  const collarColor = isErrorDemo ? '#be123c' : '#f1f5f9';
  const accentColor = isErrorDemo ? '#fda4af' : '#ea580c';

  return (
    <group name="alpine-ski-jacket" position={[0, 4.5, 0.2]} scale={100}>
      {/* Main insulated alpine shell torso & waist skirt bridging down to hips */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, 0.04, 0.004]}
        scale={[0.174, 0.37, 0.148]}
        castShadow={!isTranslucent}
        receiveShadow={!isTranslucent}
      >
        <GearMaterial
          color={shellColor}
          roughness={0.74}
          metalness={0.04}
          sheen={0.48}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Rounded upper chest / shoulder yoke */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.168, 0.004]}
        scale={[0.192, 0.122, 0.152]}
        castShadow={!isTranslucent}
      >
        <GearMaterial
          color={shellColor}
          roughness={0.74}
          metalness={0.04}
          sheen={0.48}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Decorative glacier-white collar & burnt-orange zipper (hidden in X-Ray) */}
      {!xray && (
        <>
          {/* Glacier-white alpine storm collar neatly seated at neck base */}
          <mesh
            geometry={UNIT_CYLINDER}
            position={[0, 0.252, 0.004]}
            scale={[0.118, 0.056, 0.112]}
          >
            <GearMaterial
              color={collarColor}
              roughness={0.68}
              metalness={0.04}
              sheen={0.4}
              xray={xray}
              ghostMode={ghostMode}
            />
          </mesh>
          {/* Inner matte charcoal neck gaiter */}
          <mesh
            geometry={UNIT_CYLINDER}
            position={[0, 0.278, 0.004]}
            scale={[0.094, 0.048, 0.094]}
          >
            <GearMaterial
              color="#1e293b"
              roughness={0.78}
              metalness={0.04}
              xray={xray}
              ghostMode={ghostMode}
            />
          </mesh>
          {/* Burnt-orange waterproof front zipper strip proud on shell surface */}
          <mesh
            geometry={UNIT_BOX}
            position={[0, 0.052, 0.152]}
            scale={[0.018, 0.34, 0.012]}
          >
            <GearMaterial
              color={accentColor}
              roughness={0.42}
              metalness={0.06}
              xray={xray}
              ghostMode={ghostMode}
            />
          </mesh>
          {/* Subtle shoulder accent tabs */}
          <mesh
            geometry={UNIT_BOX}
            position={[-0.148, 0.224, 0.004]}
            scale={[0.068, 0.022, 0.088]}
          >
            <GearMaterial color={accentColor} roughness={0.5} xray={xray} ghostMode={ghostMode} />
          </mesh>
          <mesh
            geometry={UNIT_BOX}
            position={[0.148, 0.224, 0.004]}
            scale={[0.068, 0.022, 0.088]}
          >
            <GearMaterial color={accentColor} roughness={0.5} xray={xray} ghostMode={ghostMode} />
          </mesh>
        </>
      )}
    </group>
  );
}

/**
 * Matte technical snow-pants hip/pelvis connector parented to Hips bone
 * so there is zero visible robot ball-joint gap at the waist or pelvis.
 */
function AlpineSnowPantsPelvis({
  isErrorDemo,
  xray,
  ghostMode,
}: {
  isErrorDemo: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const isTranslucent = ghostMode || xray;
  const pantsColor = isErrorDemo ? '#881337' : '#1e293b';

  return (
    <group name="alpine-snow-pants-pelvis" position={[0, 1.0, 0]} scale={100}>
      {/* Seamless matte snow-pants hip & waist block */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, 0.02, 0]}
        scale={[0.162, 0.22, 0.126]}
        castShadow={!isTranslucent}
        receiveShadow={!isTranslucent}
      >
        <GearMaterial
          color={pantsColor}
          roughness={0.82}
          metalness={0.04}
          sheen={0.35}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>
      {/* Rounded lower pelvis bridge */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, -0.055, 0]}
        scale={[0.158, 0.095, 0.122]}
        castShadow={!isTranslucent}
      >
        <GearMaterial
          color={pantsColor}
          roughness={0.82}
          metalness={0.04}
          sheen={0.35}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>
    </group>
  );
}

/**
 * Sleek alpine ski helmet + curved iridescent cyan-gold goggles parented directly to the
 * rigged humanoid's Head bone (Xbot head local space: +Y up, +Z face forward, 100 units = 1m).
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

  return (
    <group name="alpine-ski-helmet" position={[0, 8.6, 1.2]} scale={100}>
      {/* Sculpted matte glacier-white half-shell alpine helmet */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.018, -0.008]}
        scale={[0.118, 0.122, 0.13]}
        castShadow={!isTranslucent}
      >
        <GearMaterial
          color={isErrorDemo ? '#be123c' : '#f8fafc'}
          roughness={0.28}
          metalness={0.08}
          clearcoat={0.45}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Secondary decorative helmet trim hidden in X-Ray mode to prevent multi-layer alpha popping */}
      {!xray && (
        <>
          {/* Matte slate lower rim & ear protection */}
          <mesh
            geometry={UNIT_CYLINDER}
            position={[0, -0.02, -0.018]}
            scale={[0.121, 0.068, 0.116]}
            castShadow={!isTranslucent}
          >
            <GearMaterial color="#1e293b" roughness={0.62} xray={xray} ghostMode={ghostMode} />
          </mesh>

          {/* Burnt-orange aero vent ridge */}
          <mesh position={[0, 0.124, -0.01]} scale={[0.026, 0.018, 0.14]} geometry={UNIT_BOX}>
            <GearMaterial
              color={isErrorDemo ? '#9f1239' : '#ea580c'}
              roughness={0.32}
              clearcoat={0.3}
              xray={xray}
              ghostMode={ghostMode}
            />
          </mesh>

          {/* Elastic goggle strap wrapping helmet */}
          <mesh position={[0, -0.008, -0.008]} scale={[0.124, 0.036, 0.132]} geometry={UNIT_CYLINDER}>
            <GearMaterial color="#0f172a" roughness={0.78} xray={xray} ghostMode={ghostMode} />
          </mesh>
        </>
      )}

      {/* Curved iridescent reflective sapphire-cyan panoramic goggles seated over eyes (y = -0.014, openEnded) */}
      <mesh position={[0, -0.014, 0.056]} scale={[0.106, 0.058, 0.082]}>
        <cylinderGeometry args={[1, 1, 1, 24, 1, true, -Math.PI * 0.38, Math.PI * 0.76]} />
        <meshPhysicalMaterial
          key={ghostMode ? 'goggle-ghost' : xray ? 'goggle-xray' : 'goggle-opaque'}
          color={ghostMode ? '#9f1239' : '#0284c7'}
          emissive={ghostMode ? '#881337' : '#0ea5e9'}
          emissiveIntensity={ghostMode ? 0.08 : 0.22}
          metalness={ghostMode ? 0.25 : 0.92}
          roughness={0.06}
          clearcoat={isTranslucent ? 0 : 1}
          clearcoatRoughness={0.04}
          iridescence={isTranslucent ? 0 : 1}
          iridescenceIOR={1.38}
          side={THREE.DoubleSide}
          transparent={isTranslucent}
          opacity={ghostMode ? 0.6 : xray ? 0.34 : 1}
          depthWrite={ghostMode}
        />
      </mesh>
    </group>
  );
}

/**
 * Sculpted snowboard boots locked at the Goofy duck-stance binding angles (+15° right / -9° left)
 * wrapping cleanly around the rigged humanoid's lower ankles.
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
  const accentColor = isLead ? '#38bdf8' : '#ea580c';

  return (
    <group position={[ankle.x, ankle.y, ankle.z]} rotation={[0, -degToRad(stanceAngleDeg), 0]}>
      {/* Main insulated freeride boot shell */}
      <mesh
        geometry={UNIT_BOX}
        position={[0, 0.034, -0.01]}
        scale={[0.112, 0.096, 0.232]}
        castShadow={!ghostMode && !xray}
      >
        <GearMaterial
          color="#1e293b"
          roughness={0.62}
          primary
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Secondary decorative boot sub-meshes hidden in X-Ray mode */}
      {!xray && (
        <>
          {/* Rugged rubber lug sole seated flush on binding baseplate */}
          <mesh
            geometry={UNIT_BOX}
            position={[0, -0.022, -0.014]}
            scale={[0.118, 0.032, 0.258]}
            castShadow={!ghostMode}
          >
            <GearMaterial color="#0f172a" roughness={0.85} xray={xray} ghostMode={ghostMode} />
          </mesh>
          {/* Reinforced rounded toe cap (-Z toe side) */}
          <mesh
            geometry={UNIT_SPHERE}
            position={[0, 0.022, -0.106]}
            scale={[0.058, 0.046, 0.058]}
            castShadow={!ghostMode}
          >
            <GearMaterial color="#0f172a" roughness={0.54} xray={xray} ghostMode={ghostMode} />
          </mesh>
          {/* Upper ankle cuff bridging smoothly into snow pants */}
          <mesh
            geometry={UNIT_CYLINDER}
            position={[0, 0.114, 0.01]}
            scale={[0.062, 0.11, 0.072]}
            castShadow={!ghostMode}
          >
            <GearMaterial color="#334155" roughness={0.68} xray={xray} ghostMode={ghostMode} />
          </mesh>
          {/* BOA power strap + Goofy lead/rear accent */}
          <mesh geometry={UNIT_BOX} position={[0, 0.094, -0.008]} scale={[0.122, 0.026, 0.122]}>
            <GearMaterial color={accentColor} roughness={0.38} xray={xray} ghostMode={ghostMode} />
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

function XRayJoint({
  pos,
  radius,
  color,
}: {
  pos: Vec3;
  radius: number;
  color: string;
}) {
  return (
    <mesh geometry={UNIT_SPHERE} position={[pos.x, pos.y, pos.z]} scale={[radius, radius, radius]}>
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.78}
        roughness={0.2}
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
      roughness: ghostMode ? 0.55 : xray ? 0.24 : 0.72,
      metalness: ghostMode ? 0.05 : xray ? 0.08 : 0.05,
      sheen: isTranslucent ? 0 : 0.45,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color(isErrorDemo ? '#fda4af' : '#94a3b8'),
      clearcoat: 0,
      emissive: new THREE.Color(ghostMode ? '#881337' : '#000000'),
      emissiveIntensity: ghostMode ? 0.08 : 0,
      transparent: isTranslucent,
      opacity: ghostMode ? 0.6 : xray ? 0.28 : 1,
      depthWrite: ghostMode ? true : !xray,
    });

    const jointsMat = new THREE.MeshPhysicalMaterial({
      color: ghostMode ? '#881337' : isErrorDemo ? '#881337' : '#0f172a',
      roughness: ghostMode ? 0.62 : xray ? 0.28 : 0.85,
      metalness: ghostMode ? 0.05 : xray ? 0.08 : 0.05,
      sheen: isTranslucent ? 0 : 0.25,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(isErrorDemo ? '#fb7185' : '#64748b'),
      emissive: new THREE.Color(ghostMode ? '#881337' : '#000000'),
      emissiveIntensity: ghostMode ? 0.08 : 0,
      transparent: isTranslucent,
      opacity: ghostMode ? 0.56 : xray ? 0.24 : 1,
      depthWrite: !isTranslucent,
    });

    clonedScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const mesh = obj as THREE.SkinnedMesh;
        mesh.material = mesh.name.includes('Joints') ? jointsMat : surfaceMat;
        mesh.castShadow = castShadows;
        mesh.receiveShadow = castShadows;
        mesh.frustumCulled = false;
      }
    });
    invalidate();

    return () => {
      surfaceMat.dispose();
      jointsMat.dispose();
    };
  }, [clonedScene, ghostMode, xray, isErrorDemo, invalidate]);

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
      rightShoulder,
      rightArm,
      rightForeArm,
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
    if (leftToeBase) leftToeBase.scale.setScalar(0.55);
    if (rightToeBase) rightToeBase.scale.setScalar(0.55);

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

    // 5. Retarget balancing arms from SkeletonPose
    if (rightArm && rightForeArm) {
      solveArmChain({
        arm: rightArm,
        foreArm: rightForeArm,
        parentWorldQuat: torsoTargetQuat,
        restAxis: NEG_X,
        shoulderPos: pose.rightShoulder,
        elbowPos: pose.rightElbow,
        handPos: pose.rightHand,
      });
    }
    if (leftArm && leftForeArm) {
      solveArmChain({
        arm: leftArm,
        foreArm: leftForeArm,
        parentWorldQuat: torsoTargetQuat,
        restAxis: POS_X,
        shoulderPos: pose.leftShoulder,
        elbowPos: pose.leftElbow,
        handPos: pose.leftHand,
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
  }, [bones, clonedScene, armatureScale, pose, xray, invalidate]);

  return (
    <>
      <group name="xbot-rig-root" rotation={[0, Math.PI, 0]}>
        <primitive object={clonedScene} />
        {bones.hips &&
          createPortal(
            <AlpineSnowPantsPelvis isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.hips,
          )}
        {bones.spine1 &&
          createPortal(
            <AlpineSkiJacketShell isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.spine1,
          )}
        {bones.head &&
          createPortal(
            <HeadMountedAlpineHelmet isErrorDemo={isErrorDemo} xray={xray} ghostMode={ghostMode} />,
            bones.head,
          )}
      </group>

      {/* Bone-locked X-Ray Internal Biomechanical Skeleton & Deepened COM Plumb Line */}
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
          {/* Center of Mass (COM) Glowing Amber Sphere & Deepened Plumb Line */}
          <XRayJoint pos={pose.com} radius={0.056} color="#f59e0b" />
          <XRayBone start={pose.com} end={pose.comGroundProjection} radius={0.011} color="#d97706" />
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
