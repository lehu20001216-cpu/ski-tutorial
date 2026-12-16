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
  shape.moveTo(-noseTipX, -tipHalfW);
  shape.quadraticCurveTo(0, -waistHalfW, noseTipX, -tipHalfW);
  shape.bezierCurveTo(halfLen, -tipHalfW, halfLen, tipHalfW, noseTipX, tipHalfW);
  shape.quadraticCurveTo(0, waistHalfW, -noseTipX, tipHalfW);
  shape.bezierCurveTo(-halfLen, tipHalfW, -halfLen, -tipHalfW, -noseTipX, -tipHalfW);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 20,
  });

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
  const isHighlighted = active && !ghostMode;
  return (
    <mesh position={[0, isHighlighted ? 0.016 : 0.014, zSign * (isHighlighted ? 0.132 : 0.129)]}>
      <boxGeometry
        args={[
          isHighlighted ? 1.26 : 1.24,
          isHighlighted ? 0.022 : 0.014,
          isHighlighted ? 0.024 : 0.012,
        ]}
      />
      <meshStandardMaterial
        color={ghostMode ? '#9f1239' : active ? color : '#cbd5e1'}
        emissive={ghostMode ? '#881337' : active ? emissive : '#000000'}
        emissiveIntensity={ghostMode ? 0.08 : active ? 0.85 : 0}
        metalness={ghostMode ? 0.08 : active ? 0.25 : 0.82}
        roughness={active ? 0.25 : 0.2}
        transparent={ghostMode}
        opacity={ghostMode ? 0.58 : 1}
        depthWrite={!ghostMode}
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
    <group position={[xPos, 0.036, 0]} rotation={[twistRollRad, -degToRad(stanceAngleDeg), 0]}>
      {/* Baseplate */}
      <mesh castShadow={!ghostMode}>
        <boxGeometry args={[0.138, 0.024, 0.245]} />
        <meshStandardMaterial
          color={ghostMode ? '#9f1239' : '#0f172a'}
          roughness={0.42}
          metalness={0.28}
          transparent={ghostMode}
          opacity={ghostMode ? 0.6 : 1}
          depthWrite={true}
        />
      </mesh>
      {/* Heelcup & Highback (+Z heel side) */}
      <mesh position={[0, 0.095, 0.112]} rotation={[-0.18, 0, 0]} castShadow={!ghostMode}>
        <boxGeometry args={[0.122, 0.165, 0.018]} />
        <meshStandardMaterial
          color={ghostMode ? '#881337' : '#1e293b'}
          roughness={0.35}
          metalness={0.22}
          transparent={ghostMode}
          opacity={ghostMode ? 0.58 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
      {/* Highback top accent trim */}
      {!ghostMode && (
        <mesh position={[0, 0.165, 0.125]} rotation={[-0.18, 0, 0]}>
          <boxGeometry args={[0.116, 0.02, 0.02]} />
          <meshStandardMaterial color={accentColor} roughness={0.3} />
        </mesh>
      )}
      {/* Ankle strap arch */}
      <mesh position={[0, 0.06, 0.015]}>
        <boxGeometry args={[0.145, 0.026, 0.048]} />
        <meshStandardMaterial
          color={ghostMode ? '#881337' : '#334155'}
          roughness={0.5}
          transparent={ghostMode}
          opacity={ghostMode ? 0.56 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
      {/* Toe cap strap */}
      <mesh position={[0, 0.04, -0.092]}>
        <boxGeometry args={[0.132, 0.02, 0.032]} />
        <meshStandardMaterial
          color={ghostMode ? '#881337' : '#1e293b'}
          roughness={0.5}
          transparent={ghostMode}
          opacity={ghostMode ? 0.56 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>
      {/* Subtle underfoot pressure ring */}
      {!ghostMode && (
        <mesh position={[0, -0.008, 0]}>
          <cylinderGeometry args={[0.088, 0.088, 0.005, 20]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={accentColor}
            emissiveIntensity={0.18 + pressureIntensity * 0.75}
            roughness={0.28}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * Procedural Goofy alpine freeride snowboard geometry in Board-Local Frame:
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
      {/* Contoured main board deck — matte carbon-navy freeride base with clearcoat */}
      <mesh geometry={SHARED_DECK_GEOMETRY} castShadow={!ghostMode} receiveShadow={!ghostMode}>
        <meshPhysicalMaterial
          color={ghostMode ? '#9f1239' : '#111827'}
          emissive={ghostMode ? '#881337' : '#000000'}
          emissiveIntensity={ghostMode ? 0.08 : 0}
          roughness={0.32}
          metalness={ghostMode ? 0.08 : 0.28}
          clearcoat={ghostMode ? 0 : 0.85}
          clearcoatRoughness={0.14}
          transparent={ghostMode}
          opacity={ghostMode ? 0.6 : 1}
          depthWrite={true}
        />
      </mesh>

      {/* Alpine freeride topsheet stripes: subtle cedar wood + alpine teal */}
      {!ghostMode && (
        <>
          <mesh position={[0, 0.029, -0.026]}>
            <boxGeometry args={[1.18, 0.003, 0.022]} />
            <meshStandardMaterial color="#b45309" roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.029, 0.026]}>
            <boxGeometry args={[1.18, 0.003, 0.018]} />
            <meshStandardMaterial color="#0d9488" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0.0292, 0]}>
            <boxGeometry args={[1.22, 0.003, 0.01]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.35} />
          </mesh>
        </>
      )}

      {/* Goofy Nose (+X) Glacier-White graphic band + directional chevron */}
      <group position={[0.56, 0.03, 0]} rotation={[halfTwistRad, 0, 0]}>
        <mesh>
          <boxGeometry args={[0.11, 0.005, 0.2]} />
          <meshStandardMaterial
            color={ghostMode ? '#9f1239' : '#f8fafc'}
            roughness={0.28}
            transparent={ghostMode}
            opacity={ghostMode ? 0.58 : 1}
            depthWrite={!ghostMode}
          />
        </mesh>
        {/* Crisp Glacier-Sky accent bar */}
        {!ghostMode && (
          <mesh position={[-0.068, 0.0005, 0]}>
            <boxGeometry args={[0.022, 0.005, 0.21]} />
            <meshStandardMaterial color="#0284c7" roughness={0.3} />
          </mesh>
        )}
        {/* Lead Chevron pointing +X (flattened so it sits flush on top of deck) */}
        <mesh position={[0.1, 0.003, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[0.08, 1, 1]}>
          <coneGeometry args={[0.048, 0.085, 3]} />
          <meshStandardMaterial
            color={ghostMode ? '#be123c' : '#f8fafc'}
            roughness={0.25}
            transparent={ghostMode}
            opacity={ghostMode ? 0.58 : 1}
            depthWrite={!ghostMode}
          />
        </mesh>
      </group>

      {/* Tail (-X) subtle slate/orange balance bar showing opposite twist */}
      <mesh position={[-0.57, 0.03, 0]} rotation={[-halfTwistRad, 0, 0]}>
        <boxGeometry args={[0.08, 0.005, 0.165]} />
        <meshStandardMaterial
          color={ghostMode ? '#881337' : '#475569'}
          roughness={0.38}
          transparent={ghostMode}
          opacity={ghostMode ? 0.56 : 1}
          depthWrite={!ghostMode}
        />
      </mesh>

      {/* Metallic steel edges with vivid Emerald (-Z Toe) / Orange (+Z Heel) active indicators */}
      <EdgeStrip
        zSign={1}
        active={activeEdge === 'heel'}
        color="#ea580c"
        emissive="#c2410c"
        ghostMode={ghostMode}
      />
      <EdgeStrip
        zSign={-1}
        active={activeEdge === 'toe'}
        color="#059669"
        emissive="#047857"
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
        accentColor="#ea580c"
        pressureIntensity={rearIntensity}
        ghostMode={ghostMode}
      />
    </group>
  );
}
