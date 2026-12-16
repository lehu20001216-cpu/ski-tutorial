import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  Mountain,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { CASI_GOOFY_SKILL_TREE } from '@/domain/casiGoofyCurriculum';
import { diagnoseFaults } from '@/domain/faultCatalog';
import { evaluateSkillTransfer } from '@/domain/transferEvaluation';
import type { AppModuleId, BiomechControlParams } from '@/domain/types';
import { SnowboardStage } from '@/scene/SnowboardStage';
import { type CameraPreset, selectActiveSimulation, useAppStore } from '@/state/useAppStore';

const NAV_MODULES: { id: AppModuleId; label: string; icon: typeof BookOpen }[] = [
  { id: 'curriculum', label: '1. CASI 技能树', icon: BookOpen },
  { id: 'lesson3d', label: '2. 3D 动作示教', icon: Eye },
  { id: 'biomechLab', label: '3. 生物力学实验室', icon: Sliders },
  { id: 'diagnostics', label: '4. 动作分析与纠错', icon: AlertTriangle },
  { id: 'transfer', label: '5. 雪场技能迁移', icon: Mountain },
];

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'threeQuarter', label: '3/4 视角' },
  { id: 'sideToe', label: '前刃正视' },
  { id: 'frontNose', label: '板头视角' },
  { id: 'rearTail', label: '板尾视角' },
  { id: 'topDown', label: '俯视轨迹' },
];

export function App() {
  const store = useAppStore();
  const { skill, activeParams, simulation } = selectActiveSimulation(store);
  const faults = useMemo(
    () => diagnoseFaults(activeParams, simulation),
    [activeParams, simulation],
  );
  const todayIso = new Date().toISOString().slice(0, 10);
  const transferSummaries = useMemo(
    () => evaluateSkillTransfer(store.logs, store.cognitiveCompletedIds, todayIso),
    [store.logs, store.cognitiveCompletedIds, todayIso],
  );

  // Quick form state for Module 5 prototype
  const [logSuccess, setLogSuccess] = useState(75);
  const [logCatchCount, setLogCatchCount] = useState(0);
  const [logSlope, setLogSlope] = useState<'flat' | 'green-gentle' | 'green-standard' | 'blue'>(
    'green-gentle',
  );
  const [logNotes, setLogNotes] = useState('');

  const sliderConfigs: {
    key: keyof BiomechControlParams;
    label: string;
    min: number;
    max: number;
    step: number;
    unit: string;
  }[] = [
    { key: 'slopeAngleDeg', label: '雪道坡度', min: 0, max: 30, step: 1, unit: '°' },
    {
      key: 'comForeAft',
      label: '重心前后（右脚+ / 左脚-）',
      min: -1,
      max: 1,
      step: 0.05,
      unit: '',
    },
    {
      key: 'comLateral',
      label: '重心侧倾（后刃+ / 前刃-）',
      min: -1,
      max: 1,
      step: 0.05,
      unit: '',
    },
    {
      key: 'edgeAngleDeg',
      label: '板刃角度（后刃+ / 前刃-）',
      min: -55,
      max: 55,
      step: 1,
      unit: '°',
    },
    { key: 'kneeFlexion', label: '膝踝屈曲', min: 0, max: 1, step: 0.02, unit: '' },
    { key: 'hipHinge', label: '折髋程度（弯腰）', min: 0, max: 1, step: 0.02, unit: '' },
    {
      key: 'torsionalTwistDeg',
      label: '拧板扭转（前脚相对后脚）',
      min: -15,
      max: 15,
      step: 1,
      unit: '°',
    },
    {
      key: 'upperBodyCounterRotationDeg',
      label: '上半身反拧',
      min: -45,
      max: 45,
      step: 1,
      unit: '°',
    },
    { key: 'boardHeadingDeg', label: '板头与滚落线夹角', min: -90, max: 90, step: 2, unit: '°' },
  ];

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Navigation */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-4 py-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-white">
            CASI QuickRide 3D 单板滑雪教学与训练系统
          </h1>
          <p className="text-xs text-slate-400">
            Phase 1 · Goofy 站姿（右脚在前）· 运动技能习得与真实雪场迁移基座
          </p>
        </div>

        <nav className="flex flex-wrap gap-1.5">
          {NAV_MODULES.map((m) => {
            const Icon = m.icon;
            const active = store.activeModule === m.id;
            return (
              <button
                key={m.id}
                onClick={() => store.setActiveModule(m.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {m.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Split Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left / Center 3D Viewport + Telemetry Strip */}
        <section className="flex min-h-[380px] flex-col gap-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {CAMERA_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => store.setCameraPreset(c.id)}
                  className={`rounded-md px-2.5 py-1 text-xs ${
                    store.cameraPreset === c.id
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/50'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => store.setShowSkeletonOverlay(!store.showSkeletonOverlay)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                骨骼/重心线：{store.showSkeletonOverlay ? '开' : '关'}
              </button>
              <button
                onClick={() => store.setCompareErrorMode(!store.compareErrorMode)}
                className={`rounded-md border px-2.5 py-1 text-xs ${
                  store.compareErrorMode
                    ? 'border-rose-500 bg-rose-500/20 text-rose-300'
                    : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {store.compareErrorMode ? '当前：错误动作示范' : '切换错误动作对照'}
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1">
            <SnowboardStage
              params={activeParams}
              simulation={simulation}
              showSkeletonOverlay={store.showSkeletonOverlay}
              cameraPreset={store.cameraPreset}
              isErrorDemo={store.compareErrorMode}
            />
          </div>

          {/* Live Biomechanics Telemetry Bar */}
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
            />
            <MetricCard
              label="前后脚压力（右/左）"
              value={`${simulation.frontFootPressurePct}% / ${simulation.rearFootPressurePct}%`}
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
        </section>

        {/* Right Module Panel */}
        <aside className="flex min-h-0 flex-col overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
          {store.activeModule === 'curriculum' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  CASI QuickRide 技能递进树（Goofy 12 节点）
                </h2>
                <span className="text-xs text-slate-400">按雪场实操解锁</span>
              </div>
              <div className="space-y-2">
                {CASI_GOOFY_SKILL_TREE.map((node) => {
                  const summary = transferSummaries[node.id];
                  const selected = node.id === store.selectedSkillId;
                  return (
                    <button
                      key={node.id}
                      onClick={() => store.selectSkill(node.id)}
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        selected
                          ? 'border-sky-500 bg-sky-500/10'
                          : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-sky-400">{node.stageLabel}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          {summary.mastery}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-medium text-white">
                        {node.titleZh}{' '}
                        <span className="text-xs font-normal text-slate-400">{node.titleEn}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">雪场目标（KR）：{node.krGoal}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {store.activeModule === 'lesson3d' && (
            <div className="space-y-4">
              <div>
                <span className="text-xs text-sky-400">{skill.stageLabel}</span>
                <h2 className="text-base font-semibold text-white">
                  {skill.titleZh}（{skill.titleEn}）
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  外部注意提示：{skill.externalFocusCue}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  关键动作分解帧（点击切换姿态）
                </h3>
                {skill.keyframes.map((kf) => (
                  <button
                    key={kf.label}
                    onClick={() => {
                      store.setCompareErrorMode(false);
                      store.setParams(kf.params);
                    }}
                    className="w-full rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-left hover:border-sky-500/60"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-sky-300">
                      <span>{kf.label}</span>
                      <span>t = {Math.round(kf.t * 100)}%</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300">{kf.cue}</p>
                  </button>
                ))}
              </div>

              <div className="rounded-lg border border-rose-900/60 bg-rose-950/30 p-3">
                <div className="text-xs font-semibold text-rose-300">
                  典型错误对照：{skill.commonErrorLabel}
                </div>
                <button
                  onClick={() => store.setCompareErrorMode(!store.compareErrorMode)}
                  className="mt-2 rounded bg-rose-500/20 px-3 py-1 text-xs text-rose-200 hover:bg-rose-500/30"
                >
                  {store.compareErrorMode ? '切回正确示范' : '在 3D 视口中展示此错误'}
                </button>
              </div>
            </div>
          )}

          {store.activeModule === 'biomechLab' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">交互式生物力学实验室</h2>
                <button
                  onClick={store.resetParamsToSkill}
                  className="flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  重置当前技能参数
                </button>
              </div>
              <div className="space-y-3">
                {sliderConfigs.map((cfg) => (
                  <label key={cfg.key} className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">{cfg.label}</span>
                      <span className="font-mono text-sky-300">
                        {activeParams[cfg.key]}
                        {cfg.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      value={activeParams[cfg.key]}
                      onChange={(e) => {
                        store.setCompareErrorMode(false);
                        store.updateParam(cfg.key, Number(e.target.value));
                      }}
                      className="w-full accent-sky-400"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {store.activeModule === 'diagnostics' && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Activity className="h-4 w-4 text-sky-400" />
                实时动作诊断（KP 表现反馈 + KR 结果反馈）
              </h2>
              {faults.length === 0 ? (
                <div className="rounded-lg border border-emerald-800 bg-emerald-950/30 p-4 text-xs text-emerald-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" />
                    当前姿态未触发高风险生物力学错误
                  </div>
                  <p className="mt-1 text-emerald-200/80">
                    可以在「生物力学实验室」中尝试拉偏重心或反拧，观察系统如何实时诊断并给出纠错练习。
                  </p>
                </div>
              ) : (
                faults.map((f) => (
                  <div
                    key={f.id}
                    className="space-y-1.5 rounded-lg border border-rose-800/70 bg-rose-950/30 p-3 text-xs"
                  >
                    <div className="font-semibold text-rose-300">
                      [{f.severity.toUpperCase()}] {f.titleZh}（{f.titleEn}）
                    </div>
                    <p className="text-slate-200">
                      <span className="text-amber-300">KP 表现反馈：</span>
                      {f.kpFeedback}
                    </p>
                    <p className="text-slate-200">
                      <span className="text-sky-300">KR 结果反馈：</span>
                      {f.krFeedback}
                    </p>
                    <p className="text-slate-300">
                      <span className="text-emerald-300">纠正练习：</span>
                      {f.correctiveDrill}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {store.activeModule === 'transfer' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  真实雪场技能迁移与复盘：{skill.titleZh}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  当前状态：{transferSummaries[skill.id].mastery} · 保持状态：
                  {transferSummaries[skill.id].retention}
                </p>
                <p className="mt-1 text-xs text-sky-300">
                  下一步建议：{transferSummaries[skill.id].nextActionZh}
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div className="font-semibold text-slate-200">记录本次雪场实操</div>
                <label className="block">
                  <span className="text-slate-400">雪道坡度环境</span>
                  <select
                    value={logSlope}
                    onChange={(e) =>
                      setLogSlope(
                        e.target.value as 'flat' | 'green-gentle' | 'green-standard' | 'blue',
                      )
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                  >
                    <option value="flat">平地</option>
                    <option value="green-gentle">初级缓坡</option>
                    <option value="green-standard">标准绿道</option>
                    <option value="blue">中级蓝道</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-slate-400">动作成功率：{logSuccess}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={logSuccess}
                    onChange={(e) => setLogSuccess(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-400">卡刃次数</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={logCatchCount}
                    onChange={(e) => setLogCatchCount(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-400">滑行复盘备注</span>
                  <input
                    type="text"
                    value={logNotes}
                    onChange={(e) => setLogNotes(e.target.value)}
                    placeholder="例如：右脚先放平时更顺畅，前刃换后刃还略紧张"
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                  />
                </label>
                <button
                  onClick={() => {
                    store.addOnSnowLog({
                      skillId: skill.id,
                      dateIso: todayIso,
                      slopeType: logSlope,
                      snowCondition: 'groomed',
                      successRatePct: logSuccess,
                      caughtEdgeCount: logCatchCount,
                      observedFaultIds: faults.map((f) => f.id),
                      notes: logNotes.trim() || '雪场常规实操记录',
                    });
                    setLogNotes('');
                  }}
                  className="w-full rounded-lg bg-emerald-500 py-1.5 font-medium text-slate-950 hover:bg-emerald-400"
                >
                  保存雪场实操记录
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-400">
                  历史雪场记录（{store.logs.filter((l) => l.skillId === skill.id).length} 条）
                </div>
                {store.logs
                  .filter((l) => l.skillId === skill.id)
                  .slice()
                  .reverse()
                  .map((l) => (
                    <div
                      key={l.id}
                      className="rounded border border-slate-800 bg-slate-950/60 p-2 text-xs text-slate-300"
                    >
                      <div className="flex justify-between text-slate-400">
                        <span>
                          {l.dateIso} · {l.slopeType}
                        </span>
                        <span>
                          成功率 {l.successRatePct}% · 卡刃 {l.caughtEdgeCount} 次
                        </span>
                      </div>
                      <div className="mt-1">{l.notes}</div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

function MetricCard({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2 ${
        danger ? 'border-rose-600/80 bg-rose-950/40' : 'border-slate-800 bg-slate-900/80'
      }`}
    >
      <div className="text-[11px] text-slate-400">{label}</div>
      <div
        className={`mt-0.5 text-xs font-semibold ${danger ? 'text-rose-300' : 'text-slate-100'}`}
      >
        {value}
      </div>
    </div>
  );
}
