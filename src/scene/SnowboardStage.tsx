import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type {
  BiomechControlParams,
  BiomechSimulationResult,
  CompareMode,
} from '@/domain/types';
import type { CameraPreset } from '@/state/useAppStore';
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
  onCameraPresetChange?: (preset: CameraPreset) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, [number, number, number]> = {
  threeQuarter: [2.35, 1.75, -2.7],
  frontNose: [3.25, 1.25, 0.0],
  rearTail: [-3.25, 1.25, 0.0],
  topDown: [0.01, 4.4, -0.01],
  sideToe: [0, 1.35, -3.35],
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
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-xl border border-slate-700/60 bg-[#0f172a] p-6 text-center">
          <div className="text-sm font-semibold text-sky-300">
            3D WebGL 视口已降级为安全遥测模式
          </div>
          <p className="max-w-md text-xs text-slate-300">
            当前环境未能初始化 WebGL 上下文，但生物力学计算引擎与所有教学/诊断/迁移模块均正常运行。
          </p>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-700/60 bg-[#131d31] px-3 py-2">
              <div className="text-slate-400">板刃</div>
              <div className="font-semibold text-slate-100">{simulation.activeEdge}</div>
            </div>
            <div className="rounded-lg border border-slate-700/60 bg-[#131d31] px-3 py-2">
              <div className="text-slate-400">前后脚</div>
              <div className="font-semibold text-sky-300">
                {simulation.frontFootPressurePct}/{simulation.rearFootPressurePct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-700/60 bg-[#131d31] px-3 py-2">
              <div className="text-slate-400">卡刃风险</div>
              <div className="font-semibold text-rose-300">{simulation.catchEdgeRisk}%</div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function CameraRig({
  preset,
  isSideBySide,
  nudge,
}: {
  preset: CameraPreset;
  isSideBySide: boolean;
  nudge: { yaw: number; pitch: number; seq: number };
}) {
  const { camera, invalidate } = useThree();

  useEffect(() => {
    const [x, y, z] = CAMERA_PRESETS[preset];
    const distScale = isSideBySide ? 1.24 : 1;
    camera.position.set(x * distScale, y * distScale, z * distScale);
    camera.lookAt(0, 0.85, 0);
    invalidate();
  }, [camera, preset, isSideBySide, invalidate]);

  useEffect(() => {
    if (nudge.seq === 0) return;
    const offset = camera.position.clone().sub(new THREE.Vector3(0, 0.85, 0));
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += nudge.yaw;
    spherical.phi = Math.max(0.2, Math.min(Math.PI * 0.48, spherical.phi + nudge.pitch));
    offset.setFromSpherical(spherical);
    camera.position.copy(offset.add(new THREE.Vector3(0, 0.85, 0)));
    camera.lookAt(0, 0.85, 0);
    invalidate();
  }, [camera, nudge, invalidate]);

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
 * Fall-line directional chevrons on the snow slope pointing downhill (+X when boardHeadingDeg = 0).
 */
function FallLineChevrons({ headingDeg }: { headingDeg: number }) {
  const headingRad = degToRad(headingDeg);
  const positions = [-2.2, 2.2, 3.6];
  return (
    <group rotation={[0, headingRad, 0]}>
      {positions.map((x) => (
        <group key={x} position={[x, 0.008, 0]}>
          <Line
            points={[
              [-0.18, 0, -0.26],
              [0.18, 0, 0],
              [-0.18, 0, 0.26],
            ]}
            color="#334155"
            lineWidth={2}
          />
        </group>
      ))}
    </group>
  );
}

/**
 * Real-time predicted trajectory arc on the snow surface computed from turnRadiusM & turnDirection.
 * Goofy: heelside-right turns toward +Z, toeside-left turns toward -Z.
 */
function PredictedTrajectoryArc({
  turnRadiusM,
  turnDirection,
}: {
  turnRadiusM: number | null;
  turnDirection: BiomechSimulationResult['turnDirection'];
}) {
  const { points, color } = useMemo(() => {
    const pts: [number, number, number][] = [];
    const arcLen = 3.2;
    const steps = 28;

    if (!turnRadiusM || turnDirection === 'straight') {
      for (let i = 0; i <= steps; i++) {
        const x = 0.78 + (i / steps) * arcLen;
        pts.push([x, 0.014, 0]);
      }
      return { points: pts, color: '#38bdf8' };
    }

    const r = Math.max(2.5, Math.min(28, turnRadiusM));
    const zSign = turnDirection === 'heelside-right' ? 1 : -1;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * arcLen;
      const theta = s / r;
      const x = 0.78 + r * Math.sin(theta);
      const z = zSign * r * (1 - Math.cos(theta));
      pts.push([x, 0.014, z]);
    }
    return {
      points: pts,
      color: turnDirection === 'heelside-right' ? '#f97316' : '#10b981',
    };
  }, [turnRadiusM, turnDirection]);

  return <Line points={points} color={color} lineWidth={2.6} dashed dashSize={0.18} gapSize={0.1} />;
}

/**
 * Clear Lead Foot (+X) directional arrow mounted on the snow ahead of the nose.
 */
function LeadFootArrow() {
  return (
    <group position={[1.08, 0.02, 0]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}>
        <cylinderGeometry args={[0.014, 0.014, 0.28, 10]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.7} />
      </mesh>
      <mesh position={[0.18, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.048, 0.12, 12]} />
        <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0.85} />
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
        className="relative h-full w-full overflow-hidden rounded-xl border border-slate-700/60 bg-[#070b14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        <Canvas
          frameloop="demand"
          shadows
          dpr={[1, 2]}
          camera={{ position: CAMERA_PRESETS.threeQuarter, fov: 42 }}
        >
          <color attach="background" args={['#070b14']} />
          <fog attach="fog" args={['#070b14', 10, 26]} />

          {/* Alpine Studio Lighting */}
          <hemisphereLight args={['#bae6fd', '#1e293b', 0.78]} />
          <directionalLight
            position={[4.5, 7.5, -4.5]}
            intensity={1.35}
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <directionalLight position={[-4, 3.5, 4]} intensity={0.45} color="#38bdf8" />

          <CameraRig preset={cameraPreset} isSideBySide={isSideBySide} nudge={nudge} />
          <SceneInvalidator
            deps={[
              params,
              simulation,
              errorParams,
              errorSimulation,
              showSkeletonOverlay,
              cameraPreset,
              compareMode,
            ]}
          />
          <OrbitControls target={[0, 0.85, 0]} enableDamping dampingFactor={0.08} />

          {/* Tilted Snow Slope Plane */}
          <group rotation={[0, 0, -slopePitchRad]}>
            <Grid
              args={[18, 18]}
              cellSize={0.5}
              cellColor="#1e293b"
              sectionSize={2}
              sectionColor="#334155"
              fadeDistance={16}
              fadeStrength={1.2}
              position={[0, 0, 0]}
            />
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
              <planeGeometry args={[24, 24]} />
              <meshStandardMaterial color="#0b1222" roughness={0.92} />
            </mesh>

            {/* Fall-line chevrons */}
            <FallLineChevrons headingDeg={params.boardHeadingDeg} />

            {isSideBySide && errorSimulation ? (
              <>
                {/* Standard Reference Rider (Left lane, z = -0.68) */}
                <group position={[0, 0, -0.68]}>
                  <PredictedTrajectoryArc
                    turnRadiusM={simulation.turnRadiusM}
                    turnDirection={simulation.turnDirection}
                  />
                  <LeadFootArrow />
                  <group rotation={[edgeRollRad, 0, 0]}>
                    <SnowboardMesh
                      activeEdge={simulation.activeEdge}
                      frontFootPressurePct={simulation.frontFootPressurePct}
                      rearFootPressurePct={simulation.rearFootPressurePct}
                      torsionalTwistDeg={params.torsionalTwistDeg}
                    />
                    <GoofyRiderRig
                      pose={simulation.skeleton}
                      showSkeletonOverlay={showSkeletonOverlay}
                    />
                  </group>
                </group>

                {/* Crimson Ghost Error Rider (Right lane, z = +0.68) */}
                <group position={[0, 0, 0.68]}>
                  <group rotation={[errorEdgeRollRad, 0, 0]}>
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
              </>
            ) : (
              <group>
                <PredictedTrajectoryArc
                  turnRadiusM={simulation.turnRadiusM}
                  turnDirection={simulation.turnDirection}
                />
                <LeadFootArrow />
                <group rotation={[edgeRollRad, 0, 0]}>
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
            )}
          </group>
        </Canvas>

        {/* Alpine Telemetry HUD Pills */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5 text-[11px]">
          <span className="rounded-md border border-sky-500/40 bg-[#0f172a]/80 px-2 py-0.5 font-medium text-sky-300 backdrop-blur-md">
            Goofy · 右脚在前 (+X)
          </span>
          <span className="rounded-md border border-emerald-500/40 bg-[#0f172a]/80 px-2 py-0.5 text-emerald-300 backdrop-blur-md">
            前刃 (-Z)
          </span>
          <span className="rounded-md border border-orange-500/40 bg-[#0f172a]/80 px-2 py-0.5 text-orange-300 backdrop-blur-md">
            后刃 (+Z)
          </span>
          <span className="rounded-md border border-yellow-500/40 bg-[#0f172a]/80 px-2 py-0.5 text-yellow-300 backdrop-blur-md">
            COM 重心投影
          </span>
          {compareMode === 'sideBySide' && (
            <span className="rounded-md border border-rose-500/50 bg-rose-950/80 px-2 py-0.5 font-medium text-rose-200 backdrop-blur-md">
              并排对照：标准 vs 红色幽灵错误
            </span>
          )}
          {compareMode === 'error' && (
            <span className="rounded-md border border-rose-500/50 bg-rose-950/80 px-2 py-0.5 font-medium text-rose-200 backdrop-blur-md">
              错误动作复现中
            </span>
          )}
        </div>

        {/* Bottom-right slope/speed micro readout */}
        <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-2 rounded-md border border-slate-700/60 bg-[#0f172a]/80 px-2.5 py-1 text-[11px] text-slate-300 tabular-nums backdrop-blur-md">
          <span>坡度 {params.slopeAngleDeg}°</span>
          <span className="text-slate-600">|</span>
          <span>刃角 {params.edgeAngleDeg > 0 ? `+${params.edgeAngleDeg}` : params.edgeAngleDeg}°</span>
          <span className="text-slate-600">|</span>
          <span>拧板 {params.torsionalTwistDeg > 0 ? `+${params.torsionalTwistDeg}` : params.torsionalTwistDeg}°</span>
        </div>
      </div>
    </WebGLErrorBoundary>
  );
}

export default SnowboardStage;
