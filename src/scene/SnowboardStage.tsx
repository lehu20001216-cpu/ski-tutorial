import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type {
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

const PRESET_HOTKEYS: CameraPreset[] = [
  'threeQuarter',
  'sideToe',
  'frontNose',
  'rearTail',
  'topDown',
];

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
              <div className="text-slate-500">板刃</div>
              <div className="font-semibold text-slate-900">{simulation.activeEdge}</div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-white/80 px-3 py-2">
              <div className="text-slate-500">前后脚</div>
              <div className="font-semibold text-sky-700">
                {simulation.frontFootPressurePct}/{simulation.rearFootPressurePct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-white/80 px-3 py-2">
              <div className="text-slate-500">卡刃风险</div>
              <div className="font-semibold text-rose-600">{simulation.catchEdgeRisk}%</div>
            </div>
          </div>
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

function CameraRig({
  preset,
  isSideBySide,
  drawerOffsetPx,
  nudge,
}: {
  preset: CameraPreset;
  isSideBySide: boolean;
  drawerOffsetPx: number;
  nudge: { yaw: number; pitch: number; seq: number };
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
    const distScale = isSideBySide ? 1.24 : 1;
    camera.position.set(x * distScale, y * distScale, z * distScale);
    if (controls?.target) {
      controls.target.set(0, 0.85, 0);
      controls.update();
    } else {
      camera.lookAt(0, 0.85, 0);
    }
    invalidate();
  }, [camera, controls, preset, isSideBySide, invalidate]);

  useEffect(() => {
    if (nudge.seq === 0) return;
    const offset = camera.position.clone().sub(new THREE.Vector3(0, 0.85, 0));
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += nudge.yaw;
    spherical.phi = Math.max(0.2, Math.min(Math.PI * 0.48, spherical.phi + nudge.pitch));
    offset.setFromSpherical(spherical);
    camera.position.copy(offset.add(new THREE.Vector3(0, 0.85, 0)));
    if (controls?.target) {
      controls.target.set(0, 0.85, 0);
      controls.update();
    } else {
      camera.lookAt(0, 0.85, 0);
    }
    invalidate();
  }, [camera, controls, nudge, invalidate]);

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
 * Fall-line directional chevrons on the bright snow slope pointing straight downhill (+X).
 */
function FallLineChevrons({ headingDeg }: { headingDeg: number }) {
  const headingRad = degToRad(headingDeg);
  const positions = [-2.4, 2.2, 3.8, 5.4];
  const chevronPts: [number, number, number][] = [
    [-0.2, 0, -0.32],
    [0.2, 0, 0],
    [-0.2, 0, 0.32],
  ];
  return (
    <group rotation={[0, headingRad, 0]}>
      {positions.map((x) => (
        <group key={x} position={[x, 0.014, 0]}>
          <Line
            points={chevronPts}
            position={[0, -0.002, 0]}
            color="#0f172a"
            lineWidth={5.2}
            transparent
            opacity={0.42}
            toneMapped={false}
          />
          <Line
            points={chevronPts}
            color="#1d4ed8"
            lineWidth={3.2}
            transparent
            opacity={0.88}
            toneMapped={false}
          />
        </group>
      ))}
    </group>
  );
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
    const startX = 1.34;
    const arcLen = 3.6;
    const steps = 32;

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
      {/* Subtle dark contrast bed so the vivid trajectory ribbon pops cleanly on bright snow */}
      <Line
        points={underPoints}
        color="#0f172a"
        lineWidth={5.2}
        transparent
        opacity={0.38}
        toneMapped={false}
      />
      <Line
        points={points}
        color={color}
        lineWidth={3.4}
        dashed
        dashSize={0.22}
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
    <group position={[1.06, 0.022, 0]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}>
        <cylinderGeometry args={[0.013, 0.013, 0.26, 14]} />
        <meshPhysicalMaterial
          color="#0284c7"
          emissive="#0ea5e9"
          emissiveIntensity={0.35}
          roughness={0.22}
          clearcoat={0.6}
        />
      </mesh>
      <mesh position={[0.175, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.044, 0.115, 16]} />
        <meshPhysicalMaterial
          color="#0284c7"
          emissive="#38bdf8"
          emissiveIntensity={0.45}
          roughness={0.2}
          clearcoat={0.6}
        />
      </mesh>
    </group>
  );
}

export function SnowboardStage({
  params,
  simulation,
  errorParams,
  errorSimulation,
  showSkeletonOverlay,
  cameraPreset,
  compareMode,
  drawerOffsetPx = 0,
  onCameraPresetChange,
}: SnowboardStageProps) {
  const edgeRollRad = degToRad(params.edgeAngleDeg);
  const slopePitchRad = degToRad(params.slopeAngleDeg);
  const errorEdgeRollRad = degToRad((errorParams ?? params).edgeAngleDeg);
  const [nudge, setNudge] = useState({ yaw: 0, pitch: 0, seq: 0 });

  const isSideBySide = compareMode === 'sideBySide' && Boolean(errorSimulation);
  const isSingleError = compareMode === 'error';

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key >= '1' && e.key <= '5' && onCameraPresetChange) {
        const idx = Number(e.key) - 1;
        onCameraPresetChange(PRESET_HOTKEYS[idx]);
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft') {
        setNudge((prev) => ({ yaw: -0.18, pitch: 0, seq: prev.seq + 1 }));
        e.preventDefault();
      } else if (e.key === 'ArrowRight') {
        setNudge((prev) => ({ yaw: 0.18, pitch: 0, seq: prev.seq + 1 }));
        e.preventDefault();
      } else if (e.key === 'ArrowUp') {
        setNudge((prev) => ({ yaw: 0, pitch: -0.12, seq: prev.seq + 1 }));
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        setNudge((prev) => ({ yaw: 0, pitch: 0.12, seq: prev.seq + 1 }));
        e.preventDefault();
      }
    },
    [onCameraPresetChange],
  );

  return (
    <WebGLErrorBoundary simulation={simulation}>
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        role="region"
        aria-label="3D 单板滑雪生物力学交互视口。支持鼠标拖拽旋转、滚轮缩放，以及数字键 1 至 5 切换相机视角。"
        className="relative h-full w-full overflow-hidden bg-[#cfe8ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <Canvas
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
              opacity={0.35}
              scale={isSideBySide ? 5.2 : 3.4}
              blur={2.2}
              near={0.025}
              far={2.2}
              resolution={256}
              frames={Infinity}
              color="#1e3a5f"
            />

            {/* Fall-line chevrons */}
            <FallLineChevrons headingDeg={params.boardHeadingDeg} />

            {/* Standard Reference Rider — kept stably mounted across sideBySide toggles */}
            <group position={[0, 0, isSideBySide ? -0.68 : 0]}>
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

            {/* Crimson Ghost Error Rider (Right lane, z = +0.68) */}
            {isSideBySide && errorSimulation && (
              <group position={[0, 0, 0.68]}>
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
              <span className="rounded-full border border-amber-400/50 bg-slate-950/80 px-2.5 py-1 font-medium text-amber-300 shadow-lg backdrop-blur-xl">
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
      </div>
    </WebGLErrorBoundary>
  );
}

export default SnowboardStage;
