import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ClipboardCopy,
  Eye,
  Mountain,
  NotebookPen,
  Sparkles,
} from 'lucide-react';
import { CASI_GOOFY_SKILL_TREE } from '@/domain/casiGoofyCurriculum';
import {
  buildPocketFieldAid,
  formatPocketFieldAidAsText,
} from '@/domain/transferEvaluation';
import { useAppStore } from '@/state/useAppStore';

export function TransferPanel() {
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const skillNotes = useAppStore((s) => s.skillNotes);
  const selectSkill = useAppStore((s) => s.selectSkill);
  const setSkillNote = useAppStore((s) => s.setSkillNote);
  const setPreviewErrorParams = useAppStore((s) => s.setPreviewErrorParams);
  const setCompareMode = useAppStore((s) => s.setCompareMode);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const requestScrollToTop = useAppStore((s) => s.requestScrollToTop);

  const card = useMemo(
    () => buildPocketFieldAid(selectedSkillId),
    [selectedSkillId],
  );
  const noteValue = skillNotes[card.skillId] ?? '';

  const [copiedCard, setCopiedCard] = useState(false);
  const [copyStatusNotice, setCopyStatusNotice] = useState<string | null>(null);
  const [noteSavedNotice, setNoteSavedNotice] = useState<string | null>(null);
  const noteTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setNoteSavedNotice(null);
    return () => {
      if (noteTimerRef.current !== null) {
        window.clearTimeout(noteTimerRef.current);
      }
    };
  }, [card.skillId]);

  const handleNoteChange = (nextNote: string) => {
    setSkillNote(card.skillId, nextNote);
    setNoteSavedNotice('已自动保存至本地随手记');
    if (noteTimerRef.current !== null) {
      window.clearTimeout(noteTimerRef.current);
    }
    noteTimerRef.current = window.setTimeout(() => {
      setNoteSavedNotice(null);
    }, 2200);
  };

  const handleCopyCard = async () => {
    const text = formatPocketFieldAidAsText(card, noteValue);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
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
      setCopiedCard(true);
      setCopyStatusNotice('口袋卡已复制到剪贴板，上缆车前可直接粘贴到手机备忘录。');
      window.setTimeout(() => {
        setCopiedCard(false);
        setCopyStatusNotice(null);
      }, 2600);
    } else {
      setCopyStatusNotice('当前浏览器限制剪贴板访问，建议直接截图保存本张口袋卡。');
    }
  };

  const handleViewRedLineIn3D = () => {
    setPreviewErrorParams(card.redLine.errorParams);
    setCompareMode('sideBySide');
    setActiveModule('lesson3d');
    requestScrollToTop();
  };

  return (
    <div className="space-y-3.5">
      {/* Header + Quick Skill Selector + Copy */}
      <div className="space-y-2.5 rounded-xl border border-white/10 bg-slate-900/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <Mountain className="h-4 w-4 text-sky-400" aria-hidden="true" />
              雪场随身口袋卡
            </h2>
            <p className="text-xs text-slate-200">
              上缆车前 10 秒速览 · 高对比度大按钮适配雪面强光
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyCard}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-sky-400/60 bg-sky-500/20 px-3.5 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30 sm:min-h-[36px] sm:px-3 sm:py-1.5"
          >
            {copiedCard ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                已复制口袋卡
              </>
            ) : (
              <>
                <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                复制口袋卡
              </>
            )}
          </button>
        </div>

        {/* Quick Skill Switcher + Jump to M1 */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">选择当前雪场口袋卡技能</span>
            <select
              value={card.skillId}
              onChange={(e) => selectSkill(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-600 bg-slate-950/80 px-2.5 py-1.5 text-sm font-medium text-slate-100 sm:min-h-[36px] sm:text-xs"
            >
              {CASI_GOOFY_SKILL_TREE.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.stageLabel} · {s.titleZh}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setActiveModule('curriculum')}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-sky-400/60 hover:text-white sm:min-h-[36px] sm:py-1.5"
          >
            <BookOpen className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            路线图
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
          <span className="text-sky-300">{card.stageLabel}</span>
          <span className="text-slate-500">·</span>
          <span className="tabular-nums text-slate-200">
            建议坡度 {card.recommendedSlopeDeg[0]}°–{card.recommendedSlopeDeg[1]}°
          </span>
        </div>

        {copyStatusNotice && (
          <div
            role="status"
            className="rounded-lg border border-sky-500/40 bg-sky-950/60 px-3 py-2 text-xs text-sky-100"
          >
            {copyStatusNotice}
          </div>
        )}
      </div>

      {/* 1. Core External-Focus Mantra */}
      <section
        aria-label="核心外焦点口诀"
        className="rounded-xl border border-sky-400/50 bg-sky-950/35 p-4 shadow-sm"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-300">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          1. 核心外焦点口诀
        </div>
        <p className="mt-2 text-base font-bold leading-relaxed text-slate-100">
          {card.mantraZh}
        </p>
        <p className="mt-2 text-xs text-slate-200">
          <span className="font-medium text-emerald-300">雪场自检目标：</span>
          {card.krGoalZh}
        </p>
      </section>

      {/* 2. 3 Actionable On-Snow Cues */}
      <section
        aria-label="3 条雪场可执行提示"
        className="rounded-xl border border-white/15 bg-slate-900/80 p-3.5"
      >
        <h3 className="text-xs font-semibold text-slate-100">
          2. 3 条雪场可执行提示
        </h3>
        <ol className="mt-2.5 space-y-2">
          {card.actionableCues.map((cue, idx) => (
            <li
              key={cue}
              className="flex items-start gap-2.5 rounded-lg border border-white/10 bg-slate-950/65 p-2.5 text-xs leading-relaxed text-slate-100"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/25 font-mono text-[11px] font-bold text-sky-200 tabular-nums">
                {idx + 1}
              </span>
              <span>{cue}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* 3. 1 Catch-Edge Red Line + One-Click 3D Fault Comparison */}
      <section
        aria-label="防卡刃红线预警"
        className="space-y-2.5 rounded-xl border border-rose-500/60 bg-rose-950/35 p-3.5"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>3. 防卡刃红线：{card.redLine.titleZh}</span>
        </div>
        <div className="space-y-1.5 text-xs leading-relaxed text-slate-100">
          <p>
            <span className="font-semibold text-rose-300">危险后果：</span>
            {card.redLine.krRiskZh}
          </p>
          <p className="text-slate-200">
            <span className="font-semibold text-amber-300">动作根因：</span>
            {card.redLine.kpWarningZh}
          </p>
          <p className="text-slate-200">
            <span className="font-semibold text-emerald-300">即时纠偏：</span>
            {card.redLine.correctiveDrillZh}
          </p>
        </div>
        <button
          type="button"
          onClick={handleViewRedLineIn3D}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-rose-400/70 bg-rose-500/25 px-3.5 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35"
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          在 3D 中看此错误（并排对照）
        </button>
      </section>

      {/* 4. Optional Personal Scratchpad Note */}
      <section
        aria-label="我的随手记"
        className="space-y-2 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`pocket-note-${card.skillId}`}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-100"
          >
            <NotebookPen className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
            4. 我的随手记（可选）
          </label>
          <span
            role="status"
            aria-live="polite"
            className="text-[11px] text-emerald-300"
          >
            {noteSavedNotice ?? ''}
          </span>
        </div>
        <textarea
          id={`pocket-note-${card.skillId}`}
          rows={3}
          maxLength={1000}
          value={noteValue}
          onChange={(e) => handleNoteChange(e.target.value)}
          placeholder="写下你对这个动作的个人体感口诀，例如：右脚先放平再换刃，视线看远处…"
          className="w-full rounded-lg border border-slate-600 bg-slate-950/75 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 sm:text-xs"
        />
        <p className="text-[11px] text-slate-300">
          按技能自动保存在当前浏览器本地，随时回看。
        </p>
      </section>
    </div>
  );
}
