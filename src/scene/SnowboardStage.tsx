import {
  Component,
  type ErrorInfo,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ActiveEdge,
  BiomechControlParams,
  BiomechSimulationResult,
  CompareMode,
} from '@/domain/types';
import type { CameraPreset } from '@/state/useAppStore';
import { AlpineSkyAndMountains, AlpineSlopeTerrain } from './AlpineResortEnvironment';
import { GoofyRiderRig } from './GoofyRiderRig';
import { SnowboardMesh } from './SnowboardMesh';
import { degToRad } from './math';

export interface SnowboardStageProps {
  params: BiomechControlParams;
  simulation: BiomechSimulationResult;
  errorParams?: BiomechControlParams;
  errorSimulation?: BiomechSimulationResult;
  showSkeletonOverlay: boolean;
  cameraPreset: CameraPreset;
  cameraResetSeq?: number;
  compareMode: CompareMode;
  /** Horizontal pixel offset to center the rider in the open area when desktop right drawer is open */
  drawerOffsetPx?: number;
  onCameraPresetChange?: (preset: CameraPreset) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, [number, number, number]> = {
  threeQuarter: [2.6, 1.48, -3.15],
  frontNose: [3.35, 1.32, 0.0],
  rearTail: [-3.35, 1.32, 0.0],
  topDown: [0.01, 4.5, -0.01],
  sideToe: [0, 1.35, -3.45],
};

const PRESET_LABELS_ZH: Record<CameraPreset, string> = {
  threeQuarter: '3/4 视角',
  sideToe: '前刃正视',
  frontNose: '板头视角',
  rearTail: '板尾视角',
  topDown: '俯视视角',
};

const PRESET_HOTKEYS: CameraPreset[] = [
  'threeQuarter',
  'sideToe',
  'frontNose',
  'rearTail',
  'topDown',
];

function localizeActiveEdge(edge: ActiveEdge): string {
  if (edge === 'heel') return '后刃 · 右转';
  if (edge === 'toe') return '前刃 · 左转';
  return '平放雪板';
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<
  { children: ReactNode; simulation: BiomechSimulationResult },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Gracefully fallback to telemetry card when WebGL is unavailable
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      const { simulation } = this.props;
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-sky-100 p-6 text-center text-slate-900">
          <div className="text-sm font-semibold text-sky-900">
            3D WebGL 视口已降级为安全遥测模式
          </div>
          <p className="max-w-md text-xs text-slate-700">
            当前环境未能初始化 WebGL 上下文，但生物力学计算引擎与所有教学/诊断/迁移模块均正常运行。
          </p>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-300 bg-white/80 px-3 py-2">
              <div className="text-slate-600">当前板刃</div>
              <div className="font-semibold text-slate-900">
                {localizeActiveEdge(simulation.activeEdge)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-white/80 px-3 py-2">
              <div className="text-slate-600">前后脚</div>
              <div className="font-semibold text-sky-700">
                {simulation.frontFootPressurePct}/{simulation.rearFootPressurePct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-white/80 px-3 py-2">
              <div className="text-slate-600">卡刃风险</div>
              <div className="font-semibold text-rose-600">{simulation.catchEdgeRisk}%</div>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-1 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-500"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            重试加载 3D 视口
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface OrbitControlsLike {
  target: THREE.Vector3;
  update: () => void;
}

interface CameraNudge {
  yaw: number;
  pitch: number;
  zoom: number;
  reset?: boolean;
  seq: number;
}

function CameraRig({
  preset,
  cameraResetSeq,
  isSideBySide,
  drawerOffsetPx,
  nudge,
}: {
  preset: CameraPreset;
  cameraResetSeq: number;
  isSideBySide: boolean;
  drawerOffsetPx: number;
  nudge: CameraNudge;
}) {
  const { camera, size, invalidate } = useThree();
  const controls = useThree((s) => s.controls) as OrbitControlsLike | null;

  // Apply non-distorting PerspectiveCamera view offset so the rider sits squarely
  // in the unobstructed left viewport region when the right glass drawer is open.
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      if (drawerOffsetPx > 0 && size.width >= 1024) {
        camera.setViewOffset(
          size.width,
          size.height,
          drawerOffsetPx,
          0,
          size.width,
          size.height,
        );
      } else {
        camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
      invalidate();
    }
  }, [camera, size.width, size.height, drawerOffsetPx, invalidate]);

  useEffect(() => {
    const [x, y, z] = CAMERA_PRESETS[preset];
    const distScale = isSideBySide ? 1.32 : 1;
    camera.position.set(x * distScale, y * distScale, z * distScale);
    if (controls?.target) {
      controls.target.set(0, 0.85, 0);
      controls.update();
    } else {
      camera.lookAt(0, 0.85, 0);
    }
    invalidate();
  }, [camera, controls, preset, cameraResetSeq, isSideBySide, invalidate]);

  useEffect(() => {
    if (nudge.seq === 0) return;
    if (nudge.reset) {
      const [x, y, z] = CAMERA_PRESETS[preset];
      const distScale = isSideBySide ? 1.32 : 1;
      camera.position.set(x * distScale, y * distScale, z * distScale);
    } else {
      const offset = camera.position.clone().sub(new THREE.Vector3(0, 0.85, 0));
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta += nudge.yaw;
      spherical.phi = Math.max(0.2, Math.min(Math.PI * 0.48, spherical.phi + nudge.pitch));
      if (nudge.zoom !== 0) {
        spherical.radius = Math.max(1.8, Math.min(11.5, spherical.radius + nudge.zoom));
      }
      offset.setFromSpherical(spherical);
      camera.position.copy(offset.add(new THREE.Vector3(0, 0.85, 0)));
    }
    if (controls?.target) {
      controls.target.set(0, 0.85, 0);
      controls.update();
    } else {
      camera.lookAt(0, 0.85, 0);
    }
    invalidate();
  }, [camera, controls, nudge, preset, isSideBySide, invalidate]);

  return null;
}

function WebGLContextHandler() {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    const dom = gl.domElement;
    const handleLost = (e: Event) => {
      e.preventDefault();
    };
    const handleRestored = () => {
      invalidate();
    };
    dom.addEventListener('webglcontextlost', handleLost, false);
    dom.addEventListener('webglcontextrestored', handleRestored, false);
    return () => {
      dom.removeEventListener('webglcontextlost', handleLost, false);
      dom.removeEventListener('webglcontextrestored', handleRestored, false);
    };
  }, [gl, invalidate]);
  return null;
}

function SceneInvalidator({ deps }: { deps: unknown[] }) {
  const { invalidate } = useThree();
  useEffect(() => {
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return null;
}

let cachedComGlowTexture: THREE.CanvasTexture | null = null;

/**
 * Generates an offline procedural radial amber glow texture for the COM snow projection ellipse.
 */
function getComGlowTexture(): THREE.CanvasTexture | null {
  if (cachedComGlowTexture) return cachedComGlowTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(251, 191, 36, 0.92)');
  grad.addColorStop(0.32, 'rgba(245, 158, 11, 0.55)');
  grad.addColorStop(0.65, 'rgba(245, 158, 11, 0.18)');
  grad.addColorStop(1.0, 'rgba(245, 158, 11, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedComGlowTexture = tex;
  return tex;
}

/**
 * Clean glowing amber COM snow projection concentric rings + strictly vertical world -Y plumb line
 * in slope-local coordinates, connecting the exact 3D COM orb directly to the exact center of the
 * amber projection ring in every flat, edged (+38° / -14°), and sloped state.
 */
function ComSnowProjectionAndPlumbLine({
  com,
  edgeRollRad,
  slopePitchRad,
}: {
  com: { x: number; y: number; z: number };
  edgeRollRad: number;
  slopePitchRad: number;
}) {
  const glowMap = useMemo(() => getComGlowTexture(), []);

  // Transform board-local COM through board lift & edge roll into slope-local space
  const liftY = Math.abs(Math.sin(edgeRollRad)) * 0.135;
  const slopeComX = com.x;
  const slopeComY = com.y * Math.cos(edgeRollRad) - com.z * Math.sin(edgeRollRad) + liftY;
  const slopeComZ = com.y * Math.sin(edgeRollRad) + com.z * Math.cos(edgeRollRad);

  // Elevate ring slightly above dark board topsheet in flat stance (0°) so contrast stays crisp
  const isOverFlatDeck =
    Math.abs(edgeRollRad) < 0.09 && Math.abs(slopeComZ) < 0.18 && Math.abs(slopeComX) < 0.82;
  const groundY = isOverFlatDeck ? 0.025 : 0.012;

  // Project strictly along world -Y (gravity vector) onto slope plane y = groundY
  const tanSlope = Math.tan(slopePitchRad);
  const ringX = slopeComX + (slopeComY - groundY) * tanSlope;
  const ringZ = slopeComZ;

  // Plumb line cylinder transform connecting (slopeComX, slopeComY, slopeComZ) -> (ringX, groundY, ringZ)
  const { plumbMid, plumbQuat, plumbLen } = useMemo(() => {
    const top = new THREE.Vector3(slopeComX, slopeComY, slopeComZ);
    const bot = new THREE.Vector3(ringX, groundY, ringZ);
    const mid = top.clone().add(bot).multiplyScalar(0.5);
    const dir = top.clone().sub(bot);
    const len = Math.max(dir.length(), 0.001);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize(),
    );
    return { plumbMid: mid, plumbQuat: quat, plumbLen: len };
  }, [slopeComX, slopeComY, slopeComZ, ringX, groundY, ringZ]);

  return (
    <group name="biomech-com-projection-plumb">
      {/* Strictly vertical world -Y amber plumb line from COM orb straight to ground ring center */}
      <mesh position={plumbMid} quaternion={plumbQuat} renderOrder={7}>
        <cylinderGeometry args={[0.0042, 0.0042, plumbLen, 10]} />
        <meshStandardMaterial
          color="#fbbf24"
          emissive="#f59e0b"
          emissiveIntensity={0.85}
          roughness={0.22}
          toneMapped={false}
        />
      </mesh>

      {/* Concentric amber ground projection ring centered at exact plumb-line touchdown */}
      <group position={[ringX, groundY, ringZ]} scale={[1.15, 1, 0.92]}>
        {/* Soft radial glowing amber aura */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
          <circleGeometry args={[0.128, 36]} />
          <meshBasicMaterial
            map={glowMap}
            color="#fbbf24"
            transparent
            opacity={isOverFlatDeck ? 0.78 : 0.64}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        {/* Crisp inner concentric amber ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0018, 0]} renderOrder={6}>
          <ringGeometry args={[0.04, 0.055, 36]} />
          <meshBasicMaterial
            color={isOverFlatDeck ? '#fef08a' : '#f59e0b'}
            transparent
            opacity={0.98}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        {/* Crisp outer concentric amber ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0014, 0]} renderOrder={6}>
          <ringGeometry args={[0.08, 0.092, 36]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={isOverFlatDeck ? 0.78 : 0.62}
            side={THREE.DoubleSide}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Restrained 3D Edge-Angle Arc Indicator anchored just aft of the board tail (-X)
 * displaying the exact board roll angle relative to the snow plane.
 */
function EdgeAngleIndicator({
  edgeAngleDeg,
  activeEdge,
}: {
  edgeAngleDeg: number;
  activeEdge: ActiveEdge;
}) {
  const absDeg = Math.abs(edgeAngleDeg);
  const { baseLinePts, arcPts, edgeRayPts, color } = useMemo(() => {
    const r = 0.24;
    const zSign = edgeAngleDeg >= 0 ? -1 : 1; // Tilted deck rises on opposite side of active edge
    const rad = degToRad(Math.min(60, absDeg));
    const steps = 16;
    const arc: [number, number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * rad;
      arc.push([0, 0.02 + r * Math.sin(a), zSign * r * Math.cos(a)]);
    }
    const base: [number, number, number][] = [
      [0, 0.02, 0],
      [0, 0.02, zSign * (r + 0.04)],
    ];
    const ray: [number, number, number][] = [
      [0, 0.02, 0],
      [0, 0.02 + (r + 0.03) * Math.sin(rad), zSign * (r + 0.03) * Math.cos(rad)],
    ];
    const col = activeEdge === 'heel' ? '#f97316' : activeEdge === 'toe' ? '#10b981' : '#38bdf8';
    return { baseLinePts: base, arcPts: arc, edgeRayPts: ray, color: col };
  }, [edgeAngleDeg, absDeg, activeEdge]);

  if (absDeg < 2) return null;

  return (
    <group position={[-0.86, 0, 0]} name="edge-angle-indicator">
      <Line
        points={baseLinePts}
        color="#64748b"
        lineWidth={1.6}
        transparent
        opacity={0.7}
        toneMapped={false}
      />
      <Line
        points={arcPts}
        color={color}
        lineWidth={2.6}
        transparent
        opacity={0.92}
        toneMapped={false}
      />
      <Line
        points={edgeRayPts}
        color={color}
        lineWidth={1.8}
        transparent
        opacity={0.85}
        toneMapped={false}
      />
    </group>
  );
}

let cachedTrajectoryGradientTex: THREE.CanvasTexture | null = null;

/**
 * Generates an offline 1D luminous cyan alpha-gradient texture along U (0 = board nose, 1 = glowing tip)
 * so the trajectory ribbon fades smoothly from subtle translucent cyan to a bright luminous arrowhead.
 */
function getTrajectoryGradientTexture(): THREE.CanvasTexture | null {
  if (cachedTrajectoryGradientTex) return cachedTrajectoryGradientTex;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(34, 211, 238, 0.14)');
  grad.addColorStop(0.28, 'rgba(34, 211, 238, 0.48)');
  grad.addColorStop(0.75, 'rgba(103, 232, 249, 0.78)');
  grad.addColorStop(1.0, 'rgba(165, 243, 252, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedTrajectoryGradientTex = tex;
  return tex;
}

/**
 * Smooth, luminous tapered cyan trajectory ribbon lying flush on the snow ahead of the Goofy nose (+X).
 * Curves gracefully along the predicted turn radius (+Z heelside-right, -Z toeside-left, straight +X flat)
 * with a subtle translucent fade from board nose to a sleek notched arrowhead chevron.
 */
function TranslucentCyanTrajectoryArrow({
  turnRadiusM,
  turnDirection,
}: {
  turnRadiusM: number | null;
  turnDirection: BiomechSimulationResult['turnDirection'];
}) {
  const gradientTex = useMemo(() => getTrajectoryGradientTexture(), []);

  const { ribbonGeometry, outlinePoints } = useMemo(() => {
    const startX = 0.8;
    const arcLen = 0.62;
    const steps = 36;
    const halfWidthBase = 0.042;
    const halfWidthTip = 0.025;

    const spine: { x: number; z: number; tx: number; tz: number }[] = [];
    if (!turnRadiusM || turnDirection === 'straight') {
      for (let i = 0; i <= steps; i++) {
        const s = (i / steps) * arcLen;
        spine.push({ x: startX + s, z: 0, tx: 1, tz: 0 });
      }
    } else {
      const r = Math.max(2.5, Math.min(28, turnRadiusM));
      const zSign = turnDirection === 'heelside-right' ? 1 : -1;
      for (let i = 0; i <= steps; i++) {
        const s = (i / steps) * arcLen;
        const theta = s / r;
        const x = startX + r * Math.sin(theta);
        const z = zSign * r * (1 - Math.cos(theta));
        const tx = Math.cos(theta);
        const tz = zSign * Math.sin(theta);
        spine.push({ x, z, tx, tz });
      }
    }

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const y = 0.016;

    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      const { x, z, tx, tz } = spine[i];
      const nx = -tz;
      const nz = tx;
      const hw = halfWidthBase * (1 - t) + halfWidthTip * t;
      positions.push(x + nx * hw, y, z + nz * hw);
      positions.push(x - nx * hw, y, z - nz * hw);
      uvs.push(t * 0.85, 0);
      uvs.push(t * 0.85, 1);

      if (i < spine.length - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    // Sleek notched arrowhead chevron at the tip of the ribbon
    const end = spine[spine.length - 1];
    const headBaseIdx = positions.length / 3;
    const nx = -end.tz;
    const nz = end.tx;
    const headHalfW = 0.112;
    const headLen = 0.2;
    const wingBack = 0.05;

    // 0: center notch, 1: left wing, 2: right wing, 3: tip
    positions.push(end.x, y, end.z);
    uvs.push(0.88, 0.5);
    positions.push(
      end.x - end.tx * wingBack + nx * headHalfW,
      y,
      end.z - end.tz * wingBack + nz * headHalfW,
    );
    uvs.push(0.92, 0);
    positions.push(
      end.x - end.tx * wingBack - nx * headHalfW,
      y,
      end.z - end.tz * wingBack - nz * headHalfW,
    );
    uvs.push(0.92, 1);
    positions.push(end.x + end.tx * headLen, y, end.z + end.tz * headLen);
    uvs.push(1.0, 0.5);

    indices.push(headBaseIdx, headBaseIdx + 1, headBaseIdx + 3);
    indices.push(headBaseIdx, headBaseIdx + 3, headBaseIdx + 2);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const outline: [number, number, number][] = spine.map((p) => [p.x, y + 0.002, p.z]);
    return { ribbonGeometry: geom, outlinePoints: outline };
  }, [turnRadiusM, turnDirection]);

  useEffect(() => {
    return () => {
      ribbonGeometry.dispose();
    };
  }, [ribbonGeometry]);

  return (
    <group name="cyan-trajectory-arrow">
      <mesh geometry={ribbonGeometry} renderOrder={4}>
        <meshBasicMaterial
          map={gradientTex}
          color="#ffffff"
          transparent
          opacity={0.92}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <Line
        points={outlinePoints}
        color="#a5f3fc"
        lineWidth={1.6}
        transparent
        opacity={0.78}
        toneMapped={false}
      />
    </group>
  );
}

const SIDE_BY_SIDE_OFFSET_Z = 1.08;

function SnowboardStageInner({
  params,
  simulation,
  errorParams,
  errorSimulation,
  showSkeletonOverlay,
  cameraPreset,
  cameraResetSeq = 0,
  compareMode,
  drawerOffsetPx = 0,
  onCameraPresetChange,
}: SnowboardStageProps) {
  const edgeRollRad = degToRad(params.edgeAngleDeg);
  const slopePitchRad = degToRad(params.slopeAngleDeg);
  const errorEdgeRollRad = degToRad((errorParams ?? params).edgeAngleDeg);
  const [nudge, setNudge] = useState<CameraNudge>({ yaw: 0, pitch: 0, zoom: 0, seq: 0 });

  const isSideBySide = compareMode === 'sideBySide' && Boolean(errorSimulation);
  const isSingleError = compareMode === 'error';

  const triggerNudge = useCallback(
    (delta: { yaw?: number; pitch?: number; zoom?: number; reset?: boolean }) => {
      setNudge((prev) => ({
        yaw: delta.yaw ?? 0,
        pitch: delta.pitch ?? 0,
        zoom: delta.zoom ?? 0,
        reset: delta.reset,
        seq: prev.seq + 1,
      }));
    },
    [],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key >= '1' && e.key <= '5' && onCameraPresetChange) {
        const idx = Number(e.key) - 1;
        onCameraPresetChange(PRESET_HOTKEYS[idx]);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft') {
        triggerNudge({ yaw: -0.18 });
        e.preventDefault();
      } else if (e.key === 'ArrowRight') {
        triggerNudge({ yaw: 0.18 });
        e.preventDefault();
      } else if (e.key === 'ArrowUp') {
        triggerNudge({ pitch: -0.12 });
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        triggerNudge({ pitch: 0.12 });
        e.preventDefault();
      } else if (e.key === '+' || e.key === '=') {
        triggerNudge({ zoom: -0.45 });
        e.preventDefault();
      } else if (e.key === '-' || e.key === '_') {
        triggerNudge({ zoom: 0.45 });
        e.preventDefault();
      } else if (e.key === 'r' || e.key === 'R') {
        triggerNudge({ reset: true });
        e.preventDefault();
      }
    },
    [onCameraPresetChange, triggerNudge],
  );

  const stageSummaryText = `当前视角：${PRESET_LABELS_ZH[cameraPreset]}。板刃状态：${localizeActiveEdge(
    simulation.activeEdge,
  )}，前脚右脚承重 ${simulation.frontFootPressurePct}%、后脚左脚 ${
    simulation.rearFootPressurePct
  }%，卡刃风险 ${simulation.catchEdgeRisk}%。支持方向键旋转、加减号缩放、R 键复位，或数字键 1 至 5 切换预设视角。`;

  return (
    <WebGLErrorBoundary simulation={simulation}>
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        role="region"
        aria-label="3D 单板滑雪生物力学交互视口"
        aria-describedby="stage-3d-live-summary"
        className="relative h-full w-full overflow-hidden bg-[#cfe8ff]"
      >
        <p id="stage-3d-live-summary" className="sr-only">
          {stageSummaryText}
        </p>

        <Canvas
          aria-hidden="true"
          frameloop="demand"
          shadows
          dpr={[1, 2]}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 0.96,
          }}
          camera={{ position: CAMERA_PRESETS.threeQuarter, fov: 42, near: 0.1, far: 300 }}
        >
          <WebGLContextHandler />
          {/* Daytime Alpine Sky, Sunlight, Fog & Distant Mountain Range */}
          <AlpineSkyAndMountains />

          <CameraRig
            preset={cameraPreset}
            cameraResetSeq={cameraResetSeq}
            isSideBySide={isSideBySide}
            drawerOffsetPx={drawerOffsetPx}
            nudge={nudge}
          />
          <SceneInvalidator
            deps={[
              params,
              simulation,
              errorParams,
              errorSimulation,
              showSkeletonOverlay,
              cameraPreset,
              cameraResetSeq,
              compareMode,
              drawerOffsetPx,
            ]}
          />
          <OrbitControls
            makeDefault
            enablePan={false}
            target={[0, 0.85, 0]}
            enableDamping
            dampingFactor={0.08}
            maxPolarAngle={Math.PI * 0.485}
            minDistance={1.6}
            maxDistance={12}
          />

          {/* Tilted Groomed Alpine Snow Piste Group */}
          <group rotation={[0, 0, -slopePitchRad]}>
            <AlpineSlopeTerrain />

            {/* Subtle cool-blue contact shadow directly beneath the board complementing sharp directional sun shadow */}
            <ContactShadows
              position={[0, 0.0025, 0]}
              opacity={0.28}
              scale={isSideBySide ? 6.4 : 3.4}
              blur={2.1}
              near={0.025}
              far={2.2}
              resolution={256}
              frames={Infinity}
              color="#2d5a8e"
            />

            {/* Standard Reference Rider — kept stably mounted across sideBySide toggles */}
            <group position={[0, 0, isSideBySide ? -SIDE_BY_SIDE_OFFSET_Z : 0]}>
              <TranslucentCyanTrajectoryArrow
                turnRadiusM={simulation.turnRadiusM}
                turnDirection={simulation.turnDirection}
              />
              <ComSnowProjectionAndPlumbLine
                com={simulation.skeleton.com}
                edgeRollRad={edgeRollRad}
                slopePitchRad={slopePitchRad}
              />
              <EdgeAngleIndicator
                edgeAngleDeg={params.edgeAngleDeg}
                activeEdge={simulation.activeEdge}
              />
              <group
                position={[0, Math.abs(Math.sin(edgeRollRad)) * 0.135, 0]}
                rotation={[edgeRollRad, 0, 0]}
              >
                <SnowboardMesh
                  activeEdge={simulation.activeEdge}
                  frontFootPressurePct={simulation.frontFootPressurePct}
                  rearFootPressurePct={simulation.rearFootPressurePct}
                  torsionalTwistDeg={params.torsionalTwistDeg}
                />
                <GoofyRiderRig
                  pose={simulation.skeleton}
                  showSkeletonOverlay={showSkeletonOverlay}
                  isErrorDemo={isSingleError}
                />
              </group>
            </group>

            {/* Crimson Ghost Error Rider (Right lane, z = +1.08m for zero arm/shoulder overlap) */}
            {isSideBySide && errorSimulation && (
              <group position={[0, 0, SIDE_BY_SIDE_OFFSET_Z]}>
                <group
                  position={[0, Math.abs(Math.sin(errorEdgeRollRad)) * 0.135, 0]}
                  rotation={[errorEdgeRollRad, 0, 0]}
                >
                  <SnowboardMesh
                    activeEdge={errorSimulation.activeEdge}
                    frontFootPressurePct={errorSimulation.frontFootPressurePct}
                    rearFootPressurePct={errorSimulation.rearFootPressurePct}
                    torsionalTwistDeg={(errorParams ?? params).torsionalTwistDeg}
                    ghostMode
                  />
                  <GoofyRiderRig
                    pose={errorSimulation.skeleton}
                    showSkeletonOverlay={false}
                    ghostMode
                  />
                </group>
              </group>
            )}
          </group>
        </Canvas>

        {/* Minimal contextual status badges (positioned safely below desktop floating pill bar) */}
        {(compareMode !== 'standard' || showSkeletonOverlay) && (
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5 text-[11px] lg:left-4 lg:top-[72px]">
            {showSkeletonOverlay && (
              <span className="rounded-full border border-amber-400/50 bg-slate-950/85 px-2.5 py-1 font-medium text-amber-300 shadow-lg backdrop-blur-xl">
                骨骼透视 X-Ray · COM 重心投影已开启
              </span>
            )}
            {compareMode === 'sideBySide' && (
              <span className="rounded-full border border-rose-400/60 bg-rose-950/85 px-2.5 py-1 font-medium text-rose-200 shadow-lg backdrop-blur-xl">
                并排对照：标准滑手 vs 红色幽灵错误
              </span>
            )}
            {compareMode === 'error' && (
              <span className="rounded-full border border-rose-400/60 bg-rose-950/85 px-2.5 py-1 font-medium text-rose-200 shadow-lg backdrop-blur-xl">
                错误动作复现中
              </span>
            )}
          </div>
        )}

        {/* Compact Single-Pointer Camera Control Cluster (WCAG 2.2 SC 2.5.7 Dragging Movements) */}
        <div
          role="group"
          aria-label="单指视角微调控制"
          className="absolute bottom-2 right-2 z-10 flex items-center gap-1 rounded-xl border border-white/12 bg-[#0a101f]/78 p-1 text-slate-200 shadow-lg backdrop-blur-2xl lg:bottom-[68px] lg:left-4 lg:right-auto"
        >
          <button
            type="button"
            onClick={() => triggerNudge({ yaw: -0.22 })}
            aria-label="向左旋转视角"
            title="向左旋转 (←)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ yaw: 0.22 })}
            aria-label="向右旋转视角"
            title="向右旋转 (→)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ pitch: -0.14 })}
            aria-label="抬高俯仰视角"
            title="抬高视角 (↑)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ pitch: 0.14 })}
            aria-label="降低俯仰视角"
            title="降低视角 (↓)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ zoom: -0.45 })}
            aria-label="放大视图"
            title="放大 (+)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ zoom: 0.45 })}
            aria-label="缩小视图"
            title="缩小 (-)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerNudge({ reset: true })}
            aria-label="复位相机视角"
            title="复位视角 (R)"
            className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </WebGLErrorBoundary>
  );
}

export const SnowboardStage = memo(SnowboardStageInner);
export default SnowboardStage;
