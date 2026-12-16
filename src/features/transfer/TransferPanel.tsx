import { type ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardCopy,
  Download,
  Mountain,
  ShieldAlert,
  Upload,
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
  const addOnSnowLog = useAppStore((s) => s.addOnSnowLog);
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

    // Trend comparing recent half vs earlier half
    let catchTrendLabel = '暂无趋势';
    if (totalSessions >= 2) {
      const mid = Math.floor(totalSessions / 2);
      const earlyAvg =
        logs.slice(0, mid).reduce((a, b) => a + b.caughtEdgeCount, 0) / mid;
      const recentAvg =
        logs.slice(mid).reduce((a, b) => a + b.caughtEdgeCount, 0) /
        (totalSessions - mid);
      catchTrendLabel =
        recentAvg < earlyAvg
          ? '卡刃下降 ↓'
          : recentAvg > earlyAvg
            ? '卡刃上升 ↑'
            : '保持平稳 →';
    }

    // Top 3 observed faults
    const faultCounts = new Map<string, number>();
    for (const log of logs) {
      for (const fId of log.observedFaultIds) {
        faultCounts.set(fId, (faultCounts.get(fId) ?? 0) + 1);
      }
    }
    const topFaults = Array.from(faultCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id, count]) => ({ fault: getFaultById(id), count }))
      .filter((x) => x.fault !== undefined);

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
  const [archiveNotice, setArchiveNotice] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleFormFault = (faultId: string) => {
    setSelectedFaultIds((prev) =>
      prev.includes(faultId)
        ? prev.filter((id) => id !== faultId)
        : [...prev, faultId],
    );
  };

  const handleCopyMission = async () => {
    const md = formatMissionAsMarkdown(mission);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMission(true);
      setTimeout(() => setCopiedMission(false), 2000);
    } catch {
      setArchiveNotice({
        type: 'error',
        message: '无法访问剪贴板，请手动复制或导出档案。',
      });
    }
  };

  const handleExportJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      logs,
      cognitiveCompletedIds,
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
            <p className="text-[11px] text-slate-300">
              自动结合保持率衰减、DAG 进度与纠错清单生成
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyMission}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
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
                    className="text-[11px] text-slate-300 underline decoration-slate-600 hover:text-sky-300"
                  >
                    定位此技能
                  </button>
                )}
              </div>
              <div className="mt-0.5 font-semibold text-slate-100">
                {item.titleZh}
              </div>
              <div className="text-[11px] text-slate-400">{item.subtitleZh}</div>
              <p className="mt-1 text-slate-200">
                <span className="text-sky-300">提示：</span>
                {item.cueZh}
              </p>
              <p className="mt-0.5 text-slate-300">
                <span className="text-emerald-300">目标（KR）：</span>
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
              <div className="flex justify-between text-slate-300">
                <span>{sp.stageLabel}</span>
                <span className="tabular-nums text-slate-400">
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
              <div className="mt-1 text-slate-400">尚无失误记录</div>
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
      <section className="space-y-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5 text-xs">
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
            <span className="text-[11px] text-slate-300">训练日期</span>
            <input
              type="date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs tabular-nums text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-300">雪道坡度</span>
            <select
              value={logSlope}
              onChange={(e) => setLogSlope(e.target.value as SlopeType)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {(Object.keys(SLOPE_LABELS) as SlopeType[]).map((k) => (
                <option key={k} value={k}>
                  {SLOPE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-300">雪况环境</span>
            <select
              value={logSnow}
              onChange={(e) => setLogSnow(e.target.value as SnowCondition)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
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
              <span className="text-slate-300">本次动作成功率</span>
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
          <label className="block">
            <span className="text-[11px] text-slate-300">高危卡刃次数</span>
            <input
              type="number"
              min={0}
              max={30}
              value={logCatchCount}
              onChange={(e) => setLogCatchCount(Math.max(0, Number(e.target.value)))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs tabular-nums text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            />
          </label>
        </div>

        {/* Multi-select observed faults */}
        <div>
          <div className="mb-1.5 text-[11px] text-slate-300">
            本次观察到的典型失误（可多选）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FAULT_CATALOG.map((f) => {
              const active = selectedFaultIds.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFormFault(f.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    active
                      ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                      : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {f.titleZh}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block">
          <span className="text-[11px] text-slate-300">滑行复盘备注</span>
          <input
            type="text"
            value={logNotes}
            onChange={(e) => setLogNotes(e.target.value)}
            placeholder="例如：右脚先放平时入弯更顺，前刃切后刃还略紧张"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          />
        </label>

        <button
          type="button"
          onClick={() => {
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
          }}
          className="w-full rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          保存雪场实操记录（更新掌握度）
        </button>
      </section>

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
              className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Download className="h-3.5 w-3.5" />
              导出 JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Upload className="h-3.5 w-3.5" />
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
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${
              archiveNotice.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {archiveNotice.message}
          </div>
        )}
      </section>

      {/* 5. Skill Session History */}
      <section className="space-y-1.5">
        <div className="text-xs font-semibold text-slate-300">
          「{skill.titleZh}」历史雪场记录（{skillLogs.length} 条）
        </div>
        {skillLogs.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            尚无此技能的真实雪场实操记录。
          </div>
        ) : (
          skillLogs.map((l) => (
            <div
              key={l.id}
              className="rounded-lg border border-white/10 bg-slate-950/60 p-2.5 text-xs text-slate-200"
            >
              <div className="flex flex-wrap justify-between gap-1 text-[11px] tabular-nums text-slate-400">
                <span>
                  {l.dateIso} · {SLOPE_LABELS[l.slopeType]} · {SNOW_LABELS[l.snowCondition]}
                </span>
                <span className="text-slate-200">
                  成功率 {l.successRatePct}% · 卡刃 {l.caughtEdgeCount} 次
                </span>
              </div>
              <div className="mt-1 text-slate-300">{l.notes}</div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
