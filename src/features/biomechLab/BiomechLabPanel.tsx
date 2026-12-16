import { useMemo, useState } from 'react';
import { AlertTriangle, FlaskConical, Gauge, RotateCcw, Sliders, Target } from 'lucide-react';
import { DEFAULT_GOOFY_NEUTRAL_PARAMS } from '@/domain/biomechanicsEngine';
import { getSkillById } from '@/domain/casiGoofyCurriculum';
import type {
  ActiveEdge,
  BiomechControlParams,
  BiomechSimulationResult,
  ComEccentricity,
  QuadrantPressure,
} from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface BiomechLabPanelProps {
  activeParams: BiomechControlParams;
  simulation: BiomechSimulationResult;
}

type LabTab = 'presets' | 'sliders' | 'heatmap';

interface LabPreset {
  id: string;
  label: string;
  caption: string;
  params: BiomechControlParams;
}

const CAUSAL_PRESETS: LabPreset[] = [
  {
    id: 'fear-backseat',
    label: '恐惧后坐实验',
    caption: '重心压左脚(-X) → 板头失压发飘',
    params: {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      slopeAngleDeg: 12,
      comForeAft: -0.68,
      comLateral: 0.25,
      kneeFlexion: 0.34,
      edgeAngleDeg: 15,
      boardHeadingDeg: 22,
      speedMps: 4.2,
    },
  },
  {
    id: 'downhill-catch',
    label: '下坡刃卡刃实验',
    caption: '向右斜滑却切前刃(-Z) → 瞬间卡刃',
    params: {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      slopeAngleDeg: 11,
      comForeAft: 0,
      comLateral: -0.1,
      kneeFlexion: 0.24,
      hipHinge: 0.45,
      edgeAngleDeg: -14,
      boardHeadingDeg: 78,
      speedMps: 4.6,
    },
  },
  {
    id: 'hip-hinge-vs-knee',
    label: '折髋撅臀 vs 屈膝立刃',
    caption: '弯腰不屈膝 → 前刃支撑失稳',
    params: {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      slopeAngleDeg: 11,
      comForeAft: 0.05,
      comLateral: -0.22,
      kneeFlexion: 0.18,
      hipHinge: 0.74,
      edgeAngleDeg: -22,
      boardHeadingDeg: -65,
      speedMps: 3.0,
    },
  },
  {
    id: 'torsional-entry',
    label: '前脚先放平拧板入弯',
    caption: '右脚先产生 -10° 拧板 → 顺畅下滚落线',
    params: {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      slopeAngleDeg: 11,
      comForeAft: 0.34,
      comLateral: 0.12,
      kneeFlexion: 0.48,
      hipHinge: 0.12,
      edgeAngleDeg: 6,
      torsionalTwistDeg: -10,
      boardHeadingDeg: 20,
      speedMps: 4.2,
    },
  },
  {
    id: 'counter-rotation-whip',
    label: '上半身反拧甩尾实验',
    caption: '肩部反拧 -34° → 板尾横扫搓雪、难以衔接下一弯',
    params: {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      slopeAngleDeg: 12,
      comForeAft: 0.08,
      comLateral: 0.35,
      kneeFlexion: 0.36,
      hipHinge: 0.2,
      edgeAngleDeg: 20,
      torsionalTwistDeg: 0,
      upperBodyCounterRotationDeg: -34,
      boardHeadingDeg: 45,
      speedMps: 4.2,
    },
  },
];

interface SliderConfig {
  key: keyof BiomechControlParams;
  label: string;
  leftPolarity: string;
  rightPolarity: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

interface SliderGroup {
  id: string;
  title: string;
  items: SliderConfig[];
}

const SLIDER_GROUPS: SliderGroup[] = [
  {
    id: 'stance',
    title: '站姿重心',
    items: [
      {
        key: 'comForeAft',
        label: '重心前后偏移',
        leftPolarity: '左脚/板尾 -X',
        rightPolarity: '右脚/板头 +X',
        min: -1,
        max: 1,
        step: 0.05,
        unit: '',
      },
      {
        key: 'comLateral',
        label: '重心内外侧倾',
        leftPolarity: '前刃 -Z',
        rightPolarity: '后刃 +Z',
        min: -1,
        max: 1,
        step: 0.05,
        unit: '',
      },
      {
        key: 'kneeFlexion',
        label: '膝踝屈曲缓冲',
        leftPolarity: '僵直 0',
        rightPolarity: '深蹲 1',
        min: 0,
        max: 1,
        step: 0.02,
        unit: '',
      },
      {
        key: 'hipHinge',
        label: '折髋弯腰程度',
        leftPolarity: '直立对齐 0',
        rightPolarity: '折髋撅臀 1',
        min: 0,
        max: 1,
        step: 0.02,
        unit: '',
      },
    ],
  },
  {
    id: 'edge',
    title: '板刃与拧板',
    items: [
      {
        key: 'edgeAngleDeg',
        label: '雪板立刃角',
        leftPolarity: '前刃左转 -55°',
        rightPolarity: '后刃右转 +55°',
        min: -55,
        max: 55,
        step: 1,
        unit: '°',
      },
      {
        key: 'torsionalTwistDeg',
        label: '拧板扭转（前脚相对后脚）',
        leftPolarity: '右脚偏前刃 -15°',
        rightPolarity: '右脚偏后刃 +15°',
        min: -15,
        max: 15,
        step: 1,
        unit: '°',
      },
      {
        key: 'upperBodyCounterRotationDeg',
        label: '上半身反拧',
        leftPolarity: '-45°',
        rightPolarity: '+45°',
        min: -45,
        max: 45,
        step: 1,
        unit: '°',
      },
    ],
  },
  {
    id: 'slope',
    title: '坡度、航向与速度',
    items: [
      {
        key: 'slopeAngleDeg',
        label: '雪道坡度',
        leftPolarity: '平地 0°',
        rightPolarity: '陡坡 30°',
        min: 0,
        max: 30,
        step: 1,
        unit: '°',
      },
      {
        key: 'boardHeadingDeg',
        label: '板头相对滚落线夹角',
        leftPolarity: '左横板 -90°',
        rightPolarity: '右横板 +90°',
        min: -90,
        max: 90,
        step: 2,
        unit: '°',
      },
      {
        key: 'speedMps',
        label: '滑行速度 (m/s)',
        leftPolarity: '静止 0',
        rightPolarity: '高速 12 m/s',
        min: 0,
        max: 12,
        step: 0.2,
        unit: ' m/s',
      },
    ],
  },
];

function formatSliderValue(cfg: SliderConfig, val: number): string {
  if (cfg.key === 'comForeAft') {
    const pct = Math.round(val * 100);
    if (pct === 0) return '居中 0%';
    return pct > 0 ? `偏板头 +${pct}%` : `偏板尾 ${pct}%`;
  }
  if (cfg.key === 'comLateral') {
    const pct = Math.round(val * 100);
    if (pct === 0) return '居中 0%';
    return pct > 0 ? `偏后刃 +${pct}%` : `偏前刃 ${pct}%`;
  }
  if (cfg.key === 'kneeFlexion') {
    return `屈膝 ${Math.round(val * 100)}%`;
  }
  if (cfg.key === 'hipHinge') {
    return `折髋 ${Math.round(val * 100)}%`;
  }
  return `${val > 0 && cfg.min < 0 ? `+${val}` : val}${cfg.unit}`;
}

function heatBlobStops(pct: number): {
  core: string;
  mid: string;
  outer: string;
  opacity: number;
  radius: number;
} {
  const norm = Math.max(0, Math.min(1, pct / 48));
  const radius = 16 + norm * 24;
  const opacity = 0.25 + norm * 0.72;
  if (pct >= 32) {
    return { core: '#fef08a', mid: '#f97316', outer: '#ef4444', opacity, radius };
  }
  if (pct >= 20) {
    return { core: '#fde047', mid: '#f59e0b', outer: '#ea580c', opacity, radius };
  }
  return {
    core: '#67e8f9',
    mid: '#38bdf8',
    outer: '#0284c7',
    opacity: Math.max(0.24, opacity * 0.85),
    radius,
  };
}

/**
 * Dual-Foot Sole Heat-Blob Visualization inside the contoured Goofy snowboard outline:
 * - Left = Tail (-X, Rear Left Foot at -9° duck stance)
 * - Right = Nose (+X, Lead Right Foot at +15° duck stance)
 * - Top = Toe Edge (-Z), Bottom = Heel Edge (+Z)
 */
function DualFootBoardHeatmap({
  quadrantPressure,
  comEccentricity,
  activeEdge,
}: {
  quadrantPressure: QuadrantPressure;
  comEccentricity: ComEccentricity;
  activeEdge: ActiveEdge;
}) {
  const rearToe = heatBlobStops(quadrantPressure.rearToe);
  const rearHeel = heatBlobStops(quadrantPressure.rearHeel);
  const frontToe = heatBlobStops(quadrantPressure.frontToe);
  const frontHeel = heatBlobStops(quadrantPressure.frontHeel);

  // Map COM eccentricity [-1..1] onto board interior
  const comX = 160 + comEccentricity.foreAftRatio * 74;
  const comY = 66 + comEccentricity.lateralRatio * 28;

  // Contoured Goofy snowboard silhouette path (sidecut waist + rounded tail/nose)
  const boardPath =
    'M 52 24 Q 160 32 268 24 C 304 24 308 108 268 108 Q 160 100 52 108 C 12 108 16 24 52 24 Z';

  // Contoured snowboard boot sole outline centered at (0, 0), toe toward -Y (-Z), heel toward +Y (+Z)
  const bootSolePath =
    'M -12 -28 C -14 -34 14 -34 12 -28 C 15 -14 11 -2 10 8 C 11 18 11 30 0 31 C -11 30 -11 18 -10 8 C -11 -2 -15 -14 -12 -28 Z';

  return (
    <svg
      viewBox="0 0 320 132"
      className="h-auto w-full select-none"
      role="img"
      aria-label={`双脚鞋底压力热图：后脚前刃 ${quadrantPressure.rearToe}%，前脚右脚前刃 ${quadrantPressure.frontToe}%，后脚后刃 ${quadrantPressure.rearHeel}%，前脚右脚后刃 ${quadrantPressure.frontHeel}%`}
    >
      <defs>
        <clipPath id="goofy-board-clip">
          <path d={boardPath} />
        </clipPath>
        <filter id="sole-heat-blur" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6.5" />
        </filter>
        <radialGradient id="heat-rear-toe" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={rearToe.core} stopOpacity="0.95" />
          <stop offset="48%" stopColor={rearToe.mid} stopOpacity="0.68" />
          <stop offset="100%" stopColor={rearToe.outer} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="heat-rear-heel" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={rearHeel.core} stopOpacity="0.95" />
          <stop offset="48%" stopColor={rearHeel.mid} stopOpacity="0.68" />
          <stop offset="100%" stopColor={rearHeel.outer} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="heat-front-toe" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={frontToe.core} stopOpacity="0.95" />
          <stop offset="48%" stopColor={frontToe.mid} stopOpacity="0.68" />
          <stop offset="100%" stopColor={frontToe.outer} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="heat-front-heel" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={frontHeel.core} stopOpacity="0.95" />
          <stop offset="48%" stopColor={frontHeel.mid} stopOpacity="0.68" />
          <stop offset="100%" stopColor={frontHeel.outer} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Snowboard Base Deck Silhouette */}
      <path d={boardPath} fill="#070d1b" stroke="#334155" strokeWidth="1.6" />

      {/* Subtle Board Centerlines & Active Edge Rails */}
      <g clipPath="url(#goofy-board-clip)">
        <line
          x1="16"
          y1="66"
          x2="304"
          y2="66"
          stroke="#1e293b"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <line
          x1="160"
          y1="20"
          x2="160"
          y2="112"
          stroke="#1e293b"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Organic Radial Thermal Heat-Glow Blobs under the 4 anatomical contact zones */}
        <g filter="url(#sole-heat-blur)">
          {/* Rear Foot (Left, -X) Toe (-Z) & Heel (+Z) */}
          <ellipse
            cx="104"
            cy="46"
            rx={rearToe.radius * 1.15}
            ry={rearToe.radius * 0.88}
            fill="url(#heat-rear-toe)"
            opacity={rearToe.opacity}
          />
          <ellipse
            cx="111"
            cy="86"
            rx={rearHeel.radius * 1.15}
            ry={rearHeel.radius * 0.88}
            fill="url(#heat-rear-heel)"
            opacity={rearHeel.opacity}
          />
          {/* Front Lead Foot (Right, +X) Toe (-Z) & Heel (+Z) */}
          <ellipse
            cx="218"
            cy="46"
            rx={frontToe.radius * 1.15}
            ry={frontToe.radius * 0.88}
            fill="url(#heat-front-toe)"
            opacity={frontToe.opacity}
          />
          <ellipse
            cx="207"
            cy="86"
            rx={frontHeel.radius * 1.15}
            ry={frontHeel.radius * 0.88}
            fill="url(#heat-front-heel)"
            opacity={frontHeel.opacity}
          />
        </g>

        {/* Active Edge Rail Glows (-Z Toe Top = Emerald, +Z Heel Bottom = Orange) */}
        <path
          d="M 52 24 Q 160 32 268 24"
          fill="none"
          stroke={activeEdge === 'toe' ? '#10b981' : '#1e293b'}
          strokeWidth={activeEdge === 'toe' ? '3.5' : '1.4'}
          strokeLinecap="round"
        />
        <path
          d="M 52 108 Q 160 100 268 108"
          fill="none"
          stroke={activeEdge === 'heel' ? '#f97316' : '#1e293b'}
          strokeWidth={activeEdge === 'heel' ? '3.5' : '1.4'}
          strokeLinecap="round"
        />

        {/* Nose (+X) Directional Chevron */}
        <path
          d="M 276 58 L 288 66 L 276 74"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.8"
        />
      </g>

      {/* Angled Goofy Rear Boot Footprint (Left Foot, -9° duck stance) */}
      <g transform="translate(108, 66) rotate(-9)">
        <path
          d={bootSolePath}
          fill="rgba(15, 23, 42, 0.34)"
          stroke="#94a3b8"
          strokeOpacity="0.72"
          strokeWidth="1.25"
        />
        <line
          x1="-8"
          y1="-8"
          x2="8"
          y2="-8"
          stroke="#94a3b8"
          strokeOpacity="0.35"
          strokeWidth="1"
        />
        <line
          x1="-7"
          y1="12"
          x2="7"
          y2="12"
          stroke="#94a3b8"
          strokeOpacity="0.35"
          strokeWidth="1"
        />
        <text x="0" y="3" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontWeight="600">
          左
        </text>
      </g>

      {/* Angled Goofy Lead Boot Footprint (Right Foot, +15° duck stance) */}
      <g transform="translate(212, 66) rotate(15)">
        <path
          d={bootSolePath}
          fill="rgba(15, 23, 42, 0.34)"
          stroke="#38bdf8"
          strokeOpacity="0.88"
          strokeWidth="1.35"
        />
        <line x1="-8" y1="-8" x2="8" y2="-8" stroke="#38bdf8" strokeOpacity="0.4" strokeWidth="1" />
        <line x1="-7" y1="12" x2="7" y2="12" stroke="#38bdf8" strokeOpacity="0.4" strokeWidth="1" />
        <text x="0" y="3" textAnchor="middle" fill="#bae6fd" fontSize="8" fontWeight="600">
          右
        </text>
      </g>

      {/* Live Glowing Amber COM Dot on Board */}
      <circle
        cx={comX}
        cy={comY}
        r="7.5"
        fill="none"
        stroke="#f59e0b"
        strokeOpacity="0.55"
        strokeWidth="1.2"
      />
      <circle cx={comX} cy={comY} r="3.8" fill="#fbbf24" stroke="#0f172a" strokeWidth="1" />
    </svg>
  );
}

export function BiomechLabPanel({ activeParams, simulation }: BiomechLabPanelProps) {
  const [labTab, setLabTab] = useState<LabTab>('heatmap');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const selectedSkillId = useAppStore((s) => s.selectedSkillId);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const updateParam = useAppStore((s) => s.updateParam);
  const setParams = useAppStore((s) => s.setParams);
  const resetParamsToSkill = useAppStore((s) => s.resetParamsToSkill);

  const activeSkill = useMemo(() => getSkillById(selectedSkillId), [selectedSkillId]);

  const { quadrantPressure, comEccentricity } = simulation;
  const comDotX = 50 + comEccentricity.foreAftRatio * 26;
  const comDotY = 50 + comEccentricity.lateralRatio * 26;
  const maxQuadVal = Math.max(
    quadrantPressure.rearToe,
    quadrantPressure.frontToe,
    quadrantPressure.rearHeel,
    quadrantPressure.frontHeel,
  );
  const maxQuadKey =
    quadrantPressure.frontToe === maxQuadVal
      ? 'frontToe'
      : quadrantPressure.frontHeel === maxQuadVal
        ? 'frontHeel'
        : quadrantPressure.rearToe === maxQuadVal
          ? 'rearToe'
          : 'rearHeel';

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

      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">交互式生物力学实验室</h2>
          <p className="text-xs text-slate-300">姿态 → 4 象限压力 → 雪道轨迹与卡刃风险</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActivePresetId(null);
            resetParamsToSkill();
            setResetNotice(`已重置为「${activeSkill.titleZh}」标准姿态参数。`);
            setTimeout(() => setResetNotice(null), 2400);
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900/75 px-2.5 py-1 text-xs text-slate-200 transition hover:border-sky-400/60 hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          重置
        </button>
      </div>

      {resetNotice && (
        <div
          role="status"
          className="rounded-lg border border-sky-500/40 bg-sky-950/50 px-2.5 py-1.5 text-[11px] text-sky-200"
        >
          {resetNotice}
        </div>
      )}

      {/* Compact 4-Metric Telemetry Strip visible across all 3 tabs */}
      <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
        <div className="rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-2">
          <div className="text-[10px] text-slate-300">前后脚 (右/左)</div>
          <div className="mt-0.5 font-semibold text-sky-300">
            {simulation.frontFootPressurePct}% / {simulation.rearFootPressurePct}%
          </div>
        </div>
        <div
          className={`rounded-lg border px-2.5 py-2 ${
            simulation.catchEdgeRisk >= 60
              ? 'border-rose-500/50 bg-rose-950/40'
              : 'border-white/10 bg-slate-900/80'
          }`}
        >
          <div className="text-[10px] text-slate-300">卡刃风险</div>
          <div
            className={`mt-0.5 flex items-center gap-1 font-semibold ${
              simulation.catchEdgeRisk >= 60 ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {simulation.catchEdgeRisk >= 60 && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{simulation.catchEdgeRisk}%</span>
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-2">
          <div className="text-[10px] text-slate-300">抓地 / 平衡</div>
          <div className="mt-0.5 font-semibold text-white">
            {simulation.edgeGripScore} / {simulation.balanceScore}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-900/80 px-2.5 py-2">
          <div className="text-[10px] text-slate-300">预计轨迹</div>
          <div className="mt-0.5 font-semibold text-white">
            {simulation.turnRadiusM ? `R = ${simulation.turnRadiusM} m` : '直滑下坡'}
          </div>
        </div>
      </div>

      {/* Crisp External-Focus Cue Pill */}
      <div className="flex items-start gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs">
        <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
        <div className="min-w-0 leading-snug text-emerald-100">
          <span className="mr-1.5 font-semibold text-emerald-300">外焦点口诀</span>
          <span>{activeSkill.externalFocusCue}</span>
        </div>
      </div>

      {/* 3-Tab Progressive Disclosure Segmented Switcher */}
      <div
        className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-slate-900/80 p-1"
        role="tablist"
        aria-label="生物力学实验室分区"
      >
        <button
          id="lab-tab-heatmap"
          type="button"
          role="tab"
          aria-selected={labTab === 'heatmap'}
          aria-controls="lab-panel-heatmap"
          onClick={() => setLabTab('heatmap')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            labTab === 'heatmap'
              ? 'bg-sky-400 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
          压力热图
        </button>
        <button
          id="lab-tab-presets"
          type="button"
          role="tab"
          aria-selected={labTab === 'presets'}
          aria-controls="lab-panel-presets"
          onClick={() => setLabTab('presets')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            labTab === 'presets'
              ? 'bg-sky-400 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
          实验预设
        </button>
        <button
          id="lab-tab-sliders"
          type="button"
          role="tab"
          aria-selected={labTab === 'sliders'}
          aria-controls="lab-panel-sliders"
          onClick={() => setLabTab('sliders')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            labTab === 'sliders'
              ? 'bg-sky-400 text-slate-950 shadow-sm'
              : 'text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
          参数精调
        </button>
      </div>

      {/* TAB 1: Causal Experiment Presets */}
      {labTab === 'presets' && (
        <div
          id="lab-panel-presets"
          role="tabpanel"
          aria-labelledby="lab-tab-presets"
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-2">
            {CAUSAL_PRESETS.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setActivePresetId(preset.id);
                    setParams(preset.params);
                  }}
                  className={`rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-sky-400 bg-sky-500/15'
                      : 'border-white/10 bg-slate-900/75 hover:border-sky-400/50 hover:bg-slate-800/80'
                  }`}
                >
                  <div className="text-xs font-semibold text-white">{preset.label}</div>
                  <div className="mt-1 text-[11px] text-slate-300">{preset.caption}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Grouped Precision Sliders */}
      {labTab === 'sliders' && (
        <div
          id="lab-panel-sliders"
          role="tabpanel"
          aria-labelledby="lab-tab-sliders"
          className="space-y-3"
        >
          {SLIDER_GROUPS.map((group) => (
            <div
              key={group.id}
              className="space-y-3 rounded-xl border border-white/10 bg-slate-900/75 p-3.5"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                {group.title}
              </div>
              {group.items.map((cfg) => {
                const val = activeParams[cfg.key];
                const formatted = formatSliderValue(cfg, val);
                const inputId = `slider-${cfg.key}`;
                return (
                  <div key={cfg.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={inputId} className="font-medium text-slate-200">
                        {cfg.label}
                      </label>
                      <span className="font-mono text-xs font-semibold tabular-nums text-sky-300">
                        {formatted}
                      </span>
                    </div>
                    <input
                      id={inputId}
                      type="range"
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      value={val}
                      aria-label={cfg.label}
                      aria-valuetext={`${cfg.label} ${formatted}`}
                      onChange={(e) => {
                        setActivePresetId(null);
                        updateParam(cfg.key, Number(e.target.value));
                      }}
                      className="alpine-slider"
                    />
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>{cfg.leftPolarity}</span>
                      <span>{cfg.rightPolarity}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: Dual-Foot Sole Heat-Blob Visualization inside Board Outline + 4-Quadrant Percentages */}
      {labTab === 'heatmap' && (
        <div
          id="lab-panel-heatmap"
          role="tabpanel"
          aria-labelledby="lab-tab-heatmap"
          className="space-y-3.5"
        >
          {/* Dual-Foot Sole Heatmap inside Contoured Board Outline */}
          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3.5">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-white">双脚鞋底压力热图（Goofy 俯视）</span>
              <span className="tabular-nums text-[11px] text-slate-300">总和 100%</span>
            </div>

            <div className="mb-1 flex justify-between text-[10px] text-slate-300">
              <span>← 板尾左脚 (-X, -9°)</span>
              <span className="text-emerald-300">前刃 Toe (-Z)</span>
              <span className="text-sky-300">板头右脚 (+X, +15°) →</span>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#040812] px-2 py-1.5">
              <DualFootBoardHeatmap
                quadrantPressure={quadrantPressure}
                comEccentricity={comEccentricity}
                activeEdge={simulation.activeEdge}
              />
            </div>

            <div className="mt-1 mb-2.5 flex items-center justify-between text-[10px]">
              <span className="text-slate-400">
                <span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" />
                COM 重心投影
              </span>
              <span className="text-orange-300">后刃 Heel (+Z)</span>
              <span className="text-slate-400">低蓝 → 暖黄 → 高红</span>
            </div>

            {/* 4-Quadrant Percentage Readouts alongside Board Outline */}
            <div className="grid grid-cols-2 gap-1.5">
              <div
                className={`relative rounded-lg border px-2.5 py-2 text-center ${
                  maxQuadKey === 'rearToe'
                    ? 'border-emerald-400/60 bg-emerald-500/15'
                    : 'border-white/10 bg-slate-950/75'
                }`}
              >
                {maxQuadKey === 'rearToe' && (
                  <span className="absolute right-1.5 top-1 rounded bg-emerald-400/25 px-1 py-0.5 text-[9px] font-semibold text-emerald-200">
                    主承压
                  </span>
                )}
                <div className="text-[10px] text-slate-300">后脚 · 前刃</div>
                <div className="text-sm font-bold tabular-nums text-white">
                  {quadrantPressure.rearToe}%
                </div>
              </div>

              <div
                className={`relative rounded-lg border px-2.5 py-2 text-center ${
                  maxQuadKey === 'frontToe'
                    ? 'border-emerald-400/60 bg-emerald-500/15'
                    : 'border-white/10 bg-slate-950/75'
                }`}
              >
                {maxQuadKey === 'frontToe' && (
                  <span className="absolute right-1.5 top-1 rounded bg-emerald-400/25 px-1 py-0.5 text-[9px] font-semibold text-emerald-200">
                    主承压
                  </span>
                )}
                <div className="text-[10px] text-slate-300">前脚(右) · 前刃</div>
                <div className="text-sm font-bold tabular-nums text-white">
                  {quadrantPressure.frontToe}%
                </div>
              </div>

              <div
                className={`relative rounded-lg border px-2.5 py-2 text-center ${
                  maxQuadKey === 'rearHeel'
                    ? 'border-orange-400/60 bg-orange-500/15'
                    : 'border-white/10 bg-slate-950/75'
                }`}
              >
                {maxQuadKey === 'rearHeel' && (
                  <span className="absolute right-1.5 top-1 rounded bg-orange-400/25 px-1 py-0.5 text-[9px] font-semibold text-orange-200">
                    主承压
                  </span>
                )}
                <div className="text-[10px] text-slate-300">后脚 · 后刃</div>
                <div className="text-sm font-bold tabular-nums text-white">
                  {quadrantPressure.rearHeel}%
                </div>
              </div>

              <div
                className={`relative rounded-lg border px-2.5 py-2 text-center ${
                  maxQuadKey === 'frontHeel'
                    ? 'border-orange-400/60 bg-orange-500/15'
                    : 'border-white/10 bg-slate-950/75'
                }`}
              >
                {maxQuadKey === 'frontHeel' && (
                  <span className="absolute right-1.5 top-1 rounded bg-orange-400/25 px-1 py-0.5 text-[9px] font-semibold text-orange-200">
                    主承压
                  </span>
                )}
                <div className="text-[10px] text-slate-300">前脚(右) · 后刃</div>
                <div className="text-sm font-bold tabular-nums text-white">
                  {quadrantPressure.frontHeel}%
                </div>
              </div>
            </div>
          </div>

          {/* COM Eccentricity Radar Gauge */}
          <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">COM 质心偏心雷达</span>
              <span className="text-[11px] tabular-nums text-slate-300">
                前后 {comEccentricity.foreAftRatio.toFixed(2)} · 侧向{' '}
                {comEccentricity.lateralRatio.toFixed(2)}
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-center">
              <svg
                viewBox="0 0 100 100"
                className="h-32 w-32"
                role="img"
                aria-label={`质心偏心仪：前后比 ${comEccentricity.foreAftRatio}，侧向比 ${comEccentricity.lateralRatio}`}
              >
                <rect
                  x="6"
                  y="6"
                  width="88"
                  height="88"
                  rx="14"
                  fill="#020617"
                  stroke="#334155"
                  strokeWidth="1.5"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="22"
                  fill="rgba(56, 189, 248, 0.08)"
                  stroke="#38bdf8"
                  strokeOpacity="0.45"
                  strokeDasharray="3 2"
                />
                <line x1="50" y1="10" x2="50" y2="90" stroke="#1e293b" strokeWidth="1" />
                <line x1="10" y1="50" x2="90" y2="50" stroke="#1e293b" strokeWidth="1" />
                <text x="50" y="16" textAnchor="middle" fill="#10b981" fontSize="7">
                  前刃 -Z
                </text>
                <text x="50" y="90" textAnchor="middle" fill="#f97316" fontSize="7">
                  后刃 +Z
                </text>
                <text x="14" y="52" textAnchor="start" fill="#818cf8" fontSize="7">
                  -X
                </text>
                <text x="86" y="52" textAnchor="end" fill="#38bdf8" fontSize="7">
                  +X
                </text>
                <circle cx={comDotX} cy={comDotY} r="5.5" fill="#f59e0b" />
                <circle
                  cx={comDotX}
                  cy={comDotY}
                  r="9.5"
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity="0.5"
                  strokeWidth="1.3"
                />
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
