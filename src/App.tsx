import { Suspense, lazy, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Eye,
  Mountain,
  Sliders,
} from 'lucide-react';
import { evaluateBiomechanics } from '@/domain/biomechanicsEngine';
import { getSkillById } from '@/domain/casiGoofyCurriculum';
import { diagnoseFaults } from '@/domain/faultCatalog';
import { evaluateSkillTransfer } from '@/domain/transferEvaluation';
import type { AppModuleId } from '@/domain/types';
import { BiomechLabPanel } from '@/features/biomechLab/BiomechLabPanel';
import { CurriculumPanel } from '@/features/curriculum/CurriculumPanel';
import { DiagnosticsPanel } from '@/features/diagnostics/DiagnosticsPanel';
import { Lesson3DPanel } from '@/features/lesson3d/Lesson3DPanel';
import { TransferPanel } from '@/features/transfer/TransferPanel';
import {
  type CameraPreset,
  computeSynchronizedErrorParams,
  useAppStore,
} from '@/state/useAppStore';

const SnowboardStage = lazy(() => import('@/scene/SnowboardStage'));

const NAV_MODULES: {
  id: AppModuleId;
  label: string;
  shortLabel: string;
  icon: typeof BookOpen;
}[] = [
  { id: 'curriculum', label: '1. CASI 技能树', shortLabel: '技能树', icon: BookOpen },
  { id: 'lesson3d', label: '2. 3D 示教', shortLabel: '3D示教', icon: Eye },
  { id: 'biomechLab', label: '3. 生物力学实验室', shortLabel: '实验室', icon: Sliders },
  { id: 'diagnostics', label: '4. 动作诊断纠错', shortLabel: '诊断', icon: AlertTriangle },
  { id: 'transfer', label: '5. 雪场技能迁移', shortLabel: '雪场', icon: Mountain },
];

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'threeQuarter', label: '3/4 视角' },
  { id: 'sideToe', label: '前刃正视' },
  { id: 'frontNose', label: '板头视角' },
  { id: 'rearTail', label: '板尾视角' },
  { id: 'topDown', label: '俯视轨迹' },
];

export function App() {
  const activeModule = useAppStore((s) => s.activeModule);
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const params = useAppStore((s) => s.params);
  const compareMode = useAppStore((s) => s.compareMode);
  const showSkeletonOverlay = useAppStore((s) => s.showSkeletonOverlay);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const logs = useAppStore((s) => s.logs);
  const cognitiveCompletedIds = useAppStore((s) => s.cognitiveCompletedIds);

  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const setCameraPreset = useAppStore((s) => s.setCameraPreset);
  const setShowSkeletonOverlay = useAppStore((s) => s.setShowSkeletonOverlay);
  const setCompareMode = useAppStore((s) => s.setCompareMode);

  // Mobile on-snow battery saver: default-collapse 3D viewport when in M5 (transfer)
  const [mobileTransferStageOpen, setMobileTransferStageOpen] = useState(false);

  const skill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);

  const activeParams = useMemo(() => {
    if (compareMode === 'error') {
      return skill.commonErrorParams;
    }
    return params;
  }, [compareMode, params, skill]);

  const simulation = useMemo(
    () => evaluateBiomechanics(activeParams),
    [activeParams],
  );

  const errorParams = useMemo(() => {
    if (compareMode !== 'sideBySide') return undefined;
    return computeSynchronizedErrorParams(skill.id, params);
  }, [compareMode, skill.id, params]);

  const errorSimulation = useMemo(
    () => (errorParams ? evaluateBiomechanics(errorParams) : undefined),
    [errorParams],
  );

  const liveFaults = useMemo(
    () => diagnoseFaults(activeParams, simulation),
    [activeParams, simulation],
  );

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const transferSummaries = useMemo(
    () => evaluateSkillTransfer(logs, cognitiveCompletedIds, todayIso),
    [logs, cognitiveCompletedIds, todayIso],
  );

  const collapseStageOnMobile =
    activeModule === 'transfer' && !mobileTransferStageOpen;

  const liveAnnouncement = useMemo(() => {
    const edgeText =
      simulation.activeEdge === 'heel'
        ? '后刃右转'
        : simulation.activeEdge === 'toe'
          ? '前刃左转'
          : '平放雪板';
    const faultText =
      liveFaults.length > 0
        ? `检测到 ${liveFaults.length} 项动作预警：${liveFaults.map((f) => f.titleZh).join('、')}`
        : '姿态稳定无高危错误';
    return `${edgeText}，前脚压力 ${simulation.frontFootPressurePct}%，卡刃风险 ${simulation.catchEdgeRisk}%。${faultText}`;
  }, [simulation, liveFaults]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#070b14] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Screen-reader live telemetry announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top Studio Header */}
      <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-700/60 bg-[#0f172a]/90 px-3 py-2.5 backdrop-blur-md sm:px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
            <h1 className="truncate text-sm font-semibold tracking-tight text-slate-100 sm:text-base">
              Alpine Precision Telemetry Studio
            </h1>
            <span className="hidden rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 sm:inline-block">
              CASI QuickRide · Goofy
            </span>
          </div>
          <p className="truncate text-[11px] text-slate-300">
            右脚在前 (+X) · 生物力学遥测与真实雪场技能迁移系统
          </p>
        </div>

        {/* Desktop / Tablet Navigation */}
        <nav
          aria-label="主功能导航"
          className="hidden flex-wrap gap-1.5 md:flex"
        >
          {NAV_MODULES.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveModule(m.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  active
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'border border-slate-700/60 bg-[#131d31] text-slate-200 hover:border-slate-500 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {m.label}
                {m.id === 'diagnostics' && liveFaults.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-rose-500/25 text-rose-200'
                    }`}
                  >
                    {liveFaults.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Split Workspace (Desktop 12-col: 7 cols 3D + Telemetry, 5 cols Feature Inspector) */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 pb-20 sm:p-4 md:pb-4 lg:grid-cols-12">
        {/* Left / Center 3D Viewport + Telemetry Strip */}
        <section
          aria-label="3D 生物力学视口与实时遥测"
          className="flex min-h-0 flex-col gap-2.5 lg:col-span-7"
        >
          {/* Mobile Battery-Saver Toggle in M5 (Transfer) */}
          {activeModule === 'transfer' && (
            <button
              type="button"
              onClick={() => setMobileTransferStageOpen((v) => !v)}
              aria-expanded={mobileTransferStageOpen}
              className="flex w-full items-center justify-between rounded-xl border border-slate-700/60 bg-[#131d31] px-3 py-2 text-xs font-medium text-sky-300 md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <span>
                {mobileTransferStageOpen
                  ? '收起 3D 视口（雪场省电模式）'
                  : '展开 3D 视口（当前为雪场省电折叠）'}
              </span>
              {mobileTransferStageOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          )}

          <div
            className={`${
              collapseStageOnMobile ? 'hidden md:flex' : 'flex'
            } min-h-0 flex-1 flex-col gap-2.5`}
          >
            {/* Camera Preset & Quick Overlay Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap gap-1"
                role="group"
                aria-label="3D 相机视角预设"
              >
                {CAMERA_OPTIONS.map((c) => {
                  const active = cameraPreset === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCameraPreset(c.id)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        active
                          ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700/60 bg-[#0f172a] text-slate-300 hover:border-slate-500 hover:text-slate-100'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={showSkeletonOverlay}
                  onClick={() => setShowSkeletonOverlay(!showSkeletonOverlay)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    showSkeletonOverlay
                      ? 'border-yellow-400/50 bg-yellow-500/15 text-yellow-200'
                      : 'border-slate-700/60 bg-[#0f172a] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  骨骼/COM：{showSkeletonOverlay ? '开' : '关'}
                </button>
                <button
                  type="button"
                  aria-pressed={compareMode !== 'standard'}
                  onClick={() =>
                    setCompareMode(
                      compareMode === 'standard'
                        ? 'sideBySide'
                        : compareMode === 'sideBySide'
                          ? 'error'
                          : 'standard',
                    )
                  }
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    compareMode !== 'standard'
                      ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                      : 'border-slate-700/60 bg-[#0f172a] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {compareMode === 'standard'
                    ? '对照：标准示范'
                    : compareMode === 'sideBySide'
                      ? '对照：同屏并排'
                      : '对照：错误示范'}
                </button>
              </div>
            </div>

            {/* Lazy-loaded 3D Viewport */}
            <div className="h-[300px] min-h-[260px] flex-1 sm:h-[360px] lg:h-auto">
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center rounded-xl border border-slate-700/60 bg-[#0f172a] text-xs text-slate-300">
                    正在初始化 3D 生物力学渲染引擎…
                  </div>
                }
              >
                <SnowboardStage
                  params={activeParams}
                  simulation={simulation}
                  errorParams={errorParams}
                  errorSimulation={errorSimulation}
                  showSkeletonOverlay={showSkeletonOverlay}
                  cameraPreset={cameraPreset}
                  compareMode={compareMode}
                  onCameraPresetChange={setCameraPreset}
                />
              </Suspense>
            </div>

            {/* Live Biomechanics Telemetry Strip */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <MetricCard
                label="当前板刃"
                value={
                  simulation.activeEdge === 'heel'
                    ? '后刃（右转）'
                    : simulation.activeEdge === 'toe'
                      ? '前刃（左转）'
                      : '平放雪板'
                }
                accent={
                  simulation.activeEdge === 'heel'
                    ? 'text-orange-300'
                    : simulation.activeEdge === 'toe'
                      ? 'text-emerald-300'
                      : 'text-sky-300'
                }
              />
              <MetricCard
                label="前后脚压力（右/左）"
                value={`${simulation.frontFootPressurePct}% / ${simulation.rearFootPressurePct}%`}
                accent="text-sky-300"
              />
              <MetricCard
                label="抓地 / 平衡分"
                value={`${simulation.edgeGripScore} / ${simulation.balanceScore}`}
              />
              <MetricCard
                label="卡刃风险"
                value={`${simulation.catchEdgeRisk}%`}
                danger={simulation.catchEdgeRisk >= 60}
              />
              <MetricCard
                label="预计转弯半径"
                value={simulation.turnRadiusM ? `${simulation.turnRadiusM} m` : '直滑'}
              />
            </div>
          </div>
        </section>

        {/* Right Scrollable Feature Inspector (5 cols on desktop) */}
        <aside
          aria-label="模块控制与教学面板"
          className="alpine-scroll flex min-h-0 flex-col rounded-xl border border-slate-700/60 bg-[#0f172a]/90 p-3.5 sm:p-4 lg:col-span-5 lg:overflow-y-auto"
        >
          {activeModule === 'curriculum' && (
            <CurriculumPanel transferSummaries={transferSummaries} />
          )}
          {activeModule === 'lesson3d' && <Lesson3DPanel />}
          {activeModule === 'biomechLab' && (
            <BiomechLabPanel
              activeParams={activeParams}
              simulation={simulation}
            />
          )}
          {activeModule === 'diagnostics' && (
            <DiagnosticsPanel liveFaults={liveFaults} />
          )}
          {activeModule === 'transfer' && (
            <TransferPanel
              transferSummaries={transferSummaries}
              todayIso={todayIso}
            />
          )}
        </aside>
      </main>

      {/* Mobile Compact Bottom Tab Navigation (< 768px) */}
      <nav
        aria-label="移动端模块切换"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-700/70 bg-[#0f172a]/95 px-1 py-1.5 backdrop-blur-md md:hidden"
      >
        {NAV_MODULES.map((m) => {
          const Icon = m.icon;
          const active = activeModule === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveModule(m.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                active ? 'bg-sky-500/20 text-sky-300' : 'text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{m.shortLabel}</span>
              {m.id === 'diagnostics' && liveFaults.length > 0 && (
                <span className="absolute right-1.5 top-0.5 h-2 w-2 rounded-full bg-rose-500" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function MetricCard({
  label,
  value,
  danger = false,
  accent,
}: {
  label: string;
  value: string;
  danger?: boolean;
  accent?: string;
}) {
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 ${
        danger
          ? 'border-rose-500/70 bg-rose-950/35'
          : 'border-slate-700/60 bg-[#131d31]'
      }`}
    >
      <div className="truncate text-[11px] text-slate-300">{label}</div>
      <div
        className={`mt-0.5 text-xs font-semibold tabular-nums ${
          danger ? 'text-rose-300' : accent ?? 'text-slate-100'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
