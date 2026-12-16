import { memo, useEffect, useMemo } from 'react';
import { Environment, Lightformer, Sky } from '@react-three/drei';
import * as THREE from 'three';

interface SnowTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Deterministic 2D hash & smooth value noise for procedural FBM alpine terrain.
 */
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * Multi-octave FBM noise in [0, 1].
 */
function fbm(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, z * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return value / norm;
}

/**
 * Ridged multifractal noise in [0, 1] for crisp alpine mountain crests & cirques.
 */
function ridgedFbm(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amp = 0.52;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq);
    let signal = 1 - Math.abs(n * 2 - 1);
    signal = signal * signal * weight;
    weight = Math.min(1, Math.max(0.25, signal * 1.6));
    value += signal * amp;
    norm += amp;
    freq *= 2.1;
    amp *= 0.48;
  }
  return value / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a continuous 240m × 240m FBM heightfield alpine terrain with:
 * - A smooth, flat groomed piste corridor centered along the fall line (|z| <= 5.8m)
 *   so the snowboard, ContactShadows, trajectory arc, and COM projection sit flush with zero clipping.
 * - Sweeping alpine mountain ridges, valleys, and steep granite faces surrounding the piste.
 * - Slope- & elevation-based vertex coloring (sunlit snow, glacial hollow blue, dark alpine granite).
 */
function createAlpineHeightfieldGeometry(): THREE.PlaneGeometry {
  const size = 240;
  const segments = 180;
  const geom = new THREE.PlaneGeometry(size, size, segments, segments);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position as THREE.BufferAttribute;
  const vertexCount = pos.count;
  const corridorFactors = new Float32Array(vertexCount);

  for (let i = 0; i < vertexCount; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // Keep the groomed piste corridor completely flat around the rider & fall line
    const absZ = Math.abs(z);
    const lateralBlend = smoothstep(5.6, 17.5, absZ);

    // Open ski valley ahead (+X), rising into a dramatic distant alpine amphitheater beyond x > 42
    const farDownhillBlend = smoothstep(40, 105, x);
    const farUphillBlend = smoothstep(32, 95, -x);
    const corridorMask = Math.max(lateralBlend, farDownhillBlend * 0.85, farUphillBlend * 0.9);
    corridorFactors[i] = corridorMask;

    if (corridorMask <= 0.0001) {
      pos.setY(i, 0);
      continue;
    }

    // Distance factor for grander peaks further from the piste so the blue alpine sky stays visible above the ridge line
    const radialDist = Math.hypot(x * 0.78, z);
    const peakEnvelope = smoothstep(22, 98, radialDist);

    // Combine ridged alpine crests with rolling glacial undulations
    const ridges = ridgedFbm(x * 0.024 + 3.1, z * 0.024 - 1.7, 5);
    const rolls = fbm(x * 0.016 - 4.2, z * 0.016 + 2.8, 4);
    const microDetail = (fbm(x * 0.085, z * 0.085, 3) - 0.5) * 0.9;

    // Gentle snowbank shoulder just outside the piste, sweeping into crisp 16-32m alpine ridges
    const bankHeight = smoothstep(5.8, 26, absZ) * 1.45 * (0.6 + rolls * 0.7);
    const mountainHeight =
      (Math.pow(ridges, 1.38) * 32 + rolls * 9.5 - 2.2) * peakEnvelope + microDetail * peakEnvelope;

    // Keep the immediate downhill corridor lower so it reads as an authentic ski run descending into a valley
    const valleyCarve = x > 14 && absZ < 24 ? (1 - smoothstep(10, 24, absZ)) * smoothstep(14, 58, x) * 8 : 0;

    const y = Math.max(-1.8, (bankHeight + mountainHeight - valleyCarve) * corridorMask);
    pos.setY(i, y);
  }

  geom.computeVertexNormals();

  // Slope-based & elevation-based vertex coloring
  const normals = geom.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(vertexCount * 3);

  const sunlitSnow = new THREE.Color('#f5faff');
  const pisteSnow = new THREE.Color('#edf4fc');
  const glacialHollow = new THREE.Color('#bcd7f2');
  const midSnowShadow = new THREE.Color('#8eabcb');
  const graniteRock = new THREE.Color('#38475b');
  const darkGranite = new THREE.Color('#1f2937');
  const tmpColor = new THREE.Color();
  const terrainColor = new THREE.Color();
  const rockTone = new THREE.Color();

  for (let i = 0; i < vertexCount; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = normals.getY(i);
    const mask = corridorFactors[i];
    const pisteBlend = smoothstep(0.0, 0.22, mask);

    // Base snow color modulated by elevation (brighter sunlit peaks, cooler glacial hollows)
    const elevSnowT = smoothstep(-1, 18, y);
    terrainColor.copy(glacialHollow).lerp(sunlitSnow, elevSnowT);

    // Subtle cool alpine shadow tint on moderate slopes (applied unconditionally before rock lerp)
    const midShade = smoothstep(0.93, 0.74, ny) * 0.35;
    terrainColor.lerp(midSnowShadow, midShade);

    // Steep alpine rock exposure where slope is steep (ny < 0.78)
    const rockBlend = smoothstep(0.8, 0.56, ny) * smoothstep(2.0, 9.5, y);
    if (rockBlend > 0.01) {
      const rockGrain = fbm(x * 0.14 + 7.2, z * 0.14 - 3.4, 3);
      rockTone.copy(darkGranite).lerp(graniteRock, rockGrain);
      terrainColor.lerp(rockTone, rockBlend * 0.92);
    }

    // Smoothly blend groomed piste snow into surrounding terrain with zero hard seam
    tmpColor.copy(pisteSnow).lerp(terrainColor, pisteBlend);

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

/**
 * Generates high-craft procedural corduroy + fine crystalline snow-grain PBR textures
 * on offscreen canvases (100% offline, zero external network requests).
 */
function createSnowTextures(): SnowTextures | null {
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

  cCtx.fillStyle = '#e6effa';
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  // Crisp groomed corduroy ribs aligned along the fall line (+X)
  const ribCount = 32;
  const ribPitch = size / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const y = i * ribPitch;

    const cGrad = cCtx.createLinearGradient(0, y, 0, y + ribPitch);
    cGrad.addColorStop(0.0, '#c3daf2');
    cGrad.addColorStop(0.3, '#e8f2fc');
    cGrad.addColorStop(0.5, '#ffffff');
    cGrad.addColorStop(0.76, '#e2eef9');
    cGrad.addColorStop(1.0, '#c3daf2');
    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, y, size, ribPitch);

    const bGrad = bCtx.createLinearGradient(0, y, 0, y + ribPitch);
    bGrad.addColorStop(0.0, '#2a2a2a');
    bGrad.addColorStop(0.42, '#dedede');
    bGrad.addColorStop(0.54, '#ffffff');
    bGrad.addColorStop(1.0, '#2a2a2a');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, size, ribPitch);

    const rGrad = rCtx.createLinearGradient(0, y, 0, y + ribPitch);
    rGrad.addColorStop(0.0, '#dedede');
    rGrad.addColorStop(0.5, '#7e7e7e');
    rGrad.addColorStop(1.0, '#dedede');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(0, y, size, ribPitch);
  }

  // Deterministic crystalline snow-grain sparkle & wind micro-relief
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.42;
    cCtx.fillStyle = bright ? 'rgba(255,255,255,0.72)' : 'rgba(186,214,242,0.18)';
    cCtx.fillRect(x, y, 1.4, 1.4);

    bCtx.fillStyle = bright ? 'rgba(250,250,250,0.42)' : 'rgba(85,85,85,0.32)';
    bCtx.fillRect(x, y, 1.4, 1.4);

    // Specular ice crystal glints in roughness map
    if (rand() > 0.86) {
      rCtx.fillStyle = 'rgba(45,45,45,0.65)';
      rCtx.fillRect(x, y, 1.2, 1.2);
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(36, 36);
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

// Minimalist slender orange/blue slalom piste boundary poles
const POLE_GEOM = new THREE.CylinderGeometry(0.018, 0.022, 1.5, 14);
const POLE_BAND_GEOM = new THREE.CylinderGeometry(0.021, 0.021, 0.12, 14);
const POLE_CAP_GEOM = new THREE.SphereGeometry(0.022, 12, 12);
const POLE_BASE_GEOM = new THREE.CylinderGeometry(0.036, 0.055, 0.04, 14);

const POLE_X_POSITIONS = [-14, -7.5, -1, 5.5, 12, 18.5, 25];

function SlalomBoundaryPole({ x, z, isOrange }: { x: number; z: number; isOrange: boolean }) {
  const poleColor = isOrange ? '#ea580c' : '#0284c7';
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={POLE_BASE_GEOM} position={[0, 0.02, 0]} receiveShadow>
        <meshStandardMaterial color="#dbeafe" roughness={0.9} />
      </mesh>
      <mesh geometry={POLE_GEOM} position={[0, 0.75, 0]} castShadow>
        <meshPhysicalMaterial color={poleColor} roughness={0.28} metalness={0.08} clearcoat={0.45} />
      </mesh>
      <mesh geometry={POLE_BAND_GEOM} position={[0, 1.22, 0]}>
        <meshStandardMaterial color="#f8fafc" roughness={0.22} />
      </mesh>
      <mesh geometry={POLE_CAP_GEOM} position={[0, 1.5, 0]}>
        <meshStandardMaterial color={poleColor} roughness={0.25} />
      </mesh>
    </group>
  );
}

/**
 * Daytime alpine sky, procedural offline IBL (<Environment> + <Lightformer>),
 * crisp directional sunlight with cool glacial-blue shadow fill, and aerial perspective fog.
 */
export const AlpineSkyAndMountains = memo(function AlpineSkyAndMountains() {
  return (
    <>
      <color attach="background" args={['#c2e0fa']} />
      <fog attach="fog" args={['#cfe6fb', 40, 165]} />

      <Sky
        distance={450000}
        sunPosition={[42, 46, -32]}
        turbidity={1.5}
        rayleigh={0.8}
        mieCoefficient={0.0035}
        mieDirectionalG={0.84}
      />

      {/* 100% Offline Procedural IBL for realistic reflections on clearcoat deck, steel edges, helmet & goggles */}
      <Environment resolution={256} frames={1}>
        {/* Enclosing sky-dome sphere to eliminate black reflection voids */}
        <mesh scale={100}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshBasicMaterial color="#93c5fd" side={THREE.BackSide} toneMapped={false} />
        </mesh>
        {/* Cool alpine zenith sky dome */}
        <Lightformer
          form="circle"
          intensity={1.35}
          color="#bae6fd"
          position={[0, 18, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={28}
        />
        {/* Warm direct alpine sun key panel */}
        <Lightformer
          form="circle"
          intensity={3.4}
          color="#fff7ed"
          position={[18, 20, -14]}
          scale={8}
          target={[0, 0, 0]}
        />
        {/* Soft horizon sky fill (-X/+Z) */}
        <Lightformer
          form="rect"
          intensity={1.15}
          color="#e0f2fe"
          position={[-16, 6, 14]}
          scale={[24, 10, 1]}
          target={[0, 0, 0]}
        />
        {/* Second horizon sky fill (+X/-Z) */}
        <Lightformer
          form="rect"
          intensity={1.1}
          color="#e0f2fe"
          position={[16, 6, -14]}
          scale={[24, 10, 1]}
          target={[0, 0, 0]}
        />
        {/* Bright glacial snow bounce floor */}
        <Lightformer
          form="rect"
          intensity={1.05}
          color="#f1f5f9"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[36, 36, 1]}
        />
      </Environment>

      {/* Cool alpine sky + glacial-blue snow bounce hemisphere light for authentic blue cast shadows */}
      <hemisphereLight args={['#bae6fd', '#8bb4dc', 0.74]} />

      {/* Crisp daytime alpine sun at grazing angle to sculpt corduroy ribs & outerwear folds */}
      <directionalLight
        position={[14.5, 14.5, -13]}
        intensity={2.25}
        color="#fffcf5"
        castShadow
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-8.5}
        shadow-camera-right={8.5}
        shadow-camera-top={8.5}
        shadow-camera-bottom={-8.5}
        shadow-camera-near={1}
        shadow-camera-far={50}
      />

      {/* Cool alpine sky rim fill on shadow side preserving crisp glacial-blue cast shadows */}
      <directionalLight position={[-14, 6.0, 12]} intensity={0.4} color="#dbeafe" />
    </>
  );
});

/**
 * Continuous ridged FBM heightfield alpine terrain with groomed corduroy snow corridor
 * and minimal slalom boundary poles (mounted inside the tilted slope group).
 * Zero low-poly cones anywhere in the scene.
 */
export function AlpineSlopeTerrain() {
  const heightfieldGeometry = useMemo(() => createAlpineHeightfieldGeometry(), []);
  const textures = useMemo(() => createSnowTextures(), []);

  useEffect(() => {
    if (textures) {
      textures.map.needsUpdate = true;
      textures.bumpMap.needsUpdate = true;
      textures.roughnessMap.needsUpdate = true;
    }
    return () => {
      heightfieldGeometry.dispose();
      if (textures) {
        textures.map.dispose();
        textures.bumpMap.dispose();
        textures.roughnessMap.dispose();
      }
    };
  }, [heightfieldGeometry, textures]);

  return (
    <group name="alpine-heightfield-terrain">
      {/* Continuous FBM heightfield mountain & groomed piste surface */}
      <mesh
        geometry={heightfieldGeometry}
        position={[0, -0.003, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          vertexColors
          map={textures?.map ?? null}
          bumpMap={textures?.bumpMap ?? null}
          bumpScale={0.048}
          roughnessMap={textures?.roughnessMap ?? null}
          roughness={0.78}
          metalness={0.04}
          envMapIntensity={0.45}
        />
      </mesh>

      {/* Minimal sleek slalom boundary poles framing the groomed piste corridor */}
      <group name="piste-boundary-poles">
        {POLE_X_POSITIONS.map((x, idx) => (
          <group key={x}>
            <SlalomBoundaryPole x={x} z={-4.8} isOrange={idx % 2 === 0} />
            <SlalomBoundaryPole x={x} z={4.8} isOrange={idx % 2 !== 0} />
          </group>
        ))}
      </group>
    </group>
  );
}
