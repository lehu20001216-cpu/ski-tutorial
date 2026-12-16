import type { ActiveEdge } from '@/domain/types';

interface SnowboardMeshProps {
  activeEdge: ActiveEdge;
  frontFootPressurePct: number;
  rearFootPressurePct: number;
}

/**
 * Procedural Goofy snowboard geometry in Board-Local Frame:
 * +X = Nose (Right / Front foot), -X = Tail (Left / Rear foot)
 * +Z = Heel edge, -Z = Toe edge
 */
export function SnowboardMesh({
  activeEdge,
  frontFootPressurePct,
  rearFootPressurePct,
}: SnowboardMeshProps) {
  const frontIntensity = Math.min(1, frontFootPressurePct / 70);
  const rearIntensity = Math.min(1, rearFootPressurePct / 70);

  return (
    <group name="goofy-snowboard">
      {/* Main board deck: 1.54m long (X), 0.025m thick (Y), 0.25m wide (Z) */}
      <mesh position={[0, 0.015, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.54, 0.025, 0.25]} />
        <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.2} />
      </mesh>

      {/* Nose indicator strip (+X, Goofy Right Foot) */}
      <mesh position={[0.72, 0.03, 0]}>
        <boxGeometry args={[0.14, 0.008, 0.22]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.35} />
      </mesh>

      {/* Heel edge highlight (+Z) */}
      <mesh position={[0, 0.015, 0.13]}>
        <boxGeometry args={[1.52, 0.018, 0.014]} />
        <meshStandardMaterial
          color={activeEdge === 'heel' ? '#f97316' : '#64748b'}
          emissive={activeEdge === 'heel' ? '#ea580c' : '#000000'}
          emissiveIntensity={activeEdge === 'heel' ? 0.8 : 0}
        />
      </mesh>

      {/* Toe edge highlight (-Z) */}
      <mesh position={[0, 0.015, -0.13]}>
        <boxGeometry args={[1.52, 0.018, 0.014]} />
        <meshStandardMaterial
          color={activeEdge === 'toe' ? '#22c55e' : '#64748b'}
          emissive={activeEdge === 'toe' ? '#16a34a' : '#000000'}
          emissiveIntensity={activeEdge === 'toe' ? 0.8 : 0}
        />
      </mesh>

      {/* Right binding (+X = Goofy Front Foot, +15 deg duck stance) */}
      <group position={[0.26, 0.045, 0]} rotation={[0, (15 * Math.PI) / 180, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.13, 0.04, 0.24]} />
          <meshStandardMaterial color="#0ea5e9" />
        </mesh>
        {/* Pressure pad glow */}
        <mesh position={[0, -0.015, 0]}>
          <cylinderGeometry args={[0.09, 0.09, 0.006, 20]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#38bdf8"
            emissiveIntensity={frontIntensity * 0.9}
          />
        </mesh>
      </group>

      {/* Left binding (-X = Goofy Rear Foot, -9 deg duck stance) */}
      <group position={[-0.26, 0.045, 0]} rotation={[0, (-9 * Math.PI) / 180, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.13, 0.04, 0.24]} />
          <meshStandardMaterial color="#6366f1" />
        </mesh>
        <mesh position={[0, -0.015, 0]}>
          <cylinderGeometry args={[0.09, 0.09, 0.006, 20]} />
          <meshStandardMaterial
            color="#818cf8"
            emissive="#818cf8"
            emissiveIntensity={rearIntensity * 0.9}
          />
        </mesh>
      </group>
    </group>
  );
}
