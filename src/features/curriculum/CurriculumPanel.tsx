import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  Lock,
  Mountain,
  RotateCcw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  CASI_GOOFY_SKILL_TREE,
  CASI_STAGE_ORDER,
  getRecommendedNextSkill,
  getSkillById,
  getStageProgress,
} from '@/domain/casiGoofyCurriculum';
import type {
  OnboardingAbilityLevel,
  OnboardingComfortSlope,
  OnboardingMainLeak,
  OnboardingTriageResult,
  RetentionStatus,
  SkillMasteryLevel,
  SkillTransferSummary,
} from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface CurriculumPanelProps {
  transferSummaries: Record<string, SkillTransferSummary>;
}

const ABILITY_OPTIONS: { id: OnboardingAbilityLevel; label: string; desc: string }[] = [
  { id: 'brand-new', label: '零基础刚穿板', desc: '还没系统滑过，先学 Goofy 站姿与平衡' },
  { id: 'one-foot-gliding', label: '会平地推滑/单脚直滑', desc: '能穿单脚滑行，准备学 J 型转弯' },
  { id: 'sideslipping', label: '会基础推坡控速', desc: '能后刃/前刃推坡，准备进阶落叶飘' },
  { id: 'falling-leaf', label: '熟练落叶飘', desc: '双刃横穿自如，准备入弯过滚落线' },
  { id: 'linking-turns', label: '开始独立 C 弯 / 连续换刃', desc: '想消除卡刃并连贯 S 型换刃' },
];

const SLOPE_OPTIONS: { id: OnboardingComfortSlope; label: string }[] = [
  { id: 'flat-magic-carpet', label: '平地 / 魔毯缓坡' },
  { id: 'green-gentle', label: '初级绿道' },
  { id: 'blue-intermediate', label: '中级蓝道' },
];

const LEAK_OPTIONS: { id: OnboardingMainLeak; label: string }[] = [
  { id: 'balance-and-stance', label: '站姿不稳 / 容易后仰' },
  { id: 'edge-control-catch', label: '怕卡刃摔跤' },
  { id: 'heel-to-toe-transition', label: '前后刃切换不敢过滚落线' },
  { id: 'speed-and-rhythm', label: '控速与连贯节奏不稳' },
];

const MASTERY_META: Record<
  SkillMasteryLevel,
  { label: string; className: string }
> = {
  locked: {
    label: '未解锁',
    className: 'border-slate-700 bg-slate-800/80 text-slate-300',
  },
  cognitive: {
    label: '认知预习',
    className: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  practicing: {
    label: '雪场练习中',
    className: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  proficient: {
    label: '雪场熟练',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  mastered: {
    label: '保持与迁移掌握',
    className: 'border-amber-400/50 bg-amber-400/15 text-amber-300',
  },
};

const RETENTION_META: Record<
  RetentionStatus,
  { label: string; className: string } | null
> = {
  untested: null,
  fresh: {
    label: '保持良好',
    className: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  },
  fading: {
    label: '建议复温',
    className: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  },
  'needs-refresh': {
    label: '需保持复检',
    className: 'text-rose-300 bg-rose-500/15 border-rose-500/40',
  },
};

export function CurriculumPanel({ transferSummaries }: CurriculumPanelProps) {
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted);
  const selectSkill = useAppStore((s) => s.selectSkill);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const completeOnboardingTriage = useAppStore((s) => s.completeOnboardingTriage);
  const skipOnboardingTriage = useAppStore((s) => s.skipOnboardingTriage);
  const resetOnboardingTriage = useAppStore((s) => s.resetOnboardingTriage);

  // 3-step onboarding wizard local state
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [abilityLevel, setAbilityLevel] = useState<OnboardingAbilityLevel>('brand-new');
  const [comfortSlope, setComfortSlope] = useState<OnboardingComfortSlope>('flat-magic-carpet');
  const [mainLeak, setMainLeak] = useState<OnboardingMainLeak>('balance-and-stance');
  const [triageResult, setTriageResult] = useState<OnboardingTriageResult | null>(null);

  const selectedSkill = useMemo(
    () => getSkillById(selectedSkillId),
    [selectedSkillId],
  );
  const selectedSummary = transferSummaries[selectedSkill.id];
  const recommendedSkill = useMemo(
    () => getRecommendedNextSkill(transferSummaries),
    [transferSummaries],
  );
  const stageProgress = useMemo(
    () => getStageProgress(transferSummaries),
    [transferSummaries],
  );

  const isLocked = selectedSummary?.mastery === 'locked';

  const handleFinishTriage = () => {
    const result = completeOnboardingTriage(
      { abilityLevel, comfortSlope, mainLeak },
      transferSummaries,
    );
    setTriageResult(result);
    setWizardStep(1);
  };

  return (
    <div className="space-y-3.5">
      {/* Header & Recommended Next Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            CASI QuickRide 技能递进树（Goofy 12 节点）
          </h2>
          <p className="text-xs text-slate-200">
            5 阶段前置路线 · 掌握度严格由真实雪场复盘驱动
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => selectSkill(recommendedSkill.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 transition hover:bg-sky-500/25"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            推荐：{recommendedSkill.titleZh}
          </button>
          {onboardingCompleted && (
            <button
              type="button"
              onClick={() => {
                setTriageResult(null);
                setWizardStep(1);
                resetOnboardingTriage();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-sky-400/60 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              重新评估起点
            </button>
          )}
        </div>
      </div>

      {/* Selected Skill Inspector Card (positioned high so M1 primary CTA is above the fold on 390x844) */}
      <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[11px] text-sky-300">
              <span>{selectedSkill.stageLabel}</span>
              <span className="text-slate-500">·</span>
              <span className="tabular-nums text-slate-200">
                推荐坡度 {selectedSkill.recommendedSlopeDeg[0]}°–{selectedSkill.recommendedSlopeDeg[1]}°
              </span>
            </div>
            <h3 className="mt-0.5 text-sm font-semibold text-slate-100">
              {selectedSkill.titleZh}{' '}
              <span className="text-xs font-normal text-slate-300">
                {selectedSkill.titleEn}
              </span>
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            {selectedSummary && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${MASTERY_META[selectedSummary.mastery].className}`}
              >
                {MASTERY_META[selectedSummary.mastery].label}
              </span>
            )}
            {selectedSummary && RETENTION_META[selectedSummary.retention] && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] ${RETENTION_META[selectedSummary.retention]!.className}`}
              >
                {RETENTION_META[selectedSummary.retention]!.label}
              </span>
            )}
          </div>
        </div>

        {/* Locked-node preview notice */}
        {isLocked && (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
            <div>
              <div className="font-medium">探索预览模式（尚未解锁雪场掌握度）</div>
              <p className="mt-0.5 text-amber-100/90">
                你可以自由查看 3D 示范，但需先完成前置技能的真实雪场实操记录后才会正式解锁：
              </p>
            </div>
          </div>
        )}

        {/* Prerequisite connection pills / jump-links */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] text-slate-300">前置路线：</span>
          {selectedSkill.prerequisites.length === 0 ? (
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
              起点节点（无前置）
            </span>
          ) : (
            selectedSkill.prerequisites.map((preId) => {
              const pre = getSkillById(preId);
              const preMastery = transferSummaries[preId]?.mastery ?? 'locked';
              const satisfied =
                preMastery === 'practicing' ||
                preMastery === 'proficient' ||
                preMastery === 'mastered';
              return (
                <button
                  key={preId}
                  type="button"
                  onClick={() => selectSkill(preId)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                    satisfied
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      : 'border-slate-600 bg-slate-800/80 text-slate-200 hover:border-sky-400'
                  }`}
                >
                  {satisfied ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Lock className="h-3 w-3 text-amber-300" aria-hidden="true" />
                  )}
                  {pre.titleZh}
                  <ArrowRight className="h-3 w-3 opacity-70" aria-hidden="true" />
                </button>
              );
            })
          )}
        </div>

        {/* External-focus cue & on-snow pass criteria */}
        <div className="mt-2.5 space-y-1 rounded-lg border border-white/10 bg-slate-950/60 p-2 text-xs">
          <p className="text-slate-200">
            <span className="font-medium text-sky-300">外部注意提示：</span>
            {selectedSkill.externalFocusCue}
          </p>
          <p className="text-slate-200">
            <span className="font-medium text-emerald-300">雪场通关标准：</span>
            {selectedSkill.krGoal}
          </p>
        </div>

        {/* Quick Actions */}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveModule('lesson3d')}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            进入 3D 示教
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('biomechLab')}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:border-sky-400/60 hover:bg-slate-800"
          >
            <Sliders className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            加载到生物力学实验室
          </button>
        </div>
      </div>

      {/* Compact, Skippable 3-Step Onboarding Skill Triage Wizard */}
      {!onboardingCompleted && (
        <section
          aria-label="新手起点快速评估向导"
          className="space-y-2.5 rounded-xl border border-sky-500/40 bg-slate-900/85 p-3.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-sky-200">
                3 步定位你的 Goofy 起点（步骤 {wizardStep}/3）
              </div>
              <p className="text-[11px] text-slate-300">
                快速推荐最适合的 CASI 练习节点，不跳过真实雪场实操验证
              </p>
            </div>
            <button
              type="button"
              onClick={skipOnboardingTriage}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-400 hover:text-white"
            >
              跳过
            </button>
          </div>

          {wizardStep === 1 && (
            <div className="space-y-1.5">
              <div className="font-medium text-slate-100">1. 你目前的雪场实操阶段是？</div>
              <div className="grid grid-cols-1 gap-1.5" role="group" aria-label="当前水平选择">
                {ABILITY_OPTIONS.map((opt) => {
                  const active = abilityLevel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAbilityLevel(opt.id)}
                      className={`rounded-lg border px-2.5 py-2 text-left transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-slate-950/60 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <div className="font-medium">{opt.label}</div>
                      <div className="text-[11px] text-slate-300">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 transition hover:bg-sky-400"
                >
                  下一步
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-2">
              <div className="font-medium text-slate-100">2. 你目前最适应的雪道坡度？</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3" role="group" aria-label="适应坡度选择">
                {SLOPE_OPTIONS.map((opt) => {
                  const active = comfortSlope === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setComfortSlope(opt.id)}
                      className={`min-h-[40px] rounded-lg border px-2.5 py-2 text-center font-medium transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-slate-950/60 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setWizardStep(1)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-slate-200 hover:border-slate-400"
                >
                  上一步
                </button>
                <button
                  type="button"
                  onClick={() => setWizardStep(3)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 transition hover:bg-sky-400"
                >
                  下一步
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-2">
              <div className="font-medium text-slate-100">3. 目前最想解决的技术痛点？</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" role="group" aria-label="核心痛点选择">
                {LEAK_OPTIONS.map((opt) => {
                  const active = mainLeak === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMainLeak(opt.id)}
                      className={`min-h-[40px] rounded-lg border px-2.5 py-2 text-left font-medium transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-slate-950/60 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-slate-200 hover:border-slate-400"
                >
                  上一步
                </button>
                <button
                  type="button"
                  onClick={handleFinishTriage}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-1.5 font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  生成起点推荐
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Triage Result Summary Banner (when just completed) */}
      {triageResult && (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-emerald-300">
              起点评估完成：已定位至「{getSkillById(triageResult.recommendedSkillId).titleZh}」
            </span>
            <button
              type="button"
              onClick={() => setTriageResult(null)}
              className="text-[11px] text-slate-300 hover:text-white"
            >
              收起
            </button>
          </div>
          <p className="text-slate-200">{triageResult.rationaleZh}</p>
          <p className="text-[11px] text-slate-300">{triageResult.firstMissionNoteZh}</p>
          {triageResult.unmetPrerequisiteIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-amber-200">未完成前置：</span>
              {triageResult.unmetPrerequisiteIds.map((preId) => (
                <button
                  key={preId}
                  type="button"
                  onClick={() => selectSkill(preId)}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                >
                  {getSkillById(preId).titleZh}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  selectSkill(triageResult.unmetPrerequisiteIds[0]);
                  setActiveModule('transfer');
                }}
                className="inline-flex items-center gap-1 rounded-md bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-400"
              >
                <Mountain className="h-3 w-3" aria-hidden="true" />
                补录前置雪场实操
              </button>
            </div>
          )}
        </div>
      )}

      {/* 5-Stage Visual Curriculum Lanes */}
      <div className="space-y-3">
        {CASI_STAGE_ORDER.map((stage, stageIdx) => {
          const nodes = CASI_GOOFY_SKILL_TREE.filter((n) => n.stage === stage.id);
          const prog = stageProgress[stageIdx];
          return (
            <div
              key={stage.id}
              className="rounded-xl border border-white/10 bg-slate-900/65 p-3"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Compass className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  {stage.label}
                </div>
                <div className="flex items-center gap-2 text-[11px] tabular-nums text-slate-200">
                  <span>
                    {prog.practicingOrAbove}/{prog.total} 实操 · {prog.mastered} 掌握
                  </span>
                  <div
                    role="progressbar"
                    aria-label={`${stage.label} 实操进度 ${prog.practicingOrAbove}/${prog.total}，掌握 ${prog.mastered}/${prog.total}`}
                    aria-valuenow={prog.completionPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="relative h-1.5 w-16 overflow-hidden rounded-full bg-slate-800"
                  >
                    <div
                      className="h-full rounded-full bg-sky-400 transition-all"
                      style={{ width: `${prog.completionPct}%` }}
                    />
                    {prog.mastered > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-amber-400 transition-all"
                        style={{
                          width: `${Math.round((prog.mastered / Math.max(1, prog.total)) * 100)}%`,
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {nodes.map((node) => {
                  const summary = transferSummaries[node.id];
                  const selected = node.id === selectedSkillId;
                  const isRec = node.id === recommendedSkill.id;
                  const mastery = summary?.mastery ?? 'locked';
                  const meta = MASTERY_META[mastery];
                  const retMeta = summary ? RETENTION_META[summary.retention] : null;

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => selectSkill(node.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={`group rounded-lg border p-2.5 text-left transition ${
                        selected
                          ? 'border-sky-400 bg-sky-500/15 shadow-[0_0_0_1px_rgba(56,189,248,0.25)]'
                          : 'border-white/10 bg-slate-900/75 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.className}`}
                        >
                          {mastery === 'locked' && <Lock className="h-2.5 w-2.5" aria-hidden="true" />}
                          {meta.label}
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {isRec && (
                            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                              推荐
                            </span>
                          )}
                          {retMeta && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] ${retMeta.className}`}
                            >
                              {retMeta.label}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-slate-100">
                        {node.titleZh}
                      </div>
                      <div className="text-[11px] text-slate-300">{node.titleEn}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
