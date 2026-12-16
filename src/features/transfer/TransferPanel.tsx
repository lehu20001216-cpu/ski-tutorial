import { type ChangeEvent, type FormEvent, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCopy,
  Download,
  Mountain,
  Pencil,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CASI_GOOFY_SKILL_TREE,
  getSkillById,
  getStageProgress,
} from '@/domain/casiGoofyCurriculum';
import { FAULT_CATALOG, getFaultById } from '@/domain/faultCatalog';
import {
  formatMissionAsMarkdown,
  generateOnSnowMission,
  validateArchivePayload,
} from '@/domain/transferEvaluation';
import type {
  OnSnowSessionLog,
  SkillTransferSummary,
  SlopeType,
  SnowCondition,
} from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface TransferPanelProps {
  transferSummaries: Record<string, SkillTransferSummary>;
  todayIso: string;
}

const SLOPE_LABELS: Record<SlopeType, string> = {
  flat: '平地',
  'green-gentle': '初级缓坡',
  'green-standard': '标准绿道',
  blue: '中级蓝道',
};

const SNOW_LABELS: Record<SnowCondition, string> = {
  groomed: '压雪机道面',
  icy: '硬雪 / 冰面',
  slush: '春雪 / 湿雪',
  powder: '粉雪',
};

export function TransferPanel({
  transferSummaries,
  todayIso,
}: TransferPanelProps) {
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const logs = useAppStore((s) => s.logs);
  const cognitiveCompletedIds = useAppStore((s) => s.cognitiveCompletedIds);
  const pinnedDrillFaultIds = useAppStore((s) => s.pinnedDrillFaultIds);
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted);
  const onboardingRecommendedSkillId = useAppStore(
    (s) => s.onboardingRecommendedSkillId,
  );
  const addOnSnowLog = useAppStore((s) => s.addOnSnowLog);
  const updateOnSnowLog = useAppStore((s) => s.updateOnSnowLog);
  const deleteOnSnowLog = useAppStore((s) => s.deleteOnSnowLog);
  const importArchive = useAppStore((s) => s.importArchive);
  const selectSkill = useAppStore((s) => s.selectSkill);

  const skill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);
  const summary = transferSummaries[skill.id];
  const stageProgress = useMemo(
    () => getStageProgress(transferSummaries),
    [transferSummaries],
  );
  const mission = useMemo(
    () =>
      generateOnSnowMission(
        transferSummaries,
        logs,
        pinnedDrillFaultIds,
        todayIso,
      ),
    [transferSummaries, logs, pinnedDrillFaultIds, todayIso],
  );

  // Profile Analytics
  const profileStats = useMemo(() => {
    const totalSessions = logs.length;
    const totalCatches = logs.reduce((acc, l) => acc + l.caughtEdgeCount, 0);
    const avgCatch =
      totalSessions > 0 ? (totalCatches / totalSessions).toFixed(1) : '0.0';

    // Trend comparing recent half vs earlier half (sorted chronologically by dateIso)
    let catchTrendLabel = '暂无趋势';
    if (totalSessions >= 2) {
      const sortedLogs = [...logs].sort((a, b) => a.dateIso.localeCompare(b.dateIso));
      const mid = Math.floor(totalSessions / 2);
      const earlyAvg =
        sortedLogs.slice(0, mid).reduce((a, b) => a + b.caughtEdgeCount, 0) / mid;
      const recentAvg =
        sortedLogs.slice(mid).reduce((a, b) => a + b.caughtEdgeCount, 0) /
        (totalSessions - mid);
      catchTrendLabel =
        recentAvg < earlyAvg
          ? '卡刃下降 ↓'
          : recentAvg > earlyAvg
            ? '卡刃上升 ↑'
            : '保持平稳 →';
    }

    // Top 3 observed faults (filter unknown fault IDs before slicing)
    const faultCounts = new Map<string, number>();
    for (const log of logs) {
      for (const fId of log.observedFaultIds) {
        faultCounts.set(fId, (faultCounts.get(fId) ?? 0) + 1);
      }
    }
    const topFaults = Array.from(faultCounts.entries())
      .map(([id, count]) => ({ fault: getFaultById(id), count }))
      .filter((x) => x.fault !== undefined)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    // Retention warnings
    const retentionWarnings = CASI_GOOFY_SKILL_TREE.filter((node) => {
      const ret = transferSummaries[node.id]?.retention;
      return ret === 'fading' || ret === 'needs-refresh';
    });

    return {
      totalSessions,
      avgCatch,
      catchTrendLabel,
      topFaults,
      retentionWarnings,
    };
  }, [logs, transferSummaries]);

  // Debrief form state
  const [logDate, setLogDate] = useState(todayIso);
  const [logSlope, setLogSlope] = useState<SlopeType>('green-gentle');
  const [logSnow, setLogSnow] = useState<SnowCondition>('groomed');
  const [logSuccess, setLogSuccess] = useState(75);
  const [logCatchCount, setLogCatchCount] = useState(0);
  const [selectedFaultIds, setSelectedFaultIds] = useState<string[]>([]);
  const [logNotes, setLogNotes] = useState('');

  // Copy & Import/Export status
  const [copiedMission, setCopiedMission] = useState(false);
  const [copyStatusNotice, setCopyStatusNotice] = useState<string | null>(null);
  const [logStatusNotice, setLogStatusNotice] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline edit & 2-step delete state for saved logs
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState(todayIso);
  const [editSlope, setEditSlope] = useState<SlopeType>('green-gentle');
  const [editSnow, setEditSnow] = useState<SnowCondition>('groomed');
  const [editSuccess, setEditSuccess] = useState(75);
  const [editCatchCount, setEditCatchCount] = useState(0);
  const [editFaultIds, setEditFaultIds] = useState<string[]>([]);
  const [editNotes, setEditNotes] = useState('');
  const [confirmDeleteLogId, setConfirmDeleteLogId] = useState<string | null>(
    null,
  );

  const showLogNotice = (msg: string) => {
    setLogStatusNotice(msg);
    setTimeout(() => setLogStatusNotice(null), 2800);
  };

  const startEditingLog = (log: OnSnowSessionLog) => {
    setConfirmDeleteLogId(null);
    setEditingLogId(log.id);
    setEditDate(log.dateIso);
    setEditSlope(log.slopeType);
    setEditSnow(log.snowCondition);
    setEditSuccess(log.successRatePct);
    setEditCatchCount(log.caughtEdgeCount);
    setEditFaultIds(log.observedFaultIds);
    setEditNotes(log.notes);
  };

  const toggleEditFault = (faultId: string) => {
    setEditFaultIds((prev) =>
      prev.includes(faultId)
        ? prev.filter((id) => id !== faultId)
        : [...prev, faultId],
    );
  };

  const handleSaveEditLog = (logId: string) => {
    updateOnSnowLog(logId, {
      dateIso: editDate || todayIso,
      slopeType: editSlope,
      snowCondition: editSnow,
      successRatePct: editSuccess,
      caughtEdgeCount: editCatchCount,
      observedFaultIds: editFaultIds,
      notes: editNotes.trim() || '雪场常规实操记录',
    });
    setEditingLogId(null);
    showLogNotice('已更新该条雪场实操记录，掌握度已同步重算。');
  };

  const handleConfirmDeleteLog = (logId: string) => {
    deleteOnSnowLog(logId);
    setConfirmDeleteLogId(null);
    if (editingLogId === logId) setEditingLogId(null);
    showLogNotice('已删除该条雪场实操记录，掌握度已同步重算。');
  };

  const handleSubmitLog = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    addOnSnowLog({
      skillId: skill.id,
      dateIso: logDate || todayIso,
      slopeType: logSlope,
      snowCondition: logSnow,
      successRatePct: logSuccess,
      caughtEdgeCount: logCatchCount,
      observedFaultIds: selectedFaultIds,
      notes: logNotes.trim() || '雪场常规实操记录',
    });
    setLogNotes('');
    setSelectedFaultIds([]);
    showLogNotice(`已保存「${skill.titleZh}」雪场实操记录并更新掌握度。`);
  };

  const toggleFormFault = (faultId: string) => {
    setSelectedFaultIds((prev) =>
      prev.includes(faultId)
        ? prev.filter((id) => id !== faultId)
        : [...prev, faultId],
    );
  };

  const handleCopyMission = async () => {
    const md = formatMissionAsMarkdown(mission);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = md;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedMission(true);
      setCopyStatusNotice('任务单已复制到剪贴板，可直接粘贴到备忘录或微信。');
      setTimeout(() => {
        setCopiedMission(false);
        setCopyStatusNotice(null);
      }, 2600);
    } else {
      setCopyStatusNotice('当前浏览器限制剪贴板访问，请使用下方「导出 JSON」或手动截图保存。');
    }
  };

  const handleExportJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      logs,
      cognitiveCompletedIds,
      onboardingCompleted,
      onboardingRecommendedSkillId,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `casi-goofy-archive-${todayIso}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setArchiveNotice({ type: 'ok', message: '已导出个人技能档案 JSON。' });
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const result = validateArchivePayload(parsed);
      if (!result.ok) {
        setArchiveNotice({ type: 'error', message: result.error });
        return;
      }
      importArchive(result.data);
      setArchiveNotice({
        type: 'ok',
        message: `成功导入 ${result.data.logs.length} 条雪场实操记录与 ${result.data.cognitiveCompletedIds.length} 项认知打卡。`,
      });
    } catch {
      setArchiveNotice({
        type: 'error',
        message: '导入失败：文件不是合法的 JSON 格式。',
      });
    }
  };

  const skillLogs = useMemo(
    () =>
      logs
        .filter((l) => l.skillId === skill.id)
        .slice()
        .reverse(),
    [logs, skill.id],
  );

  return (
    <div className="space-y-4">
      {/* 1. Auto-Generated Next On-Snow Mission Card */}
      <section className="rounded-xl border border-sky-500/40 bg-slate-900/75 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <Mountain className="h-4 w-4 text-sky-400" />
              下次雪场实战任务单（3 项闭环）
            </h2>
            <p className="text-[11px] text-slate-200">
              自动结合保持率衰减、前置路线进度与纠错清单生成
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyMission}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 sm:min-h-0 sm:px-2.5 sm:py-1"
          >
            {copiedMission ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-300" />
                已复制 Markdown
              </>
            ) : (
              <>
                <ClipboardCopy className="h-3.5 w-3.5" />
                复制任务单
              </>
            )}
          </button>
        </div>

        {copyStatusNotice && (
          <div
            role="status"
            className="mt-2 rounded-lg border border-sky-500/40 bg-sky-950/50 px-2.5 py-1.5 text-[11px] text-sky-200"
          >
            {copyStatusNotice}
          </div>
        )}

        <div className="mt-3 space-y-2">
          {mission.items.map((item) => (
            <div
              key={item.slot}
              className="rounded-lg border border-white/10 bg-slate-950/60 p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-sky-300">
                  {item.slotLabelZh}
                </span>
                {item.skillId && (
                  <button
                    type="button"
                    onClick={() => selectSkill(item.skillId!)}
                    className="inline-flex min-h-[44px] items-center rounded-lg border border-sky-400/50 bg-sky-500/15 px-3.5 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 sm:min-h-[32px] sm:px-2.5 sm:py-1 sm:text-[11px]"
                  >
                    定位此技能
                  </button>
                )}
              </div>
              <div className="mt-0.5 font-semibold text-slate-100">
                {item.titleZh}
              </div>
              <div className="text-[11px] text-slate-200">{item.subtitleZh}</div>
              <p className="mt-1 text-slate-200">
                <span className="text-sky-300">提示：</span>
                {item.cueZh}
              </p>
              <p className="mt-0.5 text-slate-200">
                <span className="text-emerald-300">雪场通关标准：</span>
                {item.krTargetZh}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Personal Skill Profile Overview */}
      <section className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="text-xs font-semibold text-slate-100">
            个人技能迁移档案总览
          </h3>
          <span className="text-[11px] tabular-nums text-slate-300">
            累计 {profileStats.totalSessions} 次实操 · 场均卡刃 {profileStats.avgCatch} ({profileStats.catchTrendLabel})
          </span>
        </div>

        {/* 5-Stage Progress Bars */}
        <div className="space-y-1.5">
          {stageProgress.map((sp) => (
            <div key={sp.stage} className="space-y-0.5 text-[11px]">
              <div className="flex justify-between text-slate-200">
                <span>{sp.stageLabel}</span>
                <span className="tabular-nums text-slate-300">
                  {sp.practicingOrAbove}/{sp.total} 实操 · {sp.mastered} 掌握
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all"
                  style={{ width: `${sp.completionPct}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Top 3 Faults & Retention Warnings */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-slate-900/75 p-2.5 text-[11px]">
            <div className="font-semibold text-slate-200">高频失误 Top 3</div>
            {profileStats.topFaults.length === 0 ? (
              <div className="mt-1 text-slate-300">尚无失误记录</div>
            ) : (
              <ul className="mt-1 space-y-1 text-slate-300">
                {profileStats.topFaults.map(({ fault, count }) => (
                  <li key={fault!.id} className="flex justify-between">
                    <span>{fault!.titleZh}</span>
                    <span className="tabular-nums text-rose-300">{count} 次</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-white/10 bg-slate-900/75 p-2.5 text-[11px]">
            <div className="flex items-center gap-1 font-semibold text-slate-200">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
              保持率衰减提醒
            </div>
            {profileStats.retentionWarnings.length === 0 ? (
              <div className="mt-1 text-emerald-300/90">暂无衰减预警</div>
            ) : (
              <ul className="mt-1 space-y-1 text-amber-200">
                {profileStats.retentionWarnings.slice(0, 3).map((node) => (
                  <li key={node.id} className="flex justify-between">
                    <span>{node.titleZh}</span>
                    <span className="tabular-nums">
                      {transferSummaries[node.id]?.daysSinceLastPractice} 天前
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 3. Enhanced On-Snow Debrief Form */}
      <form
        onSubmit={handleSubmitLog}
        className="space-y-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-slate-100">
              记录雪场复盘：{skill.titleZh}
            </h3>
            <p className="text-[11px] text-sky-300">
              {summary?.nextActionZh}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="text-[11px] text-slate-200">训练日期</span>
            <input
              type="date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-base tabular-nums text-slate-100 sm:min-h-0 sm:px-2 sm:text-xs"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-200">雪道坡度</span>
            <select
              value={logSlope}
              onChange={(e) => setLogSlope(e.target.value as SlopeType)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-base text-slate-100 sm:min-h-0 sm:px-2 sm:text-xs"
            >
              {(Object.keys(SLOPE_LABELS) as SlopeType[]).map((k) => (
                <option key={k} value={k}>
                  {SLOPE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-200">雪况环境</span>
            <select
              value={logSnow}
              onChange={(e) => setLogSnow(e.target.value as SnowCondition)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-base text-slate-100 sm:min-h-0 sm:px-2 sm:text-xs"
            >
              {(Object.keys(SNOW_LABELS) as SnowCondition[]).map((k) => (
                <option key={k} value={k}>
                  {SNOW_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-200">本次动作成功率</span>
              <span className="font-mono font-semibold tabular-nums text-emerald-300">
                {logSuccess}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={logSuccess}
              aria-valuetext={`成功率 ${logSuccess}%`}
              onChange={(e) => setLogSuccess(Number(e.target.value))}
              className="alpine-slider"
            />
          </label>
          <div>
            <span className="block text-[11px] text-slate-200">高危卡刃次数</span>
            <div className="mt-1 flex items-center gap-2">
              <button
                type="button"
                aria-label="减少卡刃次数"
                onClick={() => setLogCatchCount((c) => Math.max(0, c - 1))}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-600 bg-slate-950/80 text-base font-bold text-slate-100 transition hover:border-sky-400 sm:min-h-[34px] sm:min-w-[34px] sm:text-sm"
              >
                −
              </button>
              <span
                aria-live="polite"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950/60 py-2 text-center font-mono text-sm font-semibold tabular-nums text-slate-100 sm:py-1.5 sm:text-xs"
              >
                {logCatchCount} 次
              </span>
              <button
                type="button"
                aria-label="增加卡刃次数"
                onClick={() => setLogCatchCount((c) => Math.min(30, c + 1))}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-600 bg-slate-950/80 text-base font-bold text-slate-100 transition hover:border-sky-400 sm:min-h-[34px] sm:min-w-[34px] sm:text-sm"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Multi-select observed faults */}
        <div>
          <div className="mb-1.5 text-[11px] text-slate-200">
            本次观察到的典型失误（可多选）
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="本次观察到的典型失误"
          >
            {FAULT_CATALOG.map((f) => {
              const active = selectedFaultIds.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFormFault(f.id)}
                  className={`min-h-[40px] rounded-md border px-2.5 py-1.5 text-xs transition sm:min-h-0 sm:px-2 sm:py-1 sm:text-[11px] ${
                    active
                      ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                      : 'border-slate-700 bg-slate-950/60 text-slate-200 hover:border-slate-500'
                  }`}
                >
                  {f.titleZh}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block">
          <span className="text-[11px] text-slate-200">滑行复盘备注</span>
          <input
            type="text"
            value={logNotes}
            onChange={(e) => setLogNotes(e.target.value)}
            placeholder="例如：右脚先放平时入弯更顺，前刃切后刃还略紧张"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-base text-slate-100 placeholder:text-slate-400 sm:min-h-0 sm:text-xs"
          />
        </label>

        <button
          type="submit"
          className="min-h-[44px] w-full rounded-lg bg-emerald-500 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 sm:min-h-0 sm:py-2"
        >
          保存雪场实操记录（更新掌握度）
        </button>

        {logStatusNotice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1.5 text-[11px] text-emerald-200"
          >
            {logStatusNotice}
          </div>
        )}
      </form>

      {/* 4. Schema-Validated JSON Export / Import */}
      <section className="space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">
            本地档案备份与迁移（Schema 校验）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              导出 JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              导入 JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
              aria-label="导入技能档案 JSON 文件"
            />
          </div>
        </div>
        {archiveNotice && (
          <div
            role="status"
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${
              archiveNotice.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {archiveNotice.message}
          </div>
        )}
      </section>

      {/* 5. Skill Session History with Inline Edit & 2-Step Delete */}
      <section className="space-y-2">
        <div className="text-xs font-semibold text-slate-200">
          「{skill.titleZh}」历史雪场记录（{skillLogs.length} 条）
        </div>
        {skillLogs.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            尚无此技能的真实雪场实操记录。
          </div>
        ) : (
          skillLogs.map((l) => {
            const isEditing = editingLogId === l.id;
            const isConfirmingDelete = confirmDeleteLogId === l.id;

            if (isEditing) {
              return (
                <div
                  key={l.id}
                  className="space-y-2.5 rounded-lg border border-sky-400/50 bg-slate-900/85 p-3 text-xs text-slate-200"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-200">编辑实操记录</span>
                    <button
                      type="button"
                      onClick={() => setEditingLogId(null)}
                      aria-label="取消编辑"
                      className="rounded p-1 text-slate-300 hover:bg-white/10"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label className="block">
                      <span className="text-[11px] text-slate-200">日期</span>
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-xs tabular-nums text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-200">坡度</span>
                      <select
                        value={editSlope}
                        onChange={(e) => setEditSlope(e.target.value as SlopeType)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-xs text-slate-100"
                      >
                        {(Object.keys(SLOPE_LABELS) as SlopeType[]).map((k) => (
                          <option key={k} value={k}>
                            {SLOPE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-200">雪况</span>
                      <select
                        value={editSnow}
                        onChange={(e) => setEditSnow(e.target.value as SnowCondition)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-xs text-slate-100"
                      >
                        {(Object.keys(SNOW_LABELS) as SnowCondition[]).map((k) => (
                          <option key={k} value={k}>
                            {SNOW_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[11px] text-slate-200">
                        成功率 ({editSuccess}%)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={editSuccess}
                        onChange={(e) => setEditSuccess(Number(e.target.value))}
                        className="alpine-slider mt-1"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-200">卡刃次数</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={editCatchCount}
                        onChange={(e) =>
                          setEditCatchCount(
                            Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-xs tabular-nums text-slate-100"
                      />
                    </label>
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-200">
                      典型失误
                    </span>
                    <div
                      className="flex flex-wrap gap-1"
                      role="group"
                      aria-label="编辑观察到的典型失误"
                    >
                      {FAULT_CATALOG.map((f) => {
                        const active = editFaultIds.includes(f.id);
                        return (
                          <button
                            key={f.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleEditFault(f.id)}
                            className={`rounded border px-2 py-0.5 text-[11px] transition ${
                              active
                                ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                                : 'border-slate-700 bg-slate-950/60 text-slate-300'
                            }`}
                          >
                            {f.titleZh}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-[11px] text-slate-200">备注</span>
                    <input
                      type="text"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-xs text-slate-100"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingLogId(null)}
                      className="rounded-lg border border-slate-600 px-3 py-1 text-[11px] text-slate-200 hover:bg-white/5"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEditLog(l.id)}
                      className="rounded-lg bg-sky-400 px-3 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-300"
                    >
                      保存修改
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={l.id}
                className="rounded-lg border border-white/10 bg-slate-950/60 p-2.5 text-xs text-slate-200"
              >
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] tabular-nums text-slate-300">
                  <span>
                    {l.dateIso} · {SLOPE_LABELS[l.slopeType]} · {SNOW_LABELS[l.snowCondition]}
                  </span>
                  <span className="font-medium text-slate-100">
                    成功率 {l.successRatePct}% · 卡刃 {l.caughtEdgeCount} 次
                  </span>
                </div>
                <div className="mt-1 text-slate-200">{l.notes}</div>
                <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 border-t border-white/5 pt-2">
                  {isConfirmingDelete ? (
                    <>
                      <span className="mr-auto text-[11px] text-rose-300">
                        确定删除该记录？
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLogId(null)}
                        className="rounded-md border border-slate-600 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/5"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmDeleteLog(l.id)}
                        className="rounded-md bg-rose-500 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-400"
                      >
                        确认删除
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditingLog(l)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/75 px-2 py-0.5 text-[11px] text-slate-200 hover:border-sky-400"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLogId(null);
                          setConfirmDeleteLogId(l.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/75 px-2 py-0.5 text-[11px] text-rose-200 hover:border-rose-400"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        删除
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
