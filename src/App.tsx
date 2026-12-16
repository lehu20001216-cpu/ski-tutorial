import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bone,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Columns2,
  Eye,
  Mountain,
  PanelRightClose,
  PanelRightOpen,
  Sliders,
  X,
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
  { id: 'curriculum', label: '1. 课程', shortLabel: '课程', icon: BookOpen },
  { id: 'lesson3d', label: '2. 3D示教', shortLabel: '3D示教', icon: Eye },
  { id: 'biomechLab', label: '3. 实验室', shortLabel: '实验室', icon: Sliders },
  { id: 'diagnostics', label: '4. 诊断', shortLabel: '诊断', icon: AlertTriangle },
  { id: 'transfer', label: '5. 雪场迁移', shortLabel: '雪场', icon: Mountain },
];

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'threeQuarter', label: '3/4视角' },
  { id: 'sideToe', label: '前刃正视' },
  { id: 'frontNose', label: '板头' },
  { id: 'rearTail', label: '板尾' },
  { id: 'topDown', label: '俯视' },
];

export function App() {
  const activeModule = useAppStore((s) => s.activeModule);
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const params = useAppStore((s) => s.params);
  const previewErrorParams = useAppStore((s) => s.previewErrorParams);
  const compareMode = useAppStore((s) => s.compareMode);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const showSkeletonOverlay = useAppStore((s) => s.showSkeletonOverlay);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraResetSeq = useAppStore((s) => s.cameraResetSeq);
  const logs = useAppStore((s) => s.logs);
  const cognitiveCompletedIds = useAppStore((s) => s.cognitiveCompletedIds);
  const storageError = useAppStore((s) => s.storageError);

  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const setCameraPreset = useAppStore((s) => s.setCameraPreset);
  const setShowSkeletonOverlay = useAppStore((s) => s.setShowSkeletonOverlay);
  const setCompareMode = useAppStore((s) => s.setCompareMode);
  const dismissStorageError = useAppStore((s) => s.dismissStorageError);

  // Desktop Focus Mode: collapse right inspector drawer to admire full-screen 3D ski resort
  const [drawerOpen, setDrawerOpen] = useState(true);
  // Mobile on-snow battery saver: default-collapse 3D viewport when in M5 (transfer)
  const [mobileTransferStageOpen, setMobileTransferStageOpen] = useState(false);

  const skill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);

  const activeParams = useMemo(() => {
    if (compareMode === 'error') {
      return previewErrorParams ?? computeSynchronizedErrorParams(skill.id, params);
    }
    return params;
  }, [compareMode, params, previewErrorParams, skill.id]);

  const simulation = useMemo(
    () => evaluateBiomechanics(activeParams),
    [activeParams],
  );

  const errorParams = useMemo(() => {
    if (compareMode !== 'sideBySide') return undefined;
    return previewErrorParams ?? computeSynchronizedErrorParams(skill.id, params);
  }, [compareMode, skill.id, params, previewErrorParams]);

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

  const edgeLabel =
    simulation.activeEdge === 'heel'
      ? '后刃 · 右转'
      : simulation.activeEdge === 'toe'
        ? '前刃 · 左转'
        : '平放雪板';

  const edgeAccent =
    simulation.activeEdge === 'heel'
      ? 'text-orange-400'
      : simulation.activeEdge === 'toe'
        ? 'text-emerald-400'
        : 'text-sky-300';

  // Debounce polite live-region announcements by 400ms (WCAG 2.2 AA screen-reader comfort)
  const [debouncedAnnouncement, setDebouncedAnnouncement] = useState('');
  const rawAnnouncement = useMemo(() => {
    const faultText =
      liveFaults.length > 0
        ? `检测到 ${liveFaults.length} 项动作预警：${liveFaults.map((f) => f.titleZh).join('、')}`
        : '姿态稳定无高危错误';
    return `${edgeLabel}，前脚压力 ${simulation.frontFootPressurePct}%，卡刃风险 ${simulation.catchEdgeRisk}%。${faultText}`;
  }, [edgeLabel, simulation.frontFootPressurePct, simulation.catchEdgeRisk, liveFaults]);

  useEffect(() => {
    if (isPlaying) return;
    const timer = window.setTimeout(() => {
      setDebouncedAnnouncement(rawAnnouncement);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isPlaying, rawAnnouncement]);

  // Assertive alert emitted once per threshold crossing when catchEdgeRisk >= 60
  const prevHighRiskRef = useRef(false);
  const [riskAlertMessage, setRiskAlertMessage] = useState('');
  useEffect(() => {
    const isHighRisk = simulation.catchEdgeRisk >= 60;
    if (isHighRisk && !prevHighRiskRef.current) {
      setRiskAlertMessage(
        `高危卡刃预警：当前卡刃风险已达 ${simulation.catchEdgeRisk}%，请检查下坡刃与重心位置。`,
      );
    } else if (!isHighRisk && prevHighRiskRef.current) {
      setRiskAlertMessage('');
    }
    prevHighRiskRef.current = isHighRisk;
  }, [simulation.catchEdgeRisk]);

  const cycleCompareMode = () => {
    setCompareMode(
      compareMode === 'standard'
        ? 'sideBySide'
        : compareMode === 'sideBySide'
          ? 'error'
          : 'standard',
    );
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-slate-950 text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* WCAG 2.2 Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-sky-400 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-slate-950 focus:shadow-xl"
      >
        跳过导航，直达主内容
      </a>

      {/* Screen-reader debounced polite telemetry announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {debouncedAnnouncement}
      </div>

      {/* Screen-reader assertive alert on high catch-edge risk threshold crossing */}
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {riskAlertMessage}
      </div>

      {/* Dismissible localStorage Error Banner */}
      {storageError && (
        <div
          role="alert"
          className="fixed inset-x-3 top-14 z-40 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-950/95 px-3.5 py-2.5 text-xs text-amber-100 shadow-2xl backdrop-blur-xl lg:left-1/2 lg:right-auto lg:top-[72px] lg:w-[540px] lg:-translate-x-1/2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>{storageError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveModule('transfer');
                if (!drawerOpen) setDrawerOpen(true);
              }}
              className="rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950 transition hover:bg-amber-300"
            >
              导出 JSON 备份
            </button>
            <button
              type="button"
              onClick={dismissStorageError}
              aria-label="关闭存储警告"
              className="rounded-lg p-1 text-amber-200 hover:bg-amber-800/60"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ================================================================
          MOBILE / TABLET HEADER (< 1024px)
      ================================================================ */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-slate-950/90 px-3 py-2 backdrop-blur-xl lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
          <h1 className="truncate text-sm font-semibold tracking-tight text-white">
            Alpine Studio · Goofy
          </h1>
        </div>
        <div className="hidden items-center gap-1 md:flex" role="navigation" aria-label="平板主功能导航">
          {NAV_MODULES.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveModule(m.id)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {m.shortLabel}
              </button>
            );
          })}
        </div>
        <span className="shrink-0 rounded-full border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300 md:hidden">
          右脚在前 +X
        </span>
      </header>

      {/* ================================================================
          DESKTOP TOP FLOATING PILL BAR (>= 1024px)
      ================================================================ */}
      <header className="pointer-events-none fixed inset-x-4 top-4 z-20 hidden items-center justify-between gap-3 lg:flex">
        {/* Left Brand Pill */}
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-white/15 bg-slate-950/85 px-3.5 py-2 shadow-2xl backdrop-blur-xl">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
          <h1 className="text-xs font-semibold tracking-tight text-white">
            Alpine Studio · Goofy
          </h1>
          <span className="h-3 w-px bg-white/15" />
          <span className="text-[11px] font-medium text-sky-300">
            右脚在前 (+X)
          </span>
        </div>

        {/* Center 5-Module Segmented Switcher Pill */}
        <nav
          aria-label="主功能导航"
          className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/15 bg-slate-950/80 p-1 shadow-2xl backdrop-blur-xl"
        >
          {NAV_MODULES.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setActiveModule(m.id);
                  if (!drawerOpen) setDrawerOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-sky-400 text-slate-950 shadow-sm'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {m.label}
                {m.id === 'diagnostics' && liveFaults.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                      active
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-rose-500 text-white'
                    }`}
                  >
                    {liveFaults.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Focus Mode Drawer Toggle Pill */}
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          aria-expanded={drawerOpen}
          aria-controls="inspector-drawer"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/85 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-2xl backdrop-blur-xl transition hover:border-sky-400/50 hover:bg-slate-900/90"
        >
          {drawerOpen ? (
            <>
              <PanelRightClose className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              收起面板
            </>
          ) : (
            <>
              <PanelRightOpen className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              展开面板
            </>
          )}
        </button>
      </header>

      {/* ================================================================
          MAIN WORKSPACE (Single responsive 3D Canvas + Floating Glass UI)
      ================================================================ */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-col gap-2.5 p-2.5 pb-20 sm:gap-3 sm:p-4 md:pb-6 lg:block lg:p-0"
      >
        {/* Mobile Battery-Saver Toggle in M5 (Transfer) */}
        {activeModule === 'transfer' && (
          <button
            type="button"
            onClick={() => setMobileTransferStageOpen((v) => !v)}
            aria-expanded={mobileTransferStageOpen}
            className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-xs font-medium text-sky-300 backdrop-blur-md lg:hidden"
          >
            <span>
              {mobileTransferStageOpen
                ? '收起 3D 视口（雪场省电模式）'
                : '展开 3D 视口（当前为雪场省电折叠）'}
            </span>
            {mobileTransferStageOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}

        {/* Single 3D Alpine Ski Resort Viewport:
            - Mobile/Tablet: Stacked hero container (h-[250px] / sm:h-[340px]) so M1 CTA sits above fold on 390x844
            - Desktop (>= 1024px): Full-viewport fixed hero canvas (inset-0) */}
        <section
          aria-label="3D 单板滑雪雪场视口"
          className={`${
            collapseStageOnMobile ? 'hidden lg:block' : 'block'
          } h-[240px] w-full overflow-hidden rounded-2xl border border-white/15 shadow-xl sm:h-[340px] lg:fixed lg:inset-0 lg:z-0 lg:h-screen lg:w-screen lg:rounded-none lg:border-0`}
        >
          <Suspense
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-sky-100 text-xs font-medium text-slate-700">
                正在加载高山雪场 3D 渲染引擎…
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
              cameraResetSeq={cameraResetSeq}
              compareMode={compareMode}
              drawerOffsetPx={drawerOpen ? 200 : 0}
              onCameraPresetChange={setCameraPreset}
            />
          </Suspense>
        </section>

        {/* Mobile / Tablet Camera & View Pills + Telemetry Strip (< 1024px) */}
        {!collapseStageOnMobile && (
          <div className="space-y-2 lg:hidden">
            {/* Horizontally scrollable single row of gloved-finger touch pills (min-h-[40px]) */}
            <div
              className="alpine-scroll flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
              role="group"
              aria-label="3D 相机视角与透视切换"
            >
              {CAMERA_OPTIONS.map((c) => {
                const active = cameraPreset === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCameraPreset(c.id)}
                    className={`min-h-[40px] shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-slate-900/80 text-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}

              <span className="h-5 w-px shrink-0 bg-white/15" aria-hidden="true" />

              <button
                type="button"
                aria-pressed={showSkeletonOverlay}
                onClick={() => setShowSkeletonOverlay(!showSkeletonOverlay)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  showSkeletonOverlay
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-slate-900/80 text-slate-200'
                }`}
              >
                <Bone className="h-3.5 w-3.5" aria-hidden="true" />
                X-Ray
              </button>
              <button
                type="button"
                aria-pressed={compareMode !== 'standard'}
                onClick={cycleCompareMode}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  compareMode !== 'standard'
                    ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                    : 'border-white/10 bg-slate-900/80 text-slate-200'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                {compareMode === 'standard'
                  ? '并排对照'
                  : compareMode === 'sideBySide'
                    ? '并排中'
                    : '错误帧'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              <MobileTelemetryCard label="当前板刃" value={edgeLabel} accent={edgeAccent} />
              <MobileTelemetryCard
                label="前后脚 (右/左)"
                value={`${simulation.frontFootPressurePct}% / ${simulation.rearFootPressurePct}%`}
                accent="text-sky-300"
              />
              <MobileTelemetryCard
                label="抓地 / 平衡"
                value={`${simulation.edgeGripScore} / ${simulation.balanceScore}`}
              />
              <MobileTelemetryCard
                label="卡刃风险"
                value={`${simulation.catchEdgeRisk}%`}
                danger={simulation.catchEdgeRisk >= 60}
              />
              <MobileTelemetryCard
                label="预计转弯半径"
                value={simulation.turnRadiusM ? `${simulation.turnRadiusM} m` : '直滑'}
                className="col-span-2 sm:col-span-1"
                horizontalOnMobile
              />
            </div>
          </div>
        )}

        {/* ================================================================
            RIGHT-SIDE FLOATING GLASS INSPECTOR DRAWER (Desktop >= 1024px)
            / SCROLLABLE MODULE CONTENT (Mobile < 1024px)
        ================================================================ */}
        <aside
          id="inspector-drawer"
          aria-label="模块控制与教学面板"
          aria-hidden={!drawerOpen}
          inert={!drawerOpen}
          className={`alpine-scroll rounded-2xl border border-white/15 bg-slate-950/90 p-3.5 shadow-2xl backdrop-blur-xl transition-all duration-200 sm:p-5 lg:fixed lg:right-4 lg:top-[72px] lg:z-20 lg:max-h-[calc(100vh-148px)] lg:w-[400px] lg:overflow-y-auto xl:w-[420px] ${
            drawerOpen
              ? 'lg:translate-x-0 lg:opacity-100'
              : 'lg:pointer-events-none lg:translate-x-8 lg:opacity-0'
          }`}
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

      {/* ================================================================
          DESKTOP BOTTOM FLOATING HUD DOCK (>= 1024px)
      ================================================================ */}
      <div className="pointer-events-none fixed bottom-4 left-4 z-20 hidden flex-col items-start gap-2 lg:flex">
        {/* Camera & View Pill Bar */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-full border border-white/15 bg-slate-950/80 p-1 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-0.5" role="group" aria-label="3D 相机视角预设">
            {CAMERA_OPTIONS.map((c) => {
              const active = cameraPreset === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCameraPreset(c.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>

          <span className="mx-1 h-4 w-px bg-white/15" />

          <button
            type="button"
            aria-pressed={showSkeletonOverlay}
            onClick={() => setShowSkeletonOverlay(!showSkeletonOverlay)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
              showSkeletonOverlay
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Bone className="h-3.5 w-3.5" aria-hidden="true" />
            骨骼透视 X-Ray
          </button>

          <button
            type="button"
            aria-pressed={compareMode !== 'standard'}
            onClick={cycleCompareMode}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition ${
              compareMode !== 'standard'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
            {compareMode === 'standard'
              ? '并排对照'
              : compareMode === 'sideBySide'
                ? '并排对照中'
                : '错误示范中'}
          </button>
        </div>

        {/* Compact Telemetry Strip Pill */}
        <div
          aria-label="实时生物力学遥测条"
          className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl border border-white/15 bg-slate-950/80 px-4 py-2.5 shadow-2xl backdrop-blur-xl"
        >
          <TelemetryItem label="板刃" value={edgeLabel} accent={edgeAccent} />
          <span className="h-6 w-px bg-white/10" />
          <TelemetryItem
            label="前后脚 (右/左)"
            value={`${simulation.frontFootPressurePct}% / ${simulation.rearFootPressurePct}%`}
            accent="text-sky-300"
          />
          <span className="h-6 w-px bg-white/10" />
          <TelemetryItem
            label="抓地 / 平衡"
            value={`${simulation.edgeGripScore} / ${simulation.balanceScore}`}
          />
          <span className="h-6 w-px bg-white/10" />
          <TelemetryItem
            label="卡刃风险"
            value={`${simulation.catchEdgeRisk}%`}
            danger={simulation.catchEdgeRisk >= 60}
          />
          <span className="h-6 w-px bg-white/10" />
          <TelemetryItem
            label="转弯半径"
            value={simulation.turnRadiusM ? `${simulation.turnRadiusM} m` : '直滑'}
          />
          <span className="hidden h-6 w-px bg-white/10 xl:inline-block" />
          <div className="hidden items-center gap-2 text-[11px] tabular-nums text-slate-300 xl:flex">
            <span>坡度 {activeParams.slopeAngleDeg}°</span>
            <span className="text-white/20">·</span>
            <span>
              刃角 {activeParams.edgeAngleDeg > 0 ? `+${activeParams.edgeAngleDeg}` : activeParams.edgeAngleDeg}°
            </span>
          </div>
        </div>
      </div>

      {/* ================================================================
          MOBILE COMPACT BOTTOM TAB BAR (< 768px)
      ================================================================ */}
      <nav
        aria-label="移动端模块切换"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/10 bg-slate-950/95 px-1 py-1.5 backdrop-blur-xl md:hidden"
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
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-medium transition ${
                active ? 'bg-sky-500/20 text-sky-300' : 'text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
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

function TelemetryItem({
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
    <div className={danger ? 'rounded-lg bg-rose-500/20 px-2 py-0.5' : ''}>
      <div className="text-[10px] font-medium text-slate-300">{label}</div>
      <div
        className={`flex items-center gap-1 text-xs font-semibold tabular-nums ${
          danger ? 'text-rose-200' : accent ?? 'text-white'
        }`}
      >
        {danger && <AlertTriangle className="h-3 w-3 shrink-0 text-rose-300" aria-hidden="true" />}
        {value}
      </div>
    </div>
  );
}

function MobileTelemetryCard({
  label,
  value,
  danger = false,
  accent,
  className = '',
  horizontalOnMobile = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
  accent?: string;
  className?: string;
  horizontalOnMobile?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border px-2.5 py-1.5 ${
        danger
          ? 'border-rose-500/60 bg-rose-950/40'
          : 'border-white/10 bg-slate-900/80'
      } ${horizontalOnMobile ? 'flex items-center justify-between sm:block' : ''} ${className}`}
    >
      <div className="truncate text-[10px] text-slate-300">{label}</div>
      <div
        className={`flex items-center gap-1 text-xs font-semibold tabular-nums ${
          horizontalOnMobile ? 'sm:mt-0.5' : 'mt-0.5'
        } ${danger ? 'text-rose-200' : accent ?? 'text-slate-100'}`}
      >
        {danger && <AlertTriangle className="h-3 w-3 shrink-0 text-rose-300" aria-hidden="true" />}
        {value}
      </div>
    </div>
  );
}
