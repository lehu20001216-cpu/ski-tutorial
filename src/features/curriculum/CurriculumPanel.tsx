import { useMemo } from 'react';
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Compass,
  Eye,
  Flame,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  CASI_GOOFY_SKILL_TREE,
  CASI_STAGE_ORDER,
  getNextRecommendedSkill,
  getSkillBookmarkStatus,
  getSkillById,
  getStageBookmarkStats,
} from '@/domain/casiGoofyCurriculum';
import type { SkillBookmarkStatus } from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

const BOOKMARK_META: Record<
  SkillBookmarkStatus,
  { label: string; badgeClass: string; activePillClass: string }
> = {
  unseen: {
    label: '未看',
    badgeClass: 'border-slate-700 bg-slate-800/80 text-slate-300',
    activePillClass: 'border-slate-500 bg-slate-700/80 text-white',
  },
  studied: {
    label: '已学',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    activePillClass: 'border-emerald-400 bg-emerald-500/25 text-emerald-200',
  },
  focus: {
    label: '重点练',
    badgeClass: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
    activePillClass: 'border-amber-400 bg-amber-500/25 text-amber-200',
  },
};

const BOOKMARK_OPTIONS: { id: SkillBookmarkStatus; label: string }[] = [
  { id: 'unseen', label: '未看' },
  { id: 'studied', label: '已学' },
  { id: 'focus', label: '重点练' },
];

export function CurriculumPanel() {
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const skillBookmarks = useAppStore((s) => s.skillBookmarks);
  const selectSkill = useAppStore((s) => s.selectSkill);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const setSkillBookmark = useAppStore((s) => s.setSkillBookmark);
  const cycleSkillBookmark = useAppStore((s) => s.cycleSkillBookmark);

  const selectedSkill = useMemo(
    () => getSkillById(selectedSkillId),
    [selectedSkillId],
  );
  const selectedBookmark = getSkillBookmarkStatus(skillBookmarks, selectedSkill.id);
  const recommendedSkill = useMemo(
    () => getNextRecommendedSkill(skillBookmarks),
    [skillBookmarks],
  );
  const stageStats = useMemo(
    () => getStageBookmarkStats(skillBookmarks),
    [skillBookmarks],
  );

  return (
    <div className="space-y-3.5">
      {/* Header & Suggested Next Shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            CASI QuickRide 技能路线图（Goofy 12 节点）
          </h2>
          <p className="text-xs text-slate-200">
            5 阶段自由探索 · 全部节点开放，按需标记「已学 / 重点练」
          </p>
        </div>
        <button
          type="button"
          onClick={() => selectSkill(recommendedSkill.id)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/25"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          推荐：{recommendedSkill.titleZh}
        </button>
      </div>

      {/* Selected Skill Inspector Card (high placement so M1 primary CTA sits above fold on 390x844) */}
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

          {/* 3-State Personal Study Bookmark Segmented Control */}
          <div
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-950/70 p-0.5"
            role="group"
            aria-label={`设置「${selectedSkill.titleZh}」学习标记`}
          >
            {BOOKMARK_OPTIONS.map((opt) => {
              const active = selectedBookmark === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSkillBookmark(selectedSkill.id, opt.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? BOOKMARK_META[opt.id].activePillClass
                      : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Recommended Prerequisite Connections (Non-gated jump-links) */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] text-slate-300">前置路线：</span>
          {selectedSkill.prerequisites.length === 0 ? (
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
              起点节点（无前置）
            </span>
          ) : (
            selectedSkill.prerequisites.map((preId) => {
              const pre = getSkillById(preId);
              const preStatus = getSkillBookmarkStatus(skillBookmarks, preId);
              return (
                <button
                  key={preId}
                  type="button"
                  onClick={() => selectSkill(preId)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                    preStatus === 'studied'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      : preStatus === 'focus'
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                        : 'border-slate-600 bg-slate-800/80 text-slate-200 hover:border-sky-400'
                  }`}
                >
                  {preStatus === 'studied' ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : preStatus === 'focus' ? (
                    <Flame className="h-3 w-3 text-amber-300" aria-hidden="true" />
                  ) : (
                    <Bookmark className="h-3 w-3 text-slate-400" aria-hidden="true" />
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

        {/* Quick Actions (Always accessible, zero locks) */}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveModule('lesson3d')}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 sm:min-h-[40px]"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            进入 3D 示教
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('biomechLab')}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:border-sky-400/60 hover:bg-slate-800 sm:min-h-[40px]"
          >
            <Sliders className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            加载到生物力学实验室
          </button>
        </div>
      </div>

      {/* 5-Stage Non-Gated Visual Curriculum Lanes */}
      <div className="space-y-3">
        {CASI_STAGE_ORDER.map((stage, stageIdx) => {
          const nodes = CASI_GOOFY_SKILL_TREE.filter((n) => n.stage === stage.id);
          const stat = stageStats[stageIdx];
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
                <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-slate-200">
                  <span className="text-emerald-300">
                    已学 {stat.studiedCount}/{stat.total}
                  </span>
                  {stat.focusCount > 0 && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="text-amber-300">重点练 {stat.focusCount}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {nodes.map((node) => {
                  const selected = node.id === selectedSkillId;
                  const isRec = node.id === recommendedSkill.id;
                  const status = getSkillBookmarkStatus(skillBookmarks, node.id);
                  const meta = BOOKMARK_META[status];

                  return (
                    <div
                      key={node.id}
                      className={`rounded-lg border p-2.5 transition ${
                        selected
                          ? 'border-sky-400 bg-sky-500/15 shadow-[0_0_0_1px_rgba(56,189,248,0.25)]'
                          : 'border-white/10 bg-slate-900/75 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => cycleSkillBookmark(node.id)}
                          aria-label={`切换「${node.titleZh}」学习标记，当前为${meta.label}`}
                          title="点击切换：未看 → 已学 → 重点练"
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition hover:brightness-110 ${meta.badgeClass}`}
                        >
                          {status === 'studied' && (
                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {status === 'focus' && (
                            <Flame className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {meta.label}
                        </button>
                        {isRec && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                            推荐
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => selectSkill(node.id)}
                        aria-current={selected ? 'true' : undefined}
                        className="mt-1.5 block w-full text-left"
                      >
                        <div className="text-xs font-semibold text-slate-100">
                          {node.titleZh}
                        </div>
                        <div className="text-[11px] text-slate-300">{node.titleEn}</div>
                      </button>
                    </div>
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
