import { useEffect } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import type {
  BiomechControlParams,
  BiomechSimulationResult,
} from '@/domain/types';
import type { CameraPreset } from '@/state/useAppStore';
import { GoofyRiderRig } from './GoofyRiderRig';
import { SnowboardMesh } from './SnowboardMesh';

interface SnowboardStageProps {
  params: BiomechControlParams;
  simulation: BiomechSimulationResult;
  showSkeletonOverlay: boolean;
  cameraPreset: CameraPreset;
  isErrorDemo: boolean;
}

const CAMERA_PRESETS: Record<CameraPreset, [number, number, number]> = {
  threeQuarter: [2.2, 1.7, -2.6],
  frontNose: [3.2, 1.2, 0.0],
  rearTail: [-3.2, 1.2, 0.0],
  topDown: [0.01, 4.2, -0.01],
  sideToe: [0, 1.3, -3.2],
};

function CameraRig({ preset }: { preset: CameraPreset }) {
  const { camera } = useThree();
  useEffect(() => {
    const [x, y, z] = CAMERA_PRESETS[preset];
    camera.position.set(x, y, z);
    camera.lookAt(0, 0.85, 0);
  }, [camera, preset]);
  return null;
}

export function SnowboardStage({
  params,
  simulation,
  showSkeletonOverlay,
  cameraPreset,
  isErrorDemo,
}: SnowboardStageProps) {
  const edgeRollRad = (params.edgeAngleDeg * Math.PI) / 180;
  const slopePitchRad = (params.slopeAngleDeg * Math.PI) / 180;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <Canvas
        shadows
        camera={{ position: CAMERA_PRESETS.threeQuarter, fov: 42 }}
      >
        <color attach="background" args={['#090f1d']} />
        <ambientLight intensity={0.6} />
        <directionalLight
          position={[4, 7, -4]}
          intensity={1.3}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />

        <CameraRig preset={cameraPreset} />
        <OrbitControls target={[0, 0.85, 0]} enableDamping />

        {/* Tilted Snow Slope Plane */}
        <group rotation={[0, 0, -slopePitchRad]}>
          <Grid
            args={[14, 14]}
            cellSize={0.5}
            cellColor="#1e293b"
            sectionSize={2}
            sectionColor="#334155"
            position={[0, 0, 0]}
          />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
            <planeGeometry args={[16, 16]} />
            <meshStandardMaterial color="#0f172a" roughness={0.9} />
          </mesh>

          {/* Board + Rider Assembly rotated by board edge angle around +X (Nose axis) */}
          <group rotation={[edgeRollRad, 0, 0]}>
            <SnowboardMesh
              activeEdge={simulation.activeEdge}
              frontFootPressurePct={simulation.frontFootPressurePct}
              rearFootPressurePct={simulation.rearFootPressurePct}
            />
            <GoofyRiderRig
              pose={simulation.skeleton}
              showSkeletonOverlay={showSkeletonOverlay}
              isErrorDemo={isErrorDemo}
            />
          </group>
        </group>
      </Canvas>

      {/* Minimal HUD Legend */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded bg-slate-900/85 px-2 py-1 text-sky-300 border border-slate-700">
          Goofy 站姿：右脚在前（蓝标板头 +X）
        </span>
        <span className="rounded bg-slate-900/85 px-2 py-1 text-emerald-300 border border-slate-700">
          绿边 = 前刃(-Z)
        </span>
        <span className="rounded bg-slate-900/85 px-2 py-1 text-orange-300 border border-slate-700">
          橙边 = 后刃(+Z)
        </span>
        <span className="rounded bg-slate-900/85 px-2 py-1 text-yellow-300 border border-slate-700">
          黄线 = 重心投影(COM)
        </span>
      </div>
    </div>
  );
}
