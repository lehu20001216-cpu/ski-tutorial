import { useMemo } from 'react';
import * as THREE from 'three';
import type { SkeletonPose, Vec3 } from '@/domain/types';
import { degToRad } from './math';

interface GoofyRiderRigProps {
  pose: SkeletonPose;
  showSkeletonOverlay: boolean;
  isErrorDemo?: boolean;
  ghostMode?: boolean;
}

// Shared unit geometries reused across all limbs and joints (zero allocation per slider tick)
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 16);
const UNIT_CAPSULE = new THREE.CapsuleGeometry(1, 1, 8, 16);
const UNIT_SPHERE = new THREE.SphereGeometry(1, 18, 18);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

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

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

interface SuitMaterialOpts {
  color: string;
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  xray: boolean;
  ghostMode: boolean;
}

function SuitMaterial({
  color,
  roughness = 0.62,
  metalness = 0.06,
  emissive = '#000000',
  emissiveIntensity = 0,
  xray,
  ghostMode,
}: SuitMaterialOpts) {
  const isTranslucent = ghostMode || xray;
  const resolvedColor = ghostMode ? '#e11d48' : color;
  const opacity = ghostMode ? 0.42 : xray ? 0.3 : 1;

  return (
    <meshStandardMaterial
      key={isTranslucent ? 'translucent' : 'opaque'}
      color={resolvedColor}
      roughness={xray ? 0.25 : roughness}
      metalness={xray ? 0.12 : metalness}
      emissive={ghostMode ? '#be123c' : emissive}
      emissiveIntensity={ghostMode ? 0.22 : emissiveIntensity}
      transparent={isTranslucent}
      opacity={opacity}
      depthWrite={!isTranslucent}
    />
  );
}

/**
 * Sculpted clad limb segment using shared CapsuleGeometry for smooth anatomical outerwear.
 */
function CladLimb({
  start,
  end,
  radiusX,
  radiusZ,
  color,
  roughness = 0.68,
  xray,
  ghostMode,
}: {
  start: Vec3;
  end: Vec3;
  radiusX: number;
  radiusZ?: number;
  color: string;
  roughness?: number;
  xray: boolean;
  ghostMode: boolean;
}) {
  const { position, quaternion, length } = useSegmentTransform(start, end);
  const rz = radiusZ ?? radiusX;
  // CapsuleGeometry(1, 1) has total height = 3 (1 cylinder + 2*1 hemisphere caps)
  const scaleY = Math.max(length / 2.35, 0.02);

  return (
    <mesh
      geometry={UNIT_CAPSULE}
      position={position}
      quaternion={quaternion}
      scale={[radiusX, scaleY, rz]}
      castShadow={!ghostMode && !xray}
      receiveShadow={!ghostMode && !xray}
    >
      <SuitMaterial color={color} roughness={roughness} xray={xray} ghostMode={ghostMode} />
    </mesh>
  );
}

/**
 * Accent band/cuff wrapped around a limb at parameter t in [0, 1].
 */
function LimbBand({
  start,
  end,
  t,
  radius,
  bandHeight,
  color,
  xray,
  ghostMode,
}: {
  start: Vec3;
  end: Vec3;
  t: number;
  radius: number;
  bandHeight: number;
  color: string;
  xray: boolean;
  ghostMode: boolean;
}) {
  const { quaternion } = useSegmentTransform(start, end);
  const pos = useMemo(() => lerpVec3(start, end, t), [start, end, t]);

  return (
    <mesh
      geometry={UNIT_CYLINDER}
      position={[pos.x, pos.y, pos.z]}
      quaternion={quaternion}
      scale={[radius, bandHeight, radius]}
    >
      <SuitMaterial color={color} roughness={0.45} xray={xray} ghostMode={ghostMode} />
    </mesh>
  );
}

/**
 * Sculpted multi-part snowboard boot locked into the Goofy binding angle (+15° right / -9° left).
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
    <group position={[ankle.x, ankle.y, ankle.z]} rotation={[0, degToRad(stanceAngleDeg), 0]}>
      {/* Rugged rubber sole */}
      <mesh
        geometry={UNIT_BOX}
        position={[0, -0.028, -0.015]}
        scale={[0.114, 0.032, 0.255]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#0f172a" roughness={0.85} xray={xray} ghostMode={ghostMode} />
      </mesh>
      {/* Main insulated boot shell */}
      <mesh
        geometry={UNIT_BOX}
        position={[0, 0.032, -0.01]}
        scale={[0.108, 0.095, 0.23]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#1e293b" roughness={0.58} xray={xray} ghostMode={ghostMode} />
      </mesh>
      {/* Rounded reinforced toe box (-Z toe side) */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.02, -0.105]}
        scale={[0.056, 0.044, 0.055]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#0f172a" roughness={0.5} xray={xray} ghostMode={ghostMode} />
      </mesh>
      {/* Padded upper ankle cuff */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, 0.11, 0.015]}
        scale={[0.056, 0.11, 0.068]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#334155" roughness={0.62} xray={xray} ghostMode={ghostMode} />
      </mesh>
      {/* Ankle power strap + subtle Goofy lead/rear accent */}
      <mesh
        geometry={UNIT_BOX}
        position={[0, 0.092, -0.01]}
        scale={[0.118, 0.028, 0.12]}
      >
        <SuitMaterial color={accentColor} roughness={0.4} xray={xray} ghostMode={ghostMode} />
      </mesh>
    </group>
  );
}

/**
 * Sculpted Alpine Ski Jacket Torso + Pelvis with proper shoulder-width orthonormal basis.
 * Matte slate-navy (#1e293b) + glacier-white (#f8fafc) upper yoke + burnt-orange (#ea580c) accents.
 */
function AlpineJacketTorso({
  pelvis,
  chest,
  leftShoulder,
  rightShoulder,
  isErrorDemo,
  xray,
  ghostMode,
}: {
  pelvis: Vec3;
  chest: Vec3;
  leftShoulder: Vec3;
  rightShoulder: Vec3;
  isErrorDemo: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const { mid, quat, height, shoulderSpan } = useMemo(() => {
    const p = new THREE.Vector3(pelvis.x, pelvis.y, pelvis.z);
    const c = new THREE.Vector3(chest.x, chest.y, chest.z);
    const ls = new THREE.Vector3(leftShoulder.x, leftShoulder.y, leftShoulder.z);
    const rs = new THREE.Vector3(rightShoulder.x, rightShoulder.y, rightShoulder.z);

    const up = c.clone().sub(p);
    const h = Math.max(up.length(), 0.2);
    up.normalize();

    const rightRaw = rs.clone().sub(ls);
    const span = Math.max(rightRaw.length(), 0.28);
    // Project rightRaw perpendicular to up
    const right = rightRaw.sub(up.clone().multiplyScalar(rightRaw.dot(up)));
    if (right.lengthSq() < 0.0001) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    const forward = new THREE.Vector3().crossVectors(right, up).normalize();
    const basis = new THREE.Matrix4().makeBasis(right, up, forward);
    return {
      mid: p.clone().add(c).multiplyScalar(0.5),
      quat: new THREE.Quaternion().setFromRotationMatrix(basis),
      height: h,
      shoulderSpan: span,
    };
  }, [
    pelvis.x,
    pelvis.y,
    pelvis.z,
    chest.x,
    chest.y,
    chest.z,
    leftShoulder.x,
    leftShoulder.y,
    leftShoulder.z,
    rightShoulder.x,
    rightShoulder.y,
    rightShoulder.z,
  ]);

  const jacketMain = isErrorDemo ? '#be123c' : '#1e293b';
  const jacketYoke = isErrorDemo ? '#fda4af' : '#f8fafc';
  const jacketAccent = isErrorDemo ? '#fb7185' : '#ea580c';

  return (
    <group position={mid} quaternion={quat}>
      {/* Sculpted hips / snow pants waist block */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, -height * 0.48, 0]}
        scale={[shoulderSpan * 0.42, 0.115, 0.115]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial
          color={isErrorDemo ? '#9f1239' : '#334155'}
          roughness={0.72}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Lower jacket torso — matte slate-navy */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, -height * 0.12, 0]}
        scale={[shoulderSpan * 0.41, height * 0.62, 0.125]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={jacketMain} roughness={0.62} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Upper chest yoke — crisp glacier-white */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, height * 0.34, 0]}
        scale={[shoulderSpan * 0.46, height * 0.36, 0.132]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={jacketYoke} roughness={0.52} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Burnt-orange alpine chest stripe */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, height * 0.14, 0]}
        scale={[shoulderSpan * 0.445, 0.045, 0.13]}
      >
        <SuitMaterial color={jacketAccent} roughness={0.45} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Center waterproof front zipper strip (both toe-side & heel-side for clean silhouette) */}
      <mesh
        geometry={UNIT_BOX}
        position={[0, height * 0.06, -0.128]}
        scale={[0.018, height * 0.88, 0.012]}
      >
        <SuitMaterial color="#0f172a" roughness={0.4} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* High storm collar */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, height * 0.56, 0]}
        scale={[0.088, 0.08, 0.088]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#0f172a" roughness={0.7} xray={xray} ghostMode={ghostMode} />
      </mesh>
    </group>
  );
}

/**
 * Insulated alpine glove at hand position.
 */
function AlpineGlove({
  elbow,
  hand,
  xray,
  ghostMode,
}: {
  elbow: Vec3;
  hand: Vec3;
  xray: boolean;
  ghostMode: boolean;
}) {
  const { quaternion } = useSegmentTransform(elbow, hand);
  const wrist = useMemo(() => lerpVec3(elbow, hand, 0.84), [elbow, hand]);

  return (
    <group>
      <mesh
        geometry={UNIT_CYLINDER}
        position={[wrist.x, wrist.y, wrist.z]}
        quaternion={quaternion}
        scale={[0.036, 0.045, 0.036]}
      >
        <SuitMaterial color="#ea580c" roughness={0.5} xray={xray} ghostMode={ghostMode} />
      </mesh>
      <mesh
        geometry={UNIT_SPHERE}
        position={[hand.x, hand.y, hand.z]}
        quaternion={quaternion}
        scale={[0.042, 0.056, 0.036]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color="#0f172a" roughness={0.65} xray={xray} ghostMode={ghostMode} />
      </mesh>
    </group>
  );
}

/**
 * Matte half-shell ski helmet with curved iridescent cyan-gold goggles & neck gaiter,
 * smoothly oriented toward pose.gazeTarget.
 */
function SkiHelmetAndGoggles({
  head,
  gazeTarget,
  isErrorDemo,
  xray,
  ghostMode,
}: {
  head: Vec3;
  gazeTarget: Vec3;
  isErrorDemo: boolean;
  xray: boolean;
  ghostMode: boolean;
}) {
  const headQuat = useMemo(() => {
    const dir = new THREE.Vector3(
      gazeTarget.x - head.x,
      gazeTarget.y - head.y,
      gazeTarget.z - head.z,
    );
    if (dir.lengthSq() < 0.0001) return new THREE.Quaternion();
    dir.normalize();
    const m = new THREE.Matrix4().lookAt(
      new THREE.Vector3(0, 0, 0),
      dir.clone().negate(),
      UP_AXIS,
    );
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }, [head.x, head.y, head.z, gazeTarget.x, gazeTarget.y, gazeTarget.z]);

  const isTranslucent = ghostMode || xray;

  return (
    <group position={[head.x, head.y, head.z]} quaternion={headQuat}>
      {/* Insulated neck gaiter / lower face */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, -0.068, 0.005]}
        scale={[0.072, 0.078, 0.076]}
        castShadow={!isTranslucent}
      >
        <SuitMaterial color="#0f172a" roughness={0.82} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Half-shell matte-white alpine helmet dome */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[0, 0.012, -0.005]}
        scale={[0.114, 0.116, 0.122]}
        castShadow={!isTranslucent}
      >
        <SuitMaterial
          color={isErrorDemo ? '#fda4af' : '#f8fafc'}
          roughness={0.32}
          metalness={0.14}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Charcoal rounded ear pads & rear helmet brim */}
      <mesh
        geometry={UNIT_CYLINDER}
        position={[0, -0.022, -0.015]}
        scale={[0.118, 0.068, 0.112]}
        castShadow={!isTranslucent}
      >
        <SuitMaterial color="#1e293b" roughness={0.55} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Helmet top vent accent stripe */}
      <mesh position={[0, 0.115, -0.005]} scale={[0.028, 0.018, 0.135]} geometry={UNIT_BOX}>
        <SuitMaterial
          color={isErrorDemo ? '#e11d48' : '#ea580c'}
          roughness={0.35}
          xray={xray}
          ghostMode={ghostMode}
        />
      </mesh>

      {/* Smooth wrap-around goggle strap band */}
      <mesh position={[0, 0.012, -0.004]} scale={[0.119, 0.036, 0.126]} geometry={UNIT_CYLINDER}>
        <SuitMaterial color="#0f172a" roughness={0.7} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Curved iridescent cyan-gold reflective goggle lens facing +Z (gazeTarget) */}
      <mesh
        position={[0, 0.012, 0.056]}
        rotation={[0, 0, 0]}
        scale={[0.1, 0.056, 0.075]}
      >
        <cylinderGeometry args={[1, 1, 1, 18, 1, false, -Math.PI * 0.36, Math.PI * 0.72]} />
        <meshStandardMaterial
          key={isTranslucent ? 'goggle-trans' : 'goggle-opaque'}
          color={ghostMode ? '#fb7185' : '#38bdf8'}
          emissive={ghostMode ? '#e11d48' : '#f59e0b'}
          emissiveIntensity={ghostMode ? 0.25 : 0.28}
          metalness={0.78}
          roughness={0.12}
          transparent={isTranslucent}
          opacity={ghostMode ? 0.48 : xray ? 0.38 : 1}
          depthWrite={!isTranslucent}
        />
      </mesh>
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
        emissiveIntensity={0.65}
        roughness={0.25}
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
        emissiveIntensity={0.75}
        roughness={0.2}
      />
    </mesh>
  );
}

/**
 * Realistic articulated clad Goofy snowboarder rig driven purely by SkeletonPose coordinates.
 * - showSkeletonOverlay === false: Solid alpine ski jacket, snow pants, boots, gloves & helmet.
 * - showSkeletonOverlay === true: X-Ray translucent outerwear revealing glowing anatomical skeleton & COM plumb line.
 * - ghostMode === true: Translucent crimson comparison silhouette popping cleanly over bright snow.
 */
export function GoofyRiderRig({
  pose,
  showSkeletonOverlay,
  isErrorDemo = false,
  ghostMode = false,
}: GoofyRiderRigProps) {
  const xray = showSkeletonOverlay && !ghostMode;
  const pantsColor = isErrorDemo ? '#9f1239' : '#334155';
  const kneePadColor = isErrorDemo ? '#881337' : '#1e293b';
  const sleeveColor = isErrorDemo ? '#be123c' : '#1e293b';
  const forearmColor = isErrorDemo ? '#e11d48' : '#334155';
  const shoulderCapColor = isErrorDemo ? '#fb7185' : '#ea580c';

  return (
    <group name={ghostMode ? 'goofy-rider-ghost' : 'goofy-rider-rig'}>
      {/* Sculpted Multi-Part Snowboard Boots (+15° Right/Lead, -9° Left/Rear) */}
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

      {/* Articulated Snow Pants — Right (Goofy Lead) Leg */}
      <CladLimb
        start={pose.rightAnkle}
        end={pose.rightKnee}
        radiusX={0.068}
        radiusZ={0.072}
        color={pantsColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      {/* Subtle Glacier-Sky trim stripe on right/lead leg cuff for instant Goofy lead readability */}
      <LimbBand
        start={pose.rightAnkle}
        end={pose.rightKnee}
        t={0.24}
        radius={0.073}
        bandHeight={0.036}
        color="#38bdf8"
        xray={xray}
        ghostMode={ghostMode}
      />
      <CladLimb
        start={pose.rightKnee}
        end={pose.pelvis}
        radiusX={0.082}
        radiusZ={0.086}
        color={pantsColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      {/* Right knee pad volume */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[pose.rightKnee.x, pose.rightKnee.y, pose.rightKnee.z]}
        scale={[0.072, 0.068, 0.076]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={kneePadColor} roughness={0.75} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Articulated Snow Pants — Left (Goofy Rear) Leg */}
      <CladLimb
        start={pose.leftAnkle}
        end={pose.leftKnee}
        radiusX={0.068}
        radiusZ={0.072}
        color={pantsColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      <CladLimb
        start={pose.leftKnee}
        end={pose.pelvis}
        radiusX={0.082}
        radiusZ={0.086}
        color={pantsColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      {/* Left knee pad volume */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[pose.leftKnee.x, pose.leftKnee.y, pose.leftKnee.z]}
        scale={[0.072, 0.068, 0.076]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={kneePadColor} roughness={0.75} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Sculpted Alpine Ski Jacket Torso & Hips */}
      <AlpineJacketTorso
        pelvis={pose.pelvis}
        chest={pose.chest}
        leftShoulder={pose.leftShoulder}
        rightShoulder={pose.rightShoulder}
        isErrorDemo={isErrorDemo}
        xray={xray}
        ghostMode={ghostMode}
      />

      {/* Shoulder caps (burnt-orange athletic accents) */}
      <mesh
        geometry={UNIT_SPHERE}
        position={[pose.rightShoulder.x, pose.rightShoulder.y, pose.rightShoulder.z]}
        scale={[0.07, 0.065, 0.068]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={shoulderCapColor} roughness={0.48} xray={xray} ghostMode={ghostMode} />
      </mesh>
      <mesh
        geometry={UNIT_SPHERE}
        position={[pose.leftShoulder.x, pose.leftShoulder.y, pose.leftShoulder.z]}
        scale={[0.07, 0.065, 0.068]}
        castShadow={!ghostMode && !xray}
      >
        <SuitMaterial color={shoulderCapColor} roughness={0.48} xray={xray} ghostMode={ghostMode} />
      </mesh>

      {/* Balancing Arms — Right (Lead) & Left (Rear) Sleeves + Insulated Gloves */}
      <CladLimb
        start={pose.rightShoulder}
        end={pose.rightElbow}
        radiusX={0.052}
        color={sleeveColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      <CladLimb
        start={pose.rightElbow}
        end={pose.rightHand}
        radiusX={0.044}
        color={forearmColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      <AlpineGlove
        elbow={pose.rightElbow}
        hand={pose.rightHand}
        xray={xray}
        ghostMode={ghostMode}
      />

      <CladLimb
        start={pose.leftShoulder}
        end={pose.leftElbow}
        radiusX={0.052}
        color={sleeveColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      <CladLimb
        start={pose.leftElbow}
        end={pose.leftHand}
        radiusX={0.044}
        color={forearmColor}
        xray={xray}
        ghostMode={ghostMode}
      />
      <AlpineGlove
        elbow={pose.leftElbow}
        hand={pose.leftHand}
        xray={xray}
        ghostMode={ghostMode}
      />

      {/* Seamless insulated neck gaiter connecting chest storm collar to helmet */}
      <CladLimb
        start={pose.chest}
        end={pose.head}
        radiusX={0.068}
        radiusZ={0.07}
        color="#0f172a"
        roughness={0.78}
        xray={xray}
        ghostMode={ghostMode}
      />

      {/* Matte Ski Helmet & Curved Iridescent Cyan-Gold Goggles */}
      <SkiHelmetAndGoggles
        head={pose.head}
        gazeTarget={pose.gazeTarget}
        isErrorDemo={isErrorDemo}
        xray={xray}
        ghostMode={ghostMode}
      />

      {/* High-Contrast COM Snow Projection Ring (always visible on snow when not ghost, enhanced in X-Ray) */}
      {!ghostMode && (
        <group
          position={[
            pose.comGroundProjection.x,
            pose.comGroundProjection.y + 0.008,
            pose.comGroundProjection.z,
          ]}
        >
          {/* Dark inner contrast collar so gold ring never washes out on bright white snow */}
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.04, 0.052, 24]} />
            <meshBasicMaterial color="#0f172a" side={THREE.DoubleSide} />
          </mesh>
          {/* Rich amber-gold outer COM ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
            <ringGeometry args={[0.052, 0.088, 24]} />
            <meshBasicMaterial color="#d97706" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}

      {/* X-Ray Internal Anatomical Skeleton & COM Plumb Line */}
      {xray && (
        <group name="biomech-xray-skeleton">
          {/* Spine & Clavicles */}
          <XRayBone start={pose.pelvis} end={pose.chest} radius={0.022} color="#38bdf8" />
          <XRayBone start={pose.chest} end={pose.head} radius={0.016} color="#38bdf8" />
          <XRayBone start={pose.leftShoulder} end={pose.rightShoulder} radius={0.016} color="#38bdf8" />

          {/* Right (Lead) Leg Bones */}
          <XRayBone start={pose.pelvis} end={pose.rightKnee} radius={0.018} color="#0ea5e9" />
          <XRayBone start={pose.rightKnee} end={pose.rightAnkle} radius={0.015} color="#0ea5e9" />

          {/* Left (Rear) Leg Bones */}
          <XRayBone start={pose.pelvis} end={pose.leftKnee} radius={0.018} color="#818cf8" />
          <XRayBone start={pose.leftKnee} end={pose.leftAnkle} radius={0.015} color="#818cf8" />

          {/* Arm Bones */}
          <XRayBone start={pose.rightShoulder} end={pose.rightElbow} radius={0.012} color="#38bdf8" />
          <XRayBone start={pose.rightElbow} end={pose.rightHand} radius={0.01} color="#38bdf8" />
          <XRayBone start={pose.leftShoulder} end={pose.leftElbow} radius={0.012} color="#818cf8" />
          <XRayBone start={pose.leftElbow} end={pose.leftHand} radius={0.01} color="#818cf8" />

          {/* Glowing Joint Nodes */}
          <XRayJoint pos={pose.pelvis} radius={0.044} color="#f59e0b" />
          <XRayJoint pos={pose.chest} radius={0.036} color="#38bdf8" />
          <XRayJoint pos={pose.rightKnee} radius={0.034} color="#0ea5e9" />
          <XRayJoint pos={pose.leftKnee} radius={0.034} color="#818cf8" />
          <XRayJoint pos={pose.rightShoulder} radius={0.03} color="#0ea5e9" />
          <XRayJoint pos={pose.leftShoulder} radius={0.03} color="#818cf8" />

          {/* Center of Mass amber-gold sphere + high-contrast vertical plumb line */}
          <XRayJoint pos={pose.com} radius={0.056} color="#f59e0b" />
          <XRayBone
            start={pose.com}
            end={pose.comGroundProjection}
            radius={0.011}
            color="#d97706"
          />
        </group>
      )}
    </group>
  );
}
