import { useMemo } from 'react';
import * as THREE from 'three';
import type { ActiveEdge } from '@/domain/types';
import { degToRad } from './math';

interface SnowboardMeshProps {
  activeEdge: ActiveEdge;
  frontFootPressurePct: number;
  rearFootPressurePct: number;
  torsionalTwistDeg?: number;
  ghostMode?: boolean;
}

/**
 * Builds a contoured snowboard deck silhouette (rounded nose/tail + subtle waist sidecut)
 * in the XZ plane, extruded along +Y.
 * +X = Nose (Goofy Right Foot), -X = Tail (Goofy Left Foot)
 * +Z = Heel Edge, -Z = Toe Edge
 */
function createContouredDeckGeometry(): THREE.ExtrudeGeometry {
  const halfLen = 0.77; // 1.54m total length
  const noseTipX = 0.62;
  const tipHalfW = 0.135; // 27cm at contact/widest point
  const waistHalfW = 0.118; // 23.6cm subtle sidecut waist

  const shape = new THREE.Shape();
  // Start at tail-toe corner (-noseTipX, -tipHalfW)
  shape.moveTo(-noseTipX, -tipHalfW);
  // Toe edge sidecut curve toward nose
  shape.quadraticCurveTo(0, -waistHalfW, noseTipX, -tipHalfW);
  // Rounded nose (+X)
  shape.bezierCurveTo(
    halfLen,
    -tipHalfW,
    halfLen,
    tipHalfW,
    noseTipX,
    tipHalfW,
  );
  // Heel edge sidecut curve back toward tail
  shape.quadraticCurveTo(0, waistHalfW, -noseTipX, tipHalfW);
  // Rounded tail (-X)
  shape.bezierCurveTo(
    -halfLen,
    tipHalfW,
    -halfLen,
    -tipHalfW,
    -noseTipX,
    -tipHalfW,
  );

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 20,
  });

  // ExtrudeGeometry extrudes in +Z from XY plane; rotate so XY -> XZ and depth -> +Y
  geom.rotateX(Math.PI / 2);
  geom.translate(0, 0.024, 0);
  geom.computeVertexNormals();
  return geom;
}

const SHARED_DECK_GEOMETRY = createContouredDeckGeometry();

function EdgeStrip({
  zSign,
  active,
  color,
  emissive,
  ghostMode,
}: {
  zSign: 1 | -1;
  active: boolean;
  color: string;
  emissive: string;
  ghostMode: boolean;
}) {
  return (
    <mesh position={[0, 0.015, zSign * 0.128]}>
      <boxGeometry args={[1.22, 0.014, 0.012]} />
      <meshStandardMaterial
        color={ghostMode ? '#f43f5e' : active ? color : '#475569'}
        emissive={ghostMode ? '#e11d48' : active ? emissive : '#000000'}
        emissiveIntensity={ghostMode ? 0.25 : active ? 0.95 : 0}
        transparent={ghostMode}
        opacity={ghostMode ? 0.45 : 1}
        roughness={0.3}
      />
    </mesh>
  );
}

function BindingAssembly({
  xPos,
  stanceAngleDeg,
  twistRollRad,
  accentColor,
  pressureIntensity,
  ghostMode,
}: {
  xPos: number;
  stanceAngleDeg: number;
  twistRollRad: number;
  accentColor: string;
  pressureIntensity: number;
  ghostMode: boolean;
}) {
  return (
    <group position={[xPos, 0.036, 0]} rotation={[twistRollRad, degToRad(stanceAngleDeg), 0]}>
      {/* Baseplate */}
      <mesh castShadow={!ghostMode}>
        <boxGeometry args={[0.135, 0.026, 0.24]} />
        <meshStandardMaterial
          color={ghostMode ? '#f43f5e' : '#0f172a'}
          roughness={0.4}
          metalness={0.3}
          transparent={ghostMode}
          opacity={ghostMode ? 0.42 : 1}
        />
      </mesh>
      {/* Heelcup & Highback (+Z heel side) */}
      <mesh position={[0, 0.09, 0.108]} rotation={[-0.18, 0, 0]} castShadow={!ghostMode}>
        <boxGeometry args={[0.12, 0.16, 0.018]} />
        <meshStandardMaterial
          color={ghostMode ? '#fb7185' : accentColor}
          roughness={0.35}
          metalness={0.2}
          transparent={ghostMode}
          opacity={ghostMode ? 0.42 : 1}
        />
      </mesh>
      {/* Ankle strap arch */}
      <mesh position={[0, 0.055, 0.01]}>
        <boxGeometry args={[0.14, 0.024, 0.045]} />
        <meshStandardMaterial
          color={ghostMode ? '#f43f5e' : '#334155'}
          transparent={ghostMode}
          opacity={ghostMode ? 0.4 : 1}
        />
      </mesh>
      {/* Pressure pad glow */}
      {!ghostMode && (
        <mesh position={[0, -0.01, 0]}>
          <cylinderGeometry args={[0.088, 0.088, 0.006, 20]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={accentColor}
            emissiveIntensity={0.25 + pressureIntensity * 1.1}
            roughness={0.25}
          />
        </mesh>
      )}
    </group>
  );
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
  torsionalTwistDeg = 0,
  ghostMode = false,
}: SnowboardMeshProps) {
  const frontIntensity = Math.min(1, frontFootPressurePct / 70);
  const rearIntensity = Math.min(1, rearFootPressurePct / 70);
  const halfTwistRad = useMemo(() => degToRad(torsionalTwistDeg * 0.45), [torsionalTwistDeg]);

  return (
    <group name={ghostMode ? 'goofy-snowboard-ghost' : 'goofy-snowboard'}>
      {/* Contoured main board deck */}
      <mesh geometry={SHARED_DECK_GEOMETRY} castShadow={!ghostMode} receiveShadow={!ghostMode}>
        <meshStandardMaterial
          color={ghostMode ? '#9f1239' : '#131d31'}
          roughness={0.32}
          metalness={0.28}
          transparent={ghostMode}
          opacity={ghostMode ? 0.4 : 1}
        />
      </mesh>

      {/* Centerline telemetry spine graphic */}
      {!ghostMode && (
        <mesh position={[0, 0.029, 0]}>
          <boxGeometry args={[1.18, 0.003, 0.014]} />
          <meshStandardMaterial color="#334155" emissive="#1e293b" emissiveIntensity={0.4} />
        </mesh>
      )}

      {/* Goofy Nose (+X) graphic strip + directional lead chevron */}
      <group position={[0.58, 0.03, 0]} rotation={[halfTwistRad, 0, 0]}>
        <mesh>
          <boxGeometry args={[0.1, 0.005, 0.19]} />
          <meshStandardMaterial
            color={ghostMode ? '#f43f5e' : '#38bdf8'}
            emissive={ghostMode ? '#e11d48' : '#0284c7'}
            emissiveIntensity={ghostMode ? 0.3 : 0.65}
            transparent={ghostMode}
            opacity={ghostMode ? 0.45 : 1}
          />
        </mesh>
        {/* Lead Chevron pointing +X */}
        <mesh position={[0.09, 0.002, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.045, 0.08, 3]} />
          <meshStandardMaterial
            color={ghostMode ? '#fda4af' : '#7dd3fc'}
            emissive={ghostMode ? '#e11d48' : '#38bdf8'}
            emissiveIntensity={0.65}
            transparent={ghostMode}
            opacity={ghostMode ? 0.45 : 1}
          />
        </mesh>
      </group>

      {/* Tail (-X) subtle balance bar showing opposite twist */}
      <mesh position={[-0.58, 0.03, 0]} rotation={[-halfTwistRad, 0, 0]}>
        <boxGeometry args={[0.08, 0.005, 0.16]} />
        <meshStandardMaterial
          color={ghostMode ? '#f43f5e' : '#818cf8'}
          emissive={ghostMode ? '#e11d48' : '#4f46e5'}
          emissiveIntensity={ghostMode ? 0.2 : 0.45}
          transparent={ghostMode}
          opacity={ghostMode ? 0.4 : 1}
        />
      </mesh>

      {/* Heel edge (+Z, Signal Orange) & Toe edge (-Z, Emerald) */}
      <EdgeStrip
        zSign={1}
        active={activeEdge === 'heel'}
        color="#f97316"
        emissive="#ea580c"
        ghostMode={ghostMode}
      />
      <EdgeStrip
        zSign={-1}
        active={activeEdge === 'toe'}
        color="#10b981"
        emissive="#059669"
        ghostMode={ghostMode}
      />

      {/* Right binding (+X = Goofy Lead Foot, +15 deg duck stance) */}
      <BindingAssembly
        xPos={0.26}
        stanceAngleDeg={15}
        twistRollRad={halfTwistRad}
        accentColor="#38bdf8"
        pressureIntensity={frontIntensity}
        ghostMode={ghostMode}
      />

      {/* Left binding (-X = Goofy Rear Foot, -9 deg duck stance) */}
      <BindingAssembly
        xPos={-0.26}
        stanceAngleDeg={-9}
        twistRollRad={-halfTwistRad}
        accentColor="#818cf8"
        pressureIntensity={rearIntensity}
        ghostMode={ghostMode}
      />
    </group>
  );
}
