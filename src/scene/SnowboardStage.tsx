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

/**
 * High-contrast COM Snow Projection Ring in slope-local coordinates so it never buries
 * underground during steep carving edge angles.
 */
function ComSnowProjectionRing({
  com,
  edgeRollRad,
}: {
  com: { x: number; y: number; z: number };
  edgeRollRad: number;
}) {
  const projectedZ = com.z * Math.cos(edgeRollRad) + com.y * Math.sin(edgeRollRad);
  return (
    <group position={[com.x, 0.012, projectedZ]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.04, 0.052, 24]} />
        <meshBasicMaterial color="#0f172a" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <ringGeometry args={[0.052, 0.088, 24]} />
        <meshBasicMaterial color="#d97706" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0015, 0]}>
        <ringGeometry args={[0.088, 0.104, 24]} />
        <meshBasicMaterial color="#0f172a" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * High-contrast daytime predicted trajectory arc on bright white snow.
 * Kept compact (2.4m) so the downhill travel guide stays cleanly clear of the bottom-left HUD dock.
 * Goofy: heelside-right turns toward +Z (#ea580c), toeside-left turns toward -Z (#059669).
 */
function PredictedTrajectoryArc({
  turnRadiusM,
  turnDirection,
}: {
  turnRadiusM: number | null;
  turnDirection: BiomechSimulationResult['turnDirection'];
}) {
  const { points, underPoints, color } = useMemo(() => {
    const pts: [number, number, number][] = [];
    const under: [number, number, number][] = [];
    const startX = 1.28;
    const arcLen = 2.4;
    const steps = 28;

    if (!turnRadiusM || turnDirection === 'straight') {
      for (let i = 0; i <= steps; i++) {
        const x = startX + (i / steps) * arcLen;
        pts.push([x, 0.02, 0]);
        under.push([x, 0.015, 0]);
      }
      return { points: pts, underPoints: under, color: '#0369a1' };
    }

    const r = Math.max(2.5, Math.min(28, turnRadiusM));
    const zSign = turnDirection === 'heelside-right' ? 1 : -1;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * arcLen;
      const theta = s / r;
      const x = startX + r * Math.sin(theta);
      const z = zSign * r * (1 - Math.cos(theta));
      pts.push([x, 0.02, z]);
      under.push([x, 0.015, z]);
    }
    return {
      points: pts,
      underPoints: under,
      color: turnDirection === 'heelside-right' ? '#ea580c' : '#059669',
    };
  }, [turnRadiusM, turnDirection]);

  return (
    <group>
      <Line
        points={underPoints}
        color="#0f172a"
        lineWidth={5.0}
        transparent
        opacity={0.34}
        toneMapped={false}
      />
      <Line
        points={points}
        color={color}
        lineWidth={3.2}
        dashed
        dashSize={0.2}
        gapSize={0.09}
        toneMapped={false}
      />
    </group>
  );
}

/**
 * Sleek Lead Foot (+X) directional arrow on the snow ahead of the snowboard nose.
 */
function LeadFootArrow() {
  return (
    <group position={[1.04, 0.022, 0]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}>
        <cylinderGeometry args={[0.012, 0.012, 0.22, 14]} />
        <meshPhysicalMaterial
          color="#0284c7"
          emissive="#0ea5e9"
          emissiveIntensity={0.32}
          roughness={0.22}
          clearcoat={0.6}
        />
      </mesh>
      <mesh position={[0.155, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.04, 0.1, 16]} />
        <meshPhysicalMaterial
          color="#0284c7"
          emissive="#38bdf8"
          emissiveIntensity={0.42}
          roughness={0.2}
          clearcoat={0.6}
        />
      </mesh>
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

            {/* Soft grounded contact shadow beneath the snowboard & rider */}
            <ContactShadows
              position={[0, 0.002, 0]}
              opacity={0.38}
              scale={isSideBySide ? 6.4 : 3.4}
              blur={2.2}
              near={0.025}
              far={2.2}
              resolution={256}
              frames={Infinity}
              color="#1e3a5f"
            />

            {/* Standard Reference Rider — kept stably mounted across sideBySide toggles */}
            <group position={[0, 0, isSideBySide ? -SIDE_BY_SIDE_OFFSET_Z : 0]}>
              <PredictedTrajectoryArc
                turnRadiusM={simulation.turnRadiusM}
                turnDirection={simulation.turnDirection}
              />
              <LeadFootArrow />
              <ComSnowProjectionRing
                com={simulation.skeleton.com}
                edgeRollRad={edgeRollRad}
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
          className="absolute bottom-2 right-2 z-10 flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/80 p-1 text-slate-200 shadow-lg backdrop-blur-xl lg:bottom-[110px] lg:left-4 lg:right-auto"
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
