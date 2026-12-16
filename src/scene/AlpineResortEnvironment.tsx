import { useEffect, useMemo } from 'react';
import { Sky } from '@react-three/drei';
import * as THREE from 'three';

interface CorduroyTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates lightweight procedural groomed corduroy snow textures on offscreen canvases
 * with zero external network requests.
 * Parallel grooming ribs run along the fall line (+X on the rotated piste plane).
 */
function createCorduroyTextures(): CorduroyTextures | null {
  if (typeof document === 'undefined') return null;

  const size = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (!cCtx || !bCtx || !rCtx) return null;

  // Base bright alpine snow
  cCtx.fillStyle = '#f4f8fc';
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#b8b8b8';
  rCtx.fillRect(0, 0, size, size);

  // Groomed corduroy ribs running horizontally (mapped to +X fall line)
  const ribCount = 32;
  const ribPitch = size / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const y = i * ribPitch;

    // Subtle cool-blue valley shadow and bright sunlit crest
    const cGrad = cCtx.createLinearGradient(0, y, 0, y + ribPitch);
    cGrad.addColorStop(0.0, '#e6eff8');
    cGrad.addColorStop(0.35, '#f6faff');
    cGrad.addColorStop(0.55, '#ffffff');
    cGrad.addColorStop(0.85, '#ebf3fb');
    cGrad.addColorStop(1.0, '#e6eff8');
    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, y, size, ribPitch);

    // Bump height gradient
    const bGrad = bCtx.createLinearGradient(0, y, 0, y + ribPitch);
    bGrad.addColorStop(0.0, '#484848');
    bGrad.addColorStop(0.45, '#e8e8e8');
    bGrad.addColorStop(0.55, '#ffffff');
    bGrad.addColorStop(1.0, '#484848');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, size, ribPitch);

    // Roughness modulation (slightly smoother sheen on crests)
    const rGrad = rCtx.createLinearGradient(0, y, 0, y + ribPitch);
    rGrad.addColorStop(0.0, '#cfcfcf');
    rGrad.addColorStop(0.5, '#a2a2a2');
    rGrad.addColorStop(1.0, '#cfcfcf');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(0, y, size, ribPitch);
  }

  // Deterministic micro snow-grain sparkle & wind texture
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.45;
    cCtx.fillStyle = bright ? 'rgba(255,255,255,0.65)' : 'rgba(186,214,242,0.22)';
    cCtx.fillRect(x, y, 1.5, 1.5);

    bCtx.fillStyle = bright ? 'rgba(245,245,245,0.35)' : 'rgba(90,90,90,0.28)';
    bCtx.fillRect(x, y, 1.5, 1.5);
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 18);
    tex.anisotropy = 4;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configure(colorCanvas, true),
    bumpMap: configure(bumpCanvas, false),
    roughnessMap: configure(roughCanvas, false),
  };
}

// Shared lightweight geometries for resort affordances
const POLE_GEOM = new THREE.CylinderGeometry(0.032, 0.038, 1.65, 10);
const POLE_BAND_GEOM = new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10);
const POLE_CAP_GEOM = new THREE.SphereGeometry(0.042, 10, 10);

const TRUNK_GEOM = new THREE.CylinderGeometry(0.12, 0.2, 1.1, 8);
const TIER1_GEOM = new THREE.ConeGeometry(1.15, 1.75, 8);
const TIER2_GEOM = new THREE.ConeGeometry(0.92, 1.55, 8);
const TIER3_GEOM = new THREE.ConeGeometry(0.65, 1.25, 8);
const CAP1_GEOM = new THREE.ConeGeometry(0.92, 0.65, 8);
const CAP2_GEOM = new THREE.ConeGeometry(0.72, 0.58, 8);
const CAP3_GEOM = new THREE.ConeGeometry(0.5, 0.55, 8);

interface TreeSpec {
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

const ALPINE_TREES: TreeSpec[] = [
  // Left side of piste (-Z, outside z = -4.2 boundary poles, clear of camera presets)
  { x: -17.5, z: -9.6, scale: 1.05, rotY: 0.4 },
  { x: -12.0, z: -10.8, scale: 0.92, rotY: 1.2 },
  { x: -6.8, z: -9.8, scale: 0.96, rotY: 2.1 },
  { x: -1.5, z: -12.2, scale: 1.08, rotY: 0.8 },
  { x: 4.5, z: -11.8, scale: 0.94, rotY: 1.9 },
  { x: 9.4, z: -9.6, scale: 1.04, rotY: 0.3 },
  { x: 14.8, z: -10.4, scale: 0.98, rotY: 2.6 },
  { x: 20.5, z: -9.8, scale: 1.12, rotY: 1.1 },
  { x: -10.2, z: -15.6, scale: 1.24, rotY: 1.7 },
  { x: 1.5, z: -16.4, scale: 1.28, rotY: 2.4 },
  { x: 12.2, z: -15.2, scale: 1.2, rotY: 0.2 },

  // Right side of piste (+Z, outside z = +4.2 boundary poles)
  { x: -17.0, z: 9.4, scale: 1.02, rotY: 1.1 },
  { x: -10.8, z: 10.6, scale: 1.1, rotY: 0.5 },
  { x: -5.4, z: 9.2, scale: 0.92, rotY: 2.3 },
  { x: 0.4, z: 10.8, scale: 1.04, rotY: 1.6 },
  { x: 6.2, z: 9.8, scale: 0.96, rotY: 0.9 },
  { x: 11.8, z: 9.4, scale: 1.08, rotY: 2.7 },
  { x: 17.6, z: 10.5, scale: 1.0, rotY: 1.4 },
  { x: 23.0, z: 10.2, scale: 1.14, rotY: 0.6 },
  { x: -8.6, z: 14.8, scale: 1.26, rotY: 0.8 },
  { x: 3.6, z: 15.6, scale: 1.22, rotY: 2.2 },
  { x: 14.4, z: 15.2, scale: 1.3, rotY: 1.3 },
];

const POLE_X_POSITIONS = [-16, -11.5, -7, -2.5, 2, 6.5, 11, 15.5, 20, 24.5];

interface MountainSpec {
  angleDeg: number;
  distance: number;
  radius: number;
  height: number;
  tone: string;
}

const DISTANT_MOUNTAINS: MountainSpec[] = [
  { angleDeg: 0, distance: 56, radius: 19, height: 22, tone: '#64748b' },
  { angleDeg: 24, distance: 60, radius: 22, height: 27, tone: '#475569' },
  { angleDeg: 48, distance: 54, radius: 18, height: 20, tone: '#64748b' },
  { angleDeg: 74, distance: 62, radius: 24, height: 29, tone: '#52657d' },
  { angleDeg: 102, distance: 58, radius: 21, height: 24, tone: '#64748b' },
  { angleDeg: 132, distance: 64, radius: 25, height: 31, tone: '#475569' },
  { angleDeg: 162, distance: 56, radius: 20, height: 22, tone: '#64748b' },
  { angleDeg: 192, distance: 60, radius: 23, height: 26, tone: '#52657d' },
  { angleDeg: 220, distance: 55, radius: 19, height: 21, tone: '#64748b' },
  { angleDeg: 248, distance: 62, radius: 24, height: 28, tone: '#475569' },
  { angleDeg: 278, distance: 58, radius: 20, height: 23, tone: '#64748b' },
  { angleDeg: 308, distance: 64, radius: 25, height: 30, tone: '#52657d' },
  { angleDeg: 336, distance: 57, radius: 19, height: 21, tone: '#64748b' },
];

function AlpinePineTree({ x, z, scale, rotY }: TreeSpec) {
  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]} scale={scale}>
      {/* Cedar Trunk */}
      <mesh geometry={TRUNK_GEOM} position={[0, 0.52, 0]} castShadow>
        <meshStandardMaterial color="#5c3a21" roughness={0.92} />
      </mesh>
      {/* Lower Evergreen Tier + Snow Cap */}
      <mesh geometry={TIER1_GEOM} position={[0, 1.55, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#1e4638" roughness={0.86} />
      </mesh>
      <mesh geometry={CAP1_GEOM} position={[0, 2.08, 0]} receiveShadow>
        <meshStandardMaterial color="#f1f5f9" roughness={0.78} />
      </mesh>
      {/* Mid Evergreen Tier + Snow Cap */}
      <mesh geometry={TIER2_GEOM} position={[0, 2.48, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#1b4033" roughness={0.85} />
      </mesh>
      <mesh geometry={CAP2_GEOM} position={[0, 2.98, 0]} receiveShadow>
        <meshStandardMaterial color="#f8fafc" roughness={0.76} />
      </mesh>
      {/* Top Evergreen Tier + Snow Cap */}
      <mesh geometry={TIER3_GEOM} position={[0, 3.3, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#16372c" roughness={0.84} />
      </mesh>
      <mesh geometry={CAP3_GEOM} position={[0, 3.68, 0]} receiveShadow>
        <meshStandardMaterial color="#ffffff" roughness={0.74} />
      </mesh>
    </group>
  );
}

function PisteBoundaryPole({ x, z, isOrange }: { x: number; z: number; isOrange: boolean }) {
  const poleColor = isOrange ? '#f97316' : '#2563eb';
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={POLE_GEOM} position={[0, 0.82, 0]} castShadow>
        <meshStandardMaterial color={poleColor} roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh geometry={POLE_BAND_GEOM} position={[0, 1.32, 0]}>
        <meshStandardMaterial color="#f8fafc" roughness={0.25} />
      </mesh>
      <mesh geometry={POLE_CAP_GEOM} position={[0, 1.65, 0]}>
        <meshStandardMaterial color={poleColor} roughness={0.3} />
      </mesh>
    </group>
  );
}

/**
 * Sky, daytime alpine lighting, and distant 360° snow-capped mountain silhouettes
 * (mounted in world space, outside the tilted slope group).
 */
export function AlpineSkyAndMountains() {
  return (
    <>
      <color attach="background" args={['#cfe8ff']} />
      <fog attach="fog" args={['#dbeafe', 24, 95]} />

      <Sky
        distance={450000}
        sunPosition={[38, 42, -28]}
        turbidity={1.8}
        rayleigh={0.85}
        mieCoefficient={0.004}
        mieDirectionalG={0.82}
      />

      {/* Cool sky + snow bounce hemisphere light */}
      <hemisphereLight args={['#e0f2fe', '#94a3b8', 0.95]} />

      {/* Crisp daytime alpine sun casting clean soft shadows */}
      <directionalLight
        position={[12, 18, -10]}
        intensity={1.75}
        color="#fffbeb"
        castShadow
        shadow-bias={-0.0005}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-camera-near={1}
        shadow-camera-far={45}
      />

      {/* Subtle warm bounce fill so shadow side reads with rich depth */}
      <directionalLight position={[-10, 6, 10]} intensity={0.42} color="#fef3c7" />

      {/* Distant 360° Low-Poly Snow-Capped Alpine Mountain Range */}
      <group name="distant-alpine-mountains" position={[0, -5.5, 0]}>
        {DISTANT_MOUNTAINS.map((m, idx) => {
          const rad = (m.angleDeg * Math.PI) / 180;
          const x = Math.cos(rad) * m.distance;
          const z = Math.sin(rad) * m.distance;
          return (
            <group key={idx} position={[x, 0, z]} rotation={[0, rad * 0.7, 0]}>
              {/* Glacial blue-slate rock mass */}
              <mesh position={[0, m.height * 0.5, 0]}>
                <coneGeometry args={[m.radius, m.height, 6]} />
                <meshStandardMaterial color={m.tone} roughness={0.92} flatShading />
              </mesh>
              {/* Bright sunlit snow peak */}
              <mesh position={[0, m.height * 0.78, 0]}>
                <coneGeometry args={[m.radius * 0.45, m.height * 0.46, 6]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.78} flatShading />
              </mesh>
            </group>
          );
        })}
      </group>
    </>
  );
}

/**
 * Groomed corduroy snow slope, piste boundary poles, and snow-covered evergreen pines
 * (mounted inside the tilted slope group so slope pitch & fall-line are unmistakable).
 */
export function AlpineSlopeTerrain() {
  const textures = useMemo(() => createCorduroyTextures(), []);

  useEffect(() => {
    return () => {
      if (!textures) return;
      textures.map.dispose();
      textures.bumpMap.dispose();
      textures.roughnessMap.dispose();
    };
  }, [textures]);

  return (
    <group name="alpine-slope-terrain">
      {/* Main groomed corduroy snow piste */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.004, 0]} receiveShadow>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial
          color="#f4f8fc"
          map={textures?.map ?? null}
          bumpMap={textures?.bumpMap ?? null}
          bumpScale={0.025}
          roughnessMap={textures?.roughnessMap ?? null}
          roughness={0.72}
          metalness={0.04}
        />
      </mesh>

      {/* Subtle groomed piste border tracks along z = ±4.2 */}
      {[-4.2, 4.2].map((z) => (
        <mesh key={z} rotation={[-Math.PI / 2, 0, 0]} position={[4, 0.003, z]} receiveShadow>
          <planeGeometry args={[52, 0.22]} />
          <meshStandardMaterial color="#dbeafe" roughness={0.85} />
        </mesh>
      ))}

      {/* Alternating Orange & Cobalt-Blue Piste Boundary Poles */}
      <group name="piste-boundary-poles">
        {POLE_X_POSITIONS.map((x, idx) => (
          <group key={x}>
            <PisteBoundaryPole x={x} z={-4.2} isOrange={idx % 2 === 0} />
            <PisteBoundaryPole x={x} z={4.2} isOrange={idx % 2 !== 0} />
          </group>
        ))}
      </group>

      {/* Snow-covered Alpine Pine Trees framing both sides outside the poles */}
      <group name="alpine-pine-trees">
        {ALPINE_TREES.map((tree, idx) => (
          <AlpinePineTree key={idx} {...tree} />
        ))}
      </group>
    </group>
  );
}
