import { useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  Lock,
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
  RetentionStatus,
  SkillMasteryLevel,
  SkillTransferSummary,
} from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface CurriculumPanelProps {
  transferSummaries: Record<string, SkillTransferSummary>;
}

const MASTERY_META: Record<
  SkillMasteryLevel,
  { label: string; className: string }
> = {
  locked: {
    label: '未解锁',
    className: 'border-slate-700 bg-slate-800/80 text-slate-400',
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
  const selectSkill = useAppStore((s) => s.selectSkill);
  const setActiveModule = useAppStore((s) => s.setActiveModule);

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

  return (
    <div className="space-y-4">
      {/* Header & Recommended Next Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            CASI QuickRide 技能递进树（Goofy 12 节点）
          </h2>
          <p className="text-xs text-slate-300">
            5 阶段前置依赖 DAG · 掌握度严格由真实雪场复盘驱动
          </p>
        </div>
        <button
          type="button"
          onClick={() => selectSkill(recommendedSkill.id)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 transition hover:bg-sky-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <Sparkles className="h-3.5 w-3.5" />
          推荐：{recommendedSkill.titleZh}
        </button>
      </div>

      {/* Selected Skill Inspector Card */}
      <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[11px] text-sky-300">
              <span>{selectedSkill.stageLabel}</span>
              <span className="text-slate-600">·</span>
              <span className="tabular-nums text-slate-300">
                推荐坡度 {selectedSkill.recommendedSlopeDeg[0]}°–{selectedSkill.recommendedSlopeDeg[1]}°
              </span>
            </div>
            <h3 className="mt-0.5 text-sm font-semibold text-slate-100">
              {selectedSkill.titleZh}{' '}
              <span className="text-xs font-normal text-slate-400">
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
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            <div>
              <div className="font-medium">探索预览模式（尚未解锁雪场掌握度）</div>
              <p className="mt-0.5 text-amber-200/90">
                你可以自由查看 3D 示范，但需先完成前置技能的真实雪场实操记录后才会正式解锁：
              </p>
            </div>
          </div>
        )}

        {/* Prerequisite connection pills / jump-links */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] text-slate-400">前置依赖：</span>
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
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    satisfied
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      : 'border-slate-600 bg-slate-800/80 text-slate-200 hover:border-sky-400'
                  }`}
                >
                  {satisfied ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <Lock className="h-3 w-3 text-amber-300" />
                  )}
                  {pre.titleZh}
                  <ArrowRight className="h-3 w-3 opacity-70" />
                </button>
              );
            })
          )}
        </div>

        {/* External-focus cue & KR goal */}
        <div className="mt-3 space-y-1.5 rounded-lg border border-white/10 bg-slate-950/60 p-2.5 text-xs">
          <p className="text-slate-200">
            <span className="font-medium text-sky-300">外部注意提示：</span>
            {selectedSkill.externalFocusCue}
          </p>
          <p className="text-slate-300">
            <span className="font-medium text-emerald-300">雪场目标（KR）：</span>
            {selectedSkill.krGoal}
          </p>
        </div>

        {/* Quick Actions */}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveModule('lesson3d')}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <Eye className="h-3.5 w-3.5" />
            进入 3D 示教
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('biomechLab')}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:border-sky-400/60 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <Sliders className="h-3.5 w-3.5 text-sky-300" />
            加载到生物力学实验室
          </button>
        </div>
      </div>

      {/* 5-Stage Visual DAG Lanes */}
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
                  <Compass className="h-3.5 w-3.5 text-sky-400" />
                  {stage.label}
                </div>
                <div className="flex items-center gap-2 text-[11px] tabular-nums text-slate-300">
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
                      className={`group rounded-lg border p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        selected
                          ? 'border-sky-400 bg-sky-500/15 shadow-[0_0_0_1px_rgba(56,189,248,0.25)]'
                          : 'border-white/10 bg-slate-900/75 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.className}`}
                        >
                          {mastery === 'locked' && <Lock className="h-2.5 w-2.5" />}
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
                      <div className="text-[11px] text-slate-400">{node.titleEn}</div>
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
