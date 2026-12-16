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
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 14);
const UNIT_SPHERE = new THREE.SphereGeometry(1, 16, 16);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

function LimbSegment({
  start,
  end,
  radius,
  color,
  ghostMode = false,
}: {
  start: Vec3;
  end: Vec3;
  radius: number;
  color: string;
  ghostMode?: boolean;
}) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(start.x, start.y, start.z);
    const b = new THREE.Vector3(end.x, end.y, end.z);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const len = Math.max(dir.length(), 0.001);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      UP_AXIS,
      dir.clone().normalize(),
    );
    return { position: mid, quaternion: quat, length: len };
  }, [start.x, start.y, start.z, end.x, end.y, end.z]);

  return (
    <mesh
      geometry={UNIT_CYLINDER}
      position={position}
      quaternion={quaternion}
      scale={[radius, length, radius]}
      castShadow={!ghostMode}
    >
      <meshStandardMaterial
        color={color}
        roughness={0.45}
        transparent={ghostMode}
        opacity={ghostMode ? 0.42 : 1}
        depthWrite={!ghostMode}
      />
    </mesh>
  );
}

function JointSphere({
  pos,
  radius,
  color,
  ghostMode = false,
}: {
  pos: Vec3;
  radius: number;
  color: string;
  ghostMode?: boolean;
}) {
  return (
    <mesh
      geometry={UNIT_SPHERE}
      position={[pos.x, pos.y, pos.z]}
      scale={[radius, radius, radius]}
      castShadow={!ghostMode}
    >
      <meshStandardMaterial
        color={color}
        roughness={0.38}
        transparent={ghostMode}
        opacity={ghostMode ? 0.42 : 1}
        depthWrite={!ghostMode}
      />
    </mesh>
  );
}

function SnowboardBoot({
  ankle,
  stanceAngleDeg,
  color,
  ghostMode,
}: {
  ankle: Vec3;
  stanceAngleDeg: number;
  color: string;
  ghostMode: boolean;
}) {
  return (
    <group position={[ankle.x, ankle.y, ankle.z]} rotation={[0, degToRad(stanceAngleDeg), 0]}>
      <mesh position={[0, 0.02, -0.015]} castShadow={!ghostMode}>
        <boxGeometry args={[0.105, 0.11, 0.23]} />
        <meshStandardMaterial
          color={color}
          roughness={0.5}
          transparent={ghostMode}
          opacity={ghostMode ? 0.42 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
    </group>
  );
}

function HelmetHead({
  head,
  gazeTarget,
  helmetColor,
  visorColor,
  ghostMode,
}: {
  head: Vec3;
  gazeTarget: Vec3;
  helmetColor: string;
  visorColor: string;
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
    // Orient local +Z of helmet toward gaze direction
    const m = new THREE.Matrix4().lookAt(
      new THREE.Vector3(0, 0, 0),
      dir.clone().negate(),
      UP_AXIS,
    );
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }, [head.x, head.y, head.z, gazeTarget.x, gazeTarget.y, gazeTarget.z]);

  return (
    <group position={[head.x, head.y, head.z]} quaternion={headQuat}>
      {/* Helmet shell */}
      <mesh geometry={UNIT_SPHERE} scale={[0.108, 0.114, 0.115]} castShadow={!ghostMode}>
        <meshStandardMaterial
          color={helmetColor}
          roughness={0.32}
          metalness={0.18}
          transparent={ghostMode}
          opacity={ghostMode ? 0.44 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
      {/* Goggle / Visor bar facing +Z (aligned with gazeTarget) */}
      <mesh position={[0, 0.015, 0.095]}>
        <boxGeometry args={[0.145, 0.052, 0.04]} />
        <meshStandardMaterial
          color={visorColor}
          emissive={visorColor}
          emissiveIntensity={ghostMode ? 0.2 : 0.45}
          roughness={0.15}
          metalness={0.6}
          transparent={ghostMode}
          opacity={ghostMode ? 0.48 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
    </group>
  );
}

/**
 * Procedural Goofy snowboarder rig driven purely by SkeletonPose coordinates.
 * Reuses shared unit geometries for zero geometry allocation per slider tick.
 */
export function GoofyRiderRig({
  pose,
  showSkeletonOverlay,
  isErrorDemo = false,
  ghostMode = false,
}: GoofyRiderRigProps) {
  const isCrimson = isErrorDemo || ghostMode;
  const bodyColor = isCrimson ? '#f43f5e' : '#e2e8f0';
  const jacketColor = isCrimson ? '#e11d48' : '#cbd5e1';
  const leadLegColor = isCrimson ? '#fb7185' : '#38bdf8';
  const rearLegColor = isCrimson ? '#f43f5e' : '#818cf8';
  const jointColor = isCrimson ? '#fda4af' : '#38bdf8';
  const helmetColor = isCrimson ? '#fda4af' : '#f8fafc';
  const visorColor = isCrimson ? '#fb7185' : '#38bdf8';

  return (
    <group name={ghostMode ? 'goofy-rider-ghost' : 'goofy-rider-rig'}>
      {/* Snowboard Boots angled with Goofy bindings (+15 deg right / -9 deg left) */}
      <SnowboardBoot
        ankle={pose.rightAnkle}
        stanceAngleDeg={15}
        color={isCrimson ? '#be123c' : '#0284c7'}
        ghostMode={ghostMode}
      />
      <SnowboardBoot
        ankle={pose.leftAnkle}
        stanceAngleDeg={-9}
        color={isCrimson ? '#9f1239' : '#4f46e5'}
        ghostMode={ghostMode}
      />

      {/* Right leg (Goofy Lead leg, +X, Glacier Sky) */}
      <LimbSegment
        start={pose.rightAnkle}
        end={pose.rightKnee}
        radius={0.048}
        color={leadLegColor}
        ghostMode={ghostMode}
      />
      <LimbSegment
        start={pose.rightKnee}
        end={pose.pelvis}
        radius={0.056}
        color={leadLegColor}
        ghostMode={ghostMode}
      />

      {/* Left leg (Goofy Rear leg, -X, Alpine Indigo) */}
      <LimbSegment
        start={pose.leftAnkle}
        end={pose.leftKnee}
        radius={0.048}
        color={rearLegColor}
        ghostMode={ghostMode}
      />
      <LimbSegment
        start={pose.leftKnee}
        end={pose.pelvis}
        radius={0.056}
        color={rearLegColor}
        ghostMode={ghostMode}
      />

      {/* Torso & Shoulder Bar */}
      <LimbSegment
        start={pose.pelvis}
        end={pose.chest}
        radius={0.088}
        color={jacketColor}
        ghostMode={ghostMode}
      />
      <LimbSegment
        start={pose.leftShoulder}
        end={pose.rightShoulder}
        radius={0.044}
        color={jacketColor}
        ghostMode={ghostMode}
      />

      {/* Balancing Arms: Right (Lead) & Left (Rear) */}
      <LimbSegment
        start={pose.rightShoulder}
        end={pose.rightElbow}
        radius={0.036}
        color={leadLegColor}
        ghostMode={ghostMode}
      />
      <LimbSegment
        start={pose.rightElbow}
        end={pose.rightHand}
        radius={0.03}
        color={bodyColor}
        ghostMode={ghostMode}
      />
      <JointSphere pos={pose.rightHand} radius={0.036} color={leadLegColor} ghostMode={ghostMode} />

      <LimbSegment
        start={pose.leftShoulder}
        end={pose.leftElbow}
        radius={0.036}
        color={rearLegColor}
        ghostMode={ghostMode}
      />
      <LimbSegment
        start={pose.leftElbow}
        end={pose.leftHand}
        radius={0.03}
        color={bodyColor}
        ghostMode={ghostMode}
      />
      <JointSphere pos={pose.leftHand} radius={0.036} color={rearLegColor} ghostMode={ghostMode} />

      {/* Helmeted Head with Goggle/Visor oriented to gazeTarget */}
      <HelmetHead
        head={pose.head}
        gazeTarget={pose.gazeTarget}
        helmetColor={helmetColor}
        visorColor={visorColor}
        ghostMode={ghostMode}
      />

      {/* Joints & Center of Mass (COM) Telemetry Overlay */}
      {showSkeletonOverlay && !ghostMode && (
        <group name="biomech-overlay">
          <JointSphere pos={pose.rightKnee} radius={0.058} color={jointColor} />
          <JointSphere pos={pose.leftKnee} radius={0.058} color="#818cf8" />
          <JointSphere pos={pose.pelvis} radius={0.072} color="#f59e0b" />
          <JointSphere pos={pose.rightShoulder} radius={0.05} color="#38bdf8" />
          <JointSphere pos={pose.leftShoulder} radius={0.05} color="#818cf8" />

          {/* Center of Mass gold sphere + vertical plumb line + snow target ring */}
          <JointSphere pos={pose.com} radius={0.064} color="#facc15" />
          <LimbSegment
            start={pose.com}
            end={pose.comGroundProjection}
            radius={0.01}
            color="#facc15"
          />
          <mesh
            position={[
              pose.comGroundProjection.x,
              pose.comGroundProjection.y,
              pose.comGroundProjection.z,
            ]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[0.048, 0.08, 24]} />
            <meshBasicMaterial color="#facc15" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}
