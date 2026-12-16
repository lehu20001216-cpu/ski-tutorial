import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Columns2,
  Eye,
  RotateCcw,
  SearchCheck,
} from 'lucide-react';
import { getSkillById } from '@/domain/casiGoofyCurriculum';
import {
  FAULT_CATALOG,
  SYMPTOM_OPTIONS,
  matchFaultsBySymptoms,
} from '@/domain/faultCatalog';
import type { FaultDefinition } from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface DiagnosticsPanelProps {
  liveFaults: FaultDefinition[];
}

type DiagTab = 'live' | 'symptom';

const SEVERITY_BADGE: Record<
  FaultDefinition['severity'],
  { label: string; className: string }
> = {
  high: {
    label: '高危',
    className: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
  },
  medium: {
    label: '中度',
    className: 'border-amber-500/50 bg-amber-500/20 text-amber-200',
  },
  low: {
    label: '提示',
    className: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  },
};

export function DiagnosticsPanel({ liveFaults }: DiagnosticsPanelProps) {
  const [tab, setTab] = useState<DiagTab>('live');
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);

  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const pinnedDrillFaultIds = useAppStore((s) => s.pinnedDrillFaultIds);
  const compareMode = useAppStore((s) => s.compareMode);
  const togglePinFault = useAppStore((s) => s.togglePinFault);
  const setPreviewErrorParams = useAppStore((s) => s.setPreviewErrorParams);
  const setCompareMode = useAppStore((s) => s.setCompareMode);
  const resetParamsToSkill = useAppStore((s) => s.resetParamsToSkill);

  const activeSkill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);

  const symptomMatches = useMemo(
    () => matchFaultsBySymptoms(selectedSymptoms).slice(0, 2),
    [selectedSymptoms],
  );

  const toggleSymptom = (id: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const reproduceFaultIn3D = (fault: FaultDefinition) => {
    setPreviewErrorParams(fault.exampleErrorParams);
    setCompareMode('sideBySide');
  };

  const showCorrectPose = () => {
    setPreviewErrorParams(null);
    resetParamsToSkill();
  };

  const toggleCompareError = () => {
    if (compareMode === 'sideBySide') {
      setPreviewErrorParams(null);
      setCompareMode('standard');
    } else {
      setCompareMode('sideBySide');
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Active Skill Context Pill */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs">
        <span className="truncate text-sky-100">
          当前技能：<strong className="font-semibold text-white">{activeSkill.titleZh}</strong>
        </span>
        <button
          type="button"
          onClick={() => setActiveModule('curriculum')}
          className="shrink-0 rounded-md border border-sky-400/40 bg-slate-950/70 px-2 py-0.5 text-[11px] font-medium text-sky-200 transition hover:bg-sky-500/20"
        >
          切换
        </button>
      </div>

      {/* Header & Mode Switch */}
      <div className="space-y-2.5">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Activity className="h-4 w-4 text-sky-400" />
            动作分析与双模纠错系统（8 项 CASI 常见错误）
          </h2>
          <p className="text-xs text-slate-300">
            严格区分 KP（身体动作过程）与 KR（雪板雪面结果）反馈
          </p>
        </div>

        <div
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-slate-950/60 p-1"
          role="group"
          aria-label="诊断模式切换"
        >
          <button
            type="button"
            aria-pressed={tab === 'live'}
            onClick={() => setTab('live')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === 'live'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            实时 3D 姿态诊断 ({liveFaults.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === 'symptom'}
            onClick={() => setTab('symptom')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === 'symptom'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
            雪场症状反查向导
          </button>
        </div>
      </div>

      {/* Mode A: Live 3D Pose Auto-Diagnostics */}
      {tab === 'live' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs">
            <span className="text-slate-300">
              {compareMode === 'sideBySide'
                ? '已开启并排对照（左：标准 · 右：玫红错误幽灵）'
                : '开启同屏并排对照，直观对比正确与错误姿态'}
            </span>
            <button
              type="button"
              aria-pressed={compareMode === 'sideBySide'}
              onClick={toggleCompareError}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                compareMode === 'sideBySide'
                  ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                  : 'border-slate-600 bg-slate-950/60 text-slate-200 hover:border-sky-400'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              {compareMode === 'sideBySide' ? '关闭对比错误姿势' : '对比错误姿势'}
            </button>
          </div>

          {liveFaults.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                当前 3D 姿态未触发生物力学错误预警
              </div>
              <p className="mt-1 text-slate-300">
                可前往「生物力学实验室」调整参数，或点击下方快速在 3D 中复现常见初学者错误进行观察：
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {FAULT_CATALOG.slice(0, 4).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => reproduceFaultIn3D(f)}
                    className="rounded-md border border-slate-700 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200 transition hover:border-rose-400/60 hover:text-rose-200"
                  >
                    复现：{f.titleZh}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            liveFaults.map((fault) => (
              <FaultCard
                key={fault.id}
                fault={fault}
                pinned={pinnedDrillFaultIds.includes(fault.id)}
                onTogglePin={() => togglePinFault(fault.id)}
                onShowCorrect={showCorrectPose}
              />
            ))
          )}
        </div>
      )}

      {/* Mode B: On-Snow Symptom Reverse Lookup Wizard */}
      {tab === 'symptom' && (
        <div className="space-y-3.5">
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                勾选你在雪场上遇到的真实困扰（可多选）
              </span>
              {selectedSymptoms.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSymptoms([])}
                  className="text-[11px] text-sky-300 hover:underline"
                >
                  清空选择
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {SYMPTOM_OPTIONS.map((sym) => {
                const checked = selectedSymptoms.includes(sym.id);
                return (
                  <button
                    key={sym.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleSymptom(sym.id)}
                    className={`rounded-lg border p-2.5 text-left transition ${
                      checked
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-white/10 bg-slate-900/75 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-100">
                      <span>{sym.labelZh}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          checked
                            ? 'bg-sky-500 text-slate-950 font-semibold'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {checked ? '已勾选' : '选择'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      {sym.descriptionZh}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedSymptoms.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-4 text-center text-xs text-slate-300">
              勾选 1–2 个雪场症状后，系统将自动定位 Top 2 生物力学根因并支持一键 3D 复现。
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-sky-300">
                最可能的 Top {symptomMatches.length} 根因诊断：
              </div>
              {symptomMatches.map((m, idx) => (
                <div key={m.fault.id} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-300">
                      根因 #{idx + 1}
                    </span>
                    <span>匹配症状：{m.matchedSymptomLabels.join('、')}</span>
                  </div>
                  <FaultCard
                    fault={m.fault}
                    pinned={pinnedDrillFaultIds.includes(m.fault.id)}
                    onTogglePin={() => togglePinFault(m.fault.id)}
                    onReproduce={() => reproduceFaultIn3D(m.fault)}
                    onShowCorrect={showCorrectPose}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FaultCard({
  fault,
  pinned,
  onTogglePin,
  onReproduce,
  onShowCorrect,
}: {
  fault: FaultDefinition;
  pinned: boolean;
  onTogglePin: () => void;
  onReproduce?: () => void;
  onShowCorrect: () => void;
}) {
  const sev = SEVERITY_BADGE[fault.severity];

  return (
    <div className="space-y-2 rounded-xl border border-rose-500/40 bg-slate-900/75 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sev.className}`}>
            {fault.severity === 'high' && (
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            {sev.label}
          </span>
          <span className="font-semibold text-slate-100">{fault.titleZh}</span>
          <span className="text-[11px] text-slate-300">{fault.titleEn}</span>
        </div>
        <button
          type="button"
          aria-pressed={pinned}
          onClick={onTogglePin}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
            pinned
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-600 bg-slate-950/60 text-slate-200 hover:border-sky-400'
          }`}
        >
          {pinned ? (
            <>
              <BookmarkCheck className="h-3.5 w-3.5" />
              已加入雪场任务单
            </>
          ) : (
            <>
              <BookmarkPlus className="h-3.5 w-3.5" />
              加入雪场任务单
            </>
          )}
        </button>
      </div>

      {/* Distinct KP & KR Badges */}
      <div className="space-y-1.5 rounded-lg border border-white/10 bg-slate-950/60 p-2.5">
        <p className="text-slate-200">
          <span className="mr-1.5 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
            KP 动作表现
          </span>
          {fault.kpFeedback}
        </p>
        <p className="text-slate-200">
          <span className="mr-1.5 inline-block rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
            KR 滑行结果
          </span>
          {fault.krFeedback}
        </p>
        <p className="text-slate-300">
          <span className="mr-1.5 inline-block rounded bg-slate-700/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200">
            根因剖析
          </span>
          {fault.rootCause}
        </p>
      </div>

      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-slate-200">
        <span className="font-semibold text-emerald-300">CASI 纠正练习：</span>
        {fault.correctiveDrill}
      </div>

      <div className="flex flex-wrap gap-2 pt-0.5">
        {onReproduce && (
          <button
            type="button"
            onClick={onReproduce}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            在 3D 中复现该错误
          </button>
        )}
        <button
          type="button"
          onClick={onShowCorrect}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          一键演示正确动作
        </button>
      </div>
    </div>
  );
}
