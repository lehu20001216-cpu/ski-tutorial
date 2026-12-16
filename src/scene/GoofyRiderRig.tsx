import { useMemo } from 'react';
import * as THREE from 'three';
import type { SkeletonPose, Vec3 } from '@/domain/types';

interface GoofyRiderRigProps {
  pose: SkeletonPose;
  showSkeletonOverlay: boolean;
  isErrorDemo?: boolean;
}

function LimbSegment({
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
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(start.x, start.y, start.z);
    const b = new THREE.Vector3(end.x, end.y, end.z);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const len = Math.max(dir.length(), 0.001);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize(),
    );
    return { position: mid, quaternion: quat, length: len };
  }, [start, end]);

  return (
    <mesh position={position} quaternion={quaternion} castShadow>
      <cylinderGeometry args={[radius, radius, length, 14]} />
      <meshStandardMaterial color={color} roughness={0.5} />
    </mesh>
  );
}

function JointSphere({ pos, radius, color }: { pos: Vec3; radius: number; color: string }) {
  return (
    <mesh position={[pos.x, pos.y, pos.z]} castShadow>
      <sphereGeometry args={[radius, 16, 16]} />
      <meshStandardMaterial color={color} roughness={0.4} />
    </mesh>
  );
}

/**
 * Procedural Goofy snowboarder rig driven purely by SkeletonPose coordinates.
 */
export function GoofyRiderRig({
  pose,
  showSkeletonOverlay,
  isErrorDemo = false,
}: GoofyRiderRigProps) {
  const bodyColor = isErrorDemo ? '#f43f5e' : '#e2e8f0';
  const jointColor = isErrorDemo ? '#fda4af' : '#38bdf8';
  const leadLegColor = isErrorDemo ? '#fb7185' : '#0ea5e9';

  return (
    <group name="goofy-rider-rig">
      {/* Right leg (Goofy Front / Lead leg, +X) */}
      <LimbSegment
        start={pose.rightAnkle}
        end={pose.rightKnee}
        radius={0.048}
        color={leadLegColor}
      />
      <LimbSegment start={pose.rightKnee} end={pose.pelvis} radius={0.056} color={leadLegColor} />

      {/* Left leg (Goofy Rear leg, -X) */}
      <LimbSegment start={pose.leftAnkle} end={pose.leftKnee} radius={0.048} color={bodyColor} />
      <LimbSegment start={pose.leftKnee} end={pose.pelvis} radius={0.056} color={bodyColor} />

      {/* Torso & Shoulder Bar */}
      <LimbSegment start={pose.pelvis} end={pose.chest} radius={0.085} color={bodyColor} />
      <LimbSegment
        start={pose.leftShoulder}
        end={pose.rightShoulder}
        radius={0.042}
        color={bodyColor}
      />

      {/* Head */}
      <JointSphere pos={pose.head} radius={0.11} color={isErrorDemo ? '#fecdd3' : '#f8fafc'} />

      {/* Joints & Center of Mass (COM) overlay */}
      {showSkeletonOverlay && (
        <group name="biomech-overlay">
          <JointSphere pos={pose.rightKnee} radius={0.06} color={jointColor} />
          <JointSphere pos={pose.leftKnee} radius={0.06} color={jointColor} />
          <JointSphere pos={pose.pelvis} radius={0.075} color="#f59e0b" />
          <JointSphere pos={pose.rightShoulder} radius={0.055} color="#38bdf8" />
          <JointSphere pos={pose.leftShoulder} radius={0.055} color="#818cf8" />

          {/* Center of Mass marker + vertical plumb line to board */}
          <JointSphere pos={pose.com} radius={0.065} color="#facc15" />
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
            <ringGeometry args={[0.045, 0.075, 24]} />
            <meshBasicMaterial color="#facc15" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}
