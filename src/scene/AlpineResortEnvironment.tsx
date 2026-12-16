import { memo, useEffect, useMemo } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';

interface PisteCorduroyTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
}

interface MountainSnowTextures {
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
 * Generates fine, non-striped crystalline snow-grain bump & roughness textures for the
 * surrounding FBM alpine mountain terrain (eliminating corduroy moire on distant ridges).
 */
function createMountainSnowTextures(): MountainSnowTextures | null {
  if (typeof document === 'undefined') return null;

  const size = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  if (!bCtx || !rCtx) return null;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  let seed = 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.48;
    bCtx.fillStyle = bright ? 'rgba(220,220,220,0.32)' : 'rgba(90,90,90,0.28)';
    bCtx.fillRect(x, y, 2, 2);
    if (rand() > 0.82) {
      rCtx.fillStyle = 'rgba(75,75,75,0.45)';
      rCtx.fillRect(x, y, 1.5, 1.5);
    }
  }

  const configure = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    bumpMap: configure(bumpCanvas),
    roughnessMap: configure(roughCanvas),
  };
}

/**
 * Generates high-craft procedural corduroy + crystalline snow-grain PBR textures
 * for the dedicated groomed piste corridor strip (|z| <= 6.2m), with soft lateral alpha fade.
 */
function createPisteCorduroyTextures(): PisteCorduroyTextures | null {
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

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = 64;
  alphaCanvas.height = 256;
  const aCtx = alphaCanvas.getContext('2d');

  if (!cCtx || !bCtx || !rCtx || !aCtx) return null;

  cCtx.fillStyle = '#e8f1fb';
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  // Deep, tactile sunlit corduroy grooves aligned along the fall line (+X)
  const ribCount = 28;
  const ribPitch = size / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const y = i * ribPitch;

    const cGrad = cCtx.createLinearGradient(0, y, 0, y + ribPitch);
    cGrad.addColorStop(0.0, '#b7d3ef');
    cGrad.addColorStop(0.28, '#e6f1fc');
    cGrad.addColorStop(0.5, '#ffffff');
    cGrad.addColorStop(0.76, '#dfedf9');
    cGrad.addColorStop(1.0, '#b7d3ef');
    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, y, size, ribPitch);

    const bGrad = bCtx.createLinearGradient(0, y, 0, y + ribPitch);
    bGrad.addColorStop(0.0, '#1e1e1e');
    bGrad.addColorStop(0.4, '#e4e4e4');
    bGrad.addColorStop(0.52, '#ffffff');
    bGrad.addColorStop(1.0, '#1e1e1e');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, size, ribPitch);

    const rGrad = rCtx.createLinearGradient(0, y, 0, y + ribPitch);
    rGrad.addColorStop(0.0, '#e2e2e2');
    rGrad.addColorStop(0.5, '#727272');
    rGrad.addColorStop(1.0, '#e2e2e2');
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
    cCtx.fillStyle = bright ? 'rgba(255,255,255,0.75)' : 'rgba(180,210,242,0.2)';
    cCtx.fillRect(x, y, 1.4, 1.4);

    bCtx.fillStyle = bright ? 'rgba(250,250,250,0.44)' : 'rgba(80,80,80,0.32)';
    bCtx.fillRect(x, y, 1.4, 1.4);

    if (rand() > 0.85) {
      rCtx.fillStyle = 'rgba(42,42,42,0.68)';
      rCtx.fillRect(x, y, 1.2, 1.2);
    }
  }

  // Soft lateral alpha fade along V (Z axis) so the corduroy strip blends invisibly into snowbanks
  const aGrad = aCtx.createLinearGradient(0, 0, 0, 256);
  aGrad.addColorStop(0.0, '#000000');
  aGrad.addColorStop(0.11, '#ffffff');
  aGrad.addColorStop(0.89, '#ffffff');
  aGrad.addColorStop(1.0, '#000000');
  aCtx.fillStyle = aGrad;
  aCtx.fillRect(0, 0, 64, 256);

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    // Strip is 110m (X) x 12.4m (Z): crisp corduroy rib pitch ~0.13m
    tex.repeat.set(18, 3.2);
    tex.anisotropy = 8;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  const alphaTex = new THREE.CanvasTexture(alphaCanvas);
  alphaTex.wrapS = THREE.ClampToEdgeWrapping;
  alphaTex.wrapT = THREE.ClampToEdgeWrapping;
  alphaTex.needsUpdate = true;

  return {
    map: configure(colorCanvas, true),
    bumpMap: configure(bumpCanvas, false),
    roughnessMap: configure(roughCanvas, false),
    alphaMap: alphaTex,
  };
}

// Authentic paired alpine slalom flag gates framing the groomed piste corridor
const POLE_GEOM = new THREE.CylinderGeometry(0.017, 0.021, 1.65, 14);
const POLE_CAP_GEOM = new THREE.SphereGeometry(0.021, 12, 12);
const POLE_BASE_GEOM = new THREE.CylinderGeometry(0.036, 0.056, 0.04, 14);

function createRippledFlagGeometry(): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(0.56, 0.42, 12, 6);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Gentle breeze ripple across cloth slalom flag
    const ripple = Math.sin(x * 9.5 + y * 3.2) * 0.024 + Math.cos(x * 5.0) * 0.012;
    pos.setZ(i, ripple);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

const SLALOM_FLAG_GEOM = createRippledFlagGeometry();

const cachedSlalomFlagTextures: Record<'orange' | 'blue', THREE.CanvasTexture | null> = {
  orange: null,
  blue: null,
};

function getSlalomFlagTexture(variant: 'orange' | 'blue'): THREE.CanvasTexture | null {
  if (cachedSlalomFlagTextures[variant]) return cachedSlalomFlagTextures[variant];
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = variant === 'orange' ? '#f97316' : '#0284c7';
  ctx.fillRect(0, 0, 256, 192);
  // Crisp horizontal white alpine race stripe baked directly onto cloth
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 74, 256, 44);
  // Subtle darker hem border
  ctx.strokeStyle = variant === 'orange' ? '#c2410c' : '#0369a1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 184);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSlalomFlagTextures[variant] = tex;
  return tex;
}

const GATE_X_POSITIONS = [-13, -6, 1.5, 9, 16.5, 24];

function AlpineSlalomFlagGate({
  x,
  z,
  isOrange,
}: {
  x: number;
  z: number;
  isOrange: boolean;
}) {
  const gateColor = isOrange ? '#ea580c' : '#0284c7';
  const flagMap = useMemo(() => getSlalomFlagTexture(isOrange ? 'orange' : 'blue'), [isOrange]);
  const poleSpread = 0.56;
  const yawAngle = z < 0 ? 0.14 : -0.14;

  return (
    <group position={[x, 0, z]} rotation={[0, yawAngle, 0]}>
      {/* Paired flexible slalom poles */}
      {[-poleSpread * 0.5, poleSpread * 0.5].map((dx) => (
        <group key={dx} position={[dx, 0, 0]}>
          <mesh geometry={POLE_BASE_GEOM} position={[0, 0.02, 0]} receiveShadow>
            <meshStandardMaterial color="#dbeafe" roughness={0.9} />
          </mesh>
          <mesh geometry={POLE_GEOM} position={[0, 0.825, 0]} castShadow>
            <meshPhysicalMaterial
              color={gateColor}
              roughness={0.28}
              metalness={0.08}
              clearcoat={0.4}
            />
          </mesh>
          <mesh geometry={POLE_CAP_GEOM} position={[0, 1.65, 0]}>
            <meshStandardMaterial color={gateColor} roughness={0.25} />
          </mesh>
        </group>
      ))}
      {/* Rippled cloth slalom flag with baked alpine race stripe stretched between paired poles */}
      <mesh geometry={SLALOM_FLAG_GEOM} position={[0, 1.32, 0]} castShadow>
        <meshPhysicalMaterial
          map={flagMap}
          color="#ffffff"
          roughness={0.78}
          metalness={0.02}
          sheen={0.35}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Procedural daytime Alpine Blue Sky Dome (fog: false, toneMapped: false)
 * so scene fog and ACESFilmic desaturation can never wash the sky above peaks into overcast white.
 */
function AlpineBlueSkyDome() {
  const skyMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color('#1a56c4') },
        uMidSkyColor: { value: new THREE.Color('#3b8be8') },
        uLowSkyColor: { value: new THREE.Color('#7cc2fa') },
        uHorizonColor: { value: new THREE.Color('#c8e5fc') },
        uSunDir: { value: new THREE.Vector3(-9.5, 8.6, -4.8).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenithColor;
        uniform vec3 uMidSkyColor;
        uniform vec3 uLowSkyColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Crisp daytime alpine blue gradient: narrow bright horizon band rising quickly into vivid azure & cobalt
          vec3 col = mix(uHorizonColor, uLowSkyColor, smoothstep(0.0, 0.09, h));
          col = mix(col, uMidSkyColor, smoothstep(0.07, 0.28, h));
          col = mix(col, uZenithColor, smoothstep(0.26, 0.78, h));

          // Subtle crisp alpine solar halo without washing out the opposite sky
          float sunDot = max(dot(dir, uSunDir), 0.0);
          float sunHalo = pow(sunDot, 18.0) * 0.22 + pow(sunDot, 180.0) * 0.55;
          col += vec3(1.0, 0.96, 0.88) * sunHalo;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }, []);

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
    };
  }, [skyMaterial]);

  return (
    <mesh name="alpine-blue-sky-dome" scale={230} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[1, 32, 24]} />
      <primitive object={skyMaterial} attach="material" />
    </mesh>
  );
}

/**
 * Daytime alpine sky, procedural offline IBL (<Environment> + <Lightformer>),
 * crisp cross-lit directional sunlight with cool glacial-blue shadow fill, and distant aerial perspective fog.
 */
export const AlpineSkyAndMountains = memo(function AlpineSkyAndMountains() {
  return (
    <>
      <color attach="background" args={['#3b8be8']} />
      <fog attach="fog" args={['#c2e0fa', 148, 390]} />

      <AlpineBlueSkyDome />

      {/* 100% Offline Procedural IBL for realistic reflections on clearcoat deck, steel edges, helmet & goggles */}
      <Environment resolution={256} frames={1}>
        {/* Enclosing sky-dome sphere to eliminate black reflection voids */}
        <mesh scale={100}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshBasicMaterial color="#4e9af0" side={THREE.BackSide} toneMapped={false} />
        </mesh>
        {/* Cool alpine zenith sky dome */}
        <Lightformer
          form="circle"
          intensity={1.35}
          color="#60a5fa"
          position={[0, 18, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={28}
        />
        {/* Warm direct alpine sun key panel aligned with cross-lit directional sun */}
        <Lightformer
          form="circle"
          intensity={3.8}
          color="#fff7ed"
          position={[-16, 16, -9]}
          scale={8}
          target={[0, 0, 0]}
        />
        {/* Soft horizon sky fill (-X/+Z) */}
        <Lightformer
          form="rect"
          intensity={1.05}
          color="#bae6fd"
          position={[-16, 6, 14]}
          scale={[24, 10, 1]}
          target={[0, 0, 0]}
        />
        {/* Second horizon sky fill (+X/-Z) */}
        <Lightformer
          form="rect"
          intensity={1.0}
          color="#dbeafe"
          position={[16, 6, -14]}
          scale={[24, 10, 1]}
          target={[0, 0, 0]}
        />
        {/* Bright glacial snow bounce floor */}
        <Lightformer
          form="rect"
          intensity={0.95}
          color="#e2eefb"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[36, 36, 1]}
        />
      </Environment>

      {/* Cool alpine sky + glacial-blue snow bounce hemisphere light for crisp cool-blue cast shadow troughs */}
      <hemisphereLight args={['#8ec5fc', '#6696cc', 0.66]} />

      {/* Cross-lit daytime alpine sun casting a crisp cool-blue rider+board shadow diagonally across the corduroy snow in 3/4, Front, and Nose views */}
      <directionalLight
        position={[-9.5, 8.6, -4.8]}
        intensity={2.65}
        color="#fffaf0"
        castShadow
        shadow-bias={-0.0003}
        shadow-normalBias={0.015}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-5.8}
        shadow-camera-right={5.8}
        shadow-camera-top={5.8}
        shadow-camera-bottom={-5.8}
        shadow-camera-near={1}
        shadow-camera-far={42}
      />

      {/* Restrained cool alpine sky rim fill preserving crisp warm-sun / cool-shadow contrast */}
      <directionalLight position={[11, 5.2, 10]} intensity={0.28} color="#93c5fd" />
    </>
  );
});

/**
 * Continuous ridged FBM heightfield alpine mountain terrain (moire-free snow/granite)
 * paired with a dedicated flush groomed corduroy piste strip (|z| <= 6.2m)
 * and paired alpine slalom flag gates.
 */
export function AlpineSlopeTerrain() {
  const heightfieldGeometry = useMemo(() => createAlpineHeightfieldGeometry(), []);
  const mountainTextures = useMemo(() => createMountainSnowTextures(), []);
  const pisteTextures = useMemo(() => createPisteCorduroyTextures(), []);

  useEffect(() => {
    return () => {
      heightfieldGeometry.dispose();
      if (mountainTextures) {
        mountainTextures.bumpMap.dispose();
        mountainTextures.roughnessMap.dispose();
      }
      if (pisteTextures) {
        pisteTextures.map.dispose();
        pisteTextures.bumpMap.dispose();
        pisteTextures.roughnessMap.dispose();
        pisteTextures.alphaMap.dispose();
      }
    };
  }, [heightfieldGeometry, mountainTextures, pisteTextures]);

  return (
    <group name="alpine-heightfield-terrain">
      {/* Surrounding FBM alpine mountain ridges — clean snow/granite vertex color + non-striped snow grain (zero moire) */}
      <mesh
        geometry={heightfieldGeometry}
        position={[0, -0.004, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          vertexColors
          bumpMap={mountainTextures?.bumpMap ?? null}
          bumpScale={0.014}
          roughnessMap={mountainTextures?.roughnessMap ?? null}
          roughness={0.82}
          metalness={0.03}
          envMapIntensity={0.42}
        />
      </mesh>

      {/* Dedicated groomed piste corduroy strip sitting flush along |z| <= 6.2m */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[4, 0.0005, 0]}
        receiveShadow
      >
        <planeGeometry args={[110, 12.4, 1, 1]} />
        <meshStandardMaterial
          color="#f4f9ff"
          map={pisteTextures?.map ?? null}
          bumpMap={pisteTextures?.bumpMap ?? null}
          bumpScale={0.062}
          roughnessMap={pisteTextures?.roughnessMap ?? null}
          alphaMap={pisteTextures?.alphaMap ?? null}
          transparent
          roughness={0.76}
          metalness={0.03}
          envMapIntensity={0.48}
        />
      </mesh>

      {/* Authentic paired alpine slalom flag gates framing the groomed piste corridor */}
      <group name="piste-slalom-gates">
        {GATE_X_POSITIONS.map((x, idx) => (
          <group key={x}>
            <AlpineSlalomFlagGate x={x} z={-5.0} isOrange={idx % 2 === 0} />
            <AlpineSlalomFlagGate x={x} z={5.0} isOrange={idx % 2 !== 0} />
          </group>
        ))}
      </group>
    </group>
  );
}
