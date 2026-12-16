import { useEffect, useMemo, useRef } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Columns2,
  Flame,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { interpolateSkillKeyframes } from '@/domain/biomechanicsEngine';
import { getSkillBookmarkStatus, getSkillById } from '@/domain/casiGoofyCurriculum';
import type { CompareMode, PlaybackSpeed, SkillBookmarkStatus } from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

const SPEED_OPTIONS: PlaybackSpeed[] = [0.25, 0.5, 1];

const COMPARE_OPTIONS: { id: CompareMode; label: string }[] = [
  { id: 'standard', label: '标准示范' },
  { id: 'error', label: '错误示范' },
  { id: 'sideBySide', label: '同屏并排对照' },
];

export function Lesson3DPanel() {
  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const timelineT = useAppStore((s) => s.timelineT);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const loopPlayback = useAppStore((s) => s.loopPlayback);
  const compareMode = useAppStore((s) => s.compareMode);
  const skillBookmarks = useAppStore((s) => s.skillBookmarks);

  const setTimelineT = useAppStore((s) => s.setTimelineT);
  const setIsPlaying = useAppStore((s) => s.setIsPlaying);
  const setPlaybackSpeed = useAppStore((s) => s.setPlaybackSpeed);
  const setLoopPlayback = useAppStore((s) => s.setLoopPlayback);
  const setCompareMode = useAppStore((s) => s.setCompareMode);
  const setSkillBookmark = useAppStore((s) => s.setSkillBookmark);

  const skill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);
  const interpolated = useMemo(
    () => interpolateSkillKeyframes(skill, timelineT),
    [skill, timelineT],
  );
  const bookmarkStatus = getSkillBookmarkStatus(skillBookmarks, skill.id);

  // Smooth requestAnimationFrame timeline driver when playing
  const lastTsRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPlaying) {
      lastTsRef.current = null;
      return;
    }

    let rafId = 0;
    const baseDurationSec = 4.5; // 1.0x completes a full cycle in 4.5s

    const tick = (now: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = now;
      }
      const dtSec = Math.min((now - lastTsRef.current) / 1000, 0.1);
      lastTsRef.current = now;

      const state = useAppStore.getState();
      const nextT = state.timelineT + (dtSec * state.playbackSpeed) / baseDurationSec;

      if (nextT >= 1) {
        if (state.loopPlayback) {
          state.setTimelineT(nextT - 1);
          rafId = requestAnimationFrame(tick);
        } else {
          state.setTimelineT(1);
          state.setIsPlaying(false);
        }
      } else {
        state.setTimelineT(nextT);
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const stepFrame = (delta: number) => {
    setIsPlaying(false);
    setTimelineT(Math.max(0, Math.min(1, timelineT + delta)));
  };

  const handleTogglePlay = () => {
    if (!isPlaying && timelineT >= 0.999) {
      setTimelineT(0);
    }
    setIsPlaying(!isPlaying);
  };

  return (
    <div className="space-y-4">
      {/* Skill Title & External Focus */}
      <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-sky-300">
          <span>{skill.stageLabel}</span>
          <span className="tabular-nums text-slate-300">
            阶段进度 {Math.round(timelineT * 100)}%
          </span>
        </div>
        <h2 className="mt-0.5 text-base font-semibold text-slate-100">
          {skill.titleZh}
          <span className="ml-2 text-xs font-normal text-slate-400">{skill.titleEn}</span>
        </h2>
        <p className="mt-1.5 text-xs text-slate-200">
          <span className="font-medium text-sky-300">外部注意提示：</span>
          {skill.externalFocusCue}
        </p>
      </div>

      {/* 3-Way Comparison Mode Selector */}
      <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Columns2 className="h-3.5 w-3.5 text-sky-400" />
            3D 动作对比模式
          </span>
          <span className="text-[11px] text-slate-400">支持同步播放时间轴</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="动作对比模式">
          {COMPARE_OPTIONS.map((opt) => {
            const active = compareMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCompareMode(opt.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? opt.id === 'standard'
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-rose-400 bg-rose-500/20 text-rose-200'
                    : 'border-white/10 bg-slate-900/75 text-slate-300 hover:border-slate-500'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {compareMode === 'sideBySide' && (
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-slate-200">
            <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
            <span>天蓝 = 标准示范</span>
            <span className="text-slate-500">·</span>
            <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
            <span>玫红 = 典型错误</span>
          </div>
        )}
        {compareMode !== 'standard' && (
          <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-200">
            <span className="font-semibold text-rose-300">典型错误对照：</span>
            {skill.commonErrorLabel}
          </p>
        )}
      </div>

      {/* Timeline Playback Bar */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-pressed={isPlaying}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              onClick={() => stepFrame(-0.05)}
              aria-label="后退 5%"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-200 hover:border-slate-500"
            >
              <SkipBack className="h-3.5 w-3.5" />
              -5%
            </button>
            <button
              type="button"
              onClick={() => stepFrame(0.05)}
              aria-label="前进 5%"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-200 hover:border-slate-500"
            >
              +5%
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div
              className="flex rounded-lg border border-slate-700 bg-slate-950/60 p-0.5"
              role="group"
              aria-label="播放速度"
            >
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  aria-pressed={playbackSpeed === sp}
                  onClick={() => setPlaybackSpeed(sp)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition ${
                    playbackSpeed === sp
                      ? 'bg-sky-500/25 text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={loopPlayback}
              aria-label="循环播放"
              onClick={() => setLoopPlayback(!loopPlayback)}
              className={`rounded-lg border p-1.5 transition ${
                loopPlayback
                  ? 'border-sky-400/60 bg-sky-500/20 text-sky-300'
                  : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Scrubber */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-sky-300">{interpolated.phaseLabel}</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-300">
              t = {Math.round(timelineT * 100)}%
            </span>
          </div>
          <div className="relative pt-1">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={timelineT}
              aria-label="3D 动作时间轴进度"
              aria-valuetext={`${Math.round(timelineT * 100)}% ${interpolated.phaseLabel}`}
              onChange={(e) => {
                setIsPlaying(false);
                setTimelineT(Number(e.target.value));
              }}
              className="alpine-slider"
            />
            <div className="pointer-events-none relative mt-1 h-2" aria-hidden="true">
              {skill.keyframes.map((kf, idx) => (
                <span
                  key={kf.label}
                  className={`absolute top-0 h-1.5 w-1 -translate-x-1/2 rounded-full ${
                    interpolated.activeKeyframeIndex === idx ? 'bg-sky-400' : 'bg-slate-500'
                  }`}
                  style={{ left: `${kf.t * 100}%` }}
                />
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-300">{interpolated.cue}</p>
        </div>
      </div>

      {/* Clickable Keyframe Pills */}
      <div className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          关键动作分解帧（点击定位）
        </h3>
        <div className="space-y-2">
          {skill.keyframes.map((kf, idx) => {
            const active = interpolated.activeKeyframeIndex === idx;
            return (
              <button
                key={kf.label}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => {
                  setIsPlaying(false);
                  setTimelineT(kf.t);
                }}
                className={`w-full rounded-lg border p-3 text-left transition ${
                  active
                    ? 'border-sky-400 bg-sky-500/15'
                    : 'border-white/10 bg-slate-950/60 hover:border-slate-500'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className={active ? 'text-sky-200' : 'text-sky-300'}>
                    {idx + 1}. {kf.label}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    t = {Math.round(kf.t * 100)}%
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300">{kf.cue}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lightweight Personal Study Bookmark Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-slate-950/60 p-3">
        <div className="text-xs text-slate-300">
          <div className="font-medium text-slate-100">个人学习标记</div>
          <div className="text-[11px] text-slate-300">
            随手记录本节学习状态，方便回看与上雪前重点复习。
          </div>
        </div>
        <div
          className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 p-0.5"
          role="group"
          aria-label={`设置「${skill.titleZh}」学习标记`}
        >
          {(
            [
              {
                id: 'unseen',
                label: '未看',
                icon: Bookmark,
                activeClass: 'border-slate-500 bg-slate-700/80 text-white',
              },
              {
                id: 'studied',
                label: '已学',
                icon: CheckCircle2,
                activeClass: 'border-emerald-400 bg-emerald-500/20 text-emerald-200',
              },
              {
                id: 'focus',
                label: '重点练',
                icon: Flame,
                activeClass: 'border-amber-400 bg-amber-500/20 text-amber-200',
              },
            ] as {
              id: SkillBookmarkStatus;
              label: string;
              icon: typeof Bookmark;
              activeClass: string;
            }[]
          ).map((opt) => {
            const Icon = opt.icon;
            const active = bookmarkStatus === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSkillBookmark(skill.id, opt.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? opt.activeClass
                    : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
