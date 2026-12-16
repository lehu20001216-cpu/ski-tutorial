import { FlaskConical, RotateCcw } from 'lucide-react';
import { DEFAULT_GOOFY_NEUTRAL_PARAMS } from '@/domain/biomechanicsEngine';
import type {
  BiomechControlParams,
  BiomechSimulationResult,
} from '@/domain/types';
import { useAppStore } from '@/state/useAppStore';

interface BiomechLabPanelProps {
  activeParams: BiomechControlParams;
  simulation: BiomechSimulationResult;
}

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

const SLIDER_CONFIGS: SliderConfig[] = [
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
];

function quadrantBg(pct: number, baseRgb: string): string {
  const alpha = Math.min(0.75, 0.12 + (pct / 50) * 0.6);
  return `rgba(${baseRgb}, ${alpha.toFixed(2)})`;
}

export function BiomechLabPanel({
  activeParams,
  simulation,
}: BiomechLabPanelProps) {
  const updateParam = useAppStore((s) => s.updateParam);
  const setParams = useAppStore((s) => s.setParams);
  const resetParamsToSkill = useAppStore((s) => s.resetParamsToSkill);

  const { quadrantPressure, comEccentricity } = simulation;
  // Map eccentricity [-1, 1] onto SVG box [12..88]
  const comDotX = 50 + comEccentricity.foreAftRatio * 36;
  const comDotY = 50 + comEccentricity.lateralRatio * 36;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            交互式生物力学实验室
          </h2>
          <p className="text-xs text-slate-300">
            实时因果推演：姿态 → 4 象限压力 → 轨迹与卡刃风险
          </p>
        </div>
        <button
          type="button"
          onClick={resetParamsToSkill}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#131d31] px-2.5 py-1 text-xs text-slate-200 transition hover:border-sky-400/60 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重置
        </button>
      </div>

      {/* 4 Causal Experiment Presets */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <FlaskConical className="h-3.5 w-3.5 text-sky-400" />
          一键因果实验预设
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {CAUSAL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setParams(preset.params)}
              className="rounded-lg border border-slate-700/60 bg-[#131d31] p-2.5 text-left transition hover:border-sky-400/60 hover:bg-sky-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="text-xs font-semibold text-slate-100">
                {preset.label}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-300">
                {preset.caption}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* 2D Top-Down 4-Quadrant Board Pressure Heatmap + COM Eccentricity Gauge */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        {/* 4-Quadrant Heatmap */}
        <div className="rounded-xl border border-slate-700/60 bg-[#0f172a] p-3 sm:col-span-7">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-200">
              4 象限板面压力热图（俯视）
            </span>
            <span className="tabular-nums text-slate-400">总和 100%</span>
          </div>

          <div className="mb-1 flex justify-between text-[10px] text-emerald-300">
            <span>← 板尾左脚 (-X)</span>
            <span>前刃 Toe (-Z)</span>
            <span className="text-sky-300">板头右脚 (+X) →</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-700/80 bg-[#070b14] p-1.5">
            {/* Rear Toe (-X, -Z) */}
            <div
              className="rounded-lg border border-indigo-400/30 p-2 text-center"
              style={{ backgroundColor: quadrantBg(quadrantPressure.rearToe, '16, 185, 129') }}
            >
              <div className="text-[10px] text-slate-200">后脚 · 前刃</div>
              <div className="text-sm font-bold tabular-nums text-white">
                {quadrantPressure.rearToe}%
              </div>
            </div>

            {/* Front Toe (+X, -Z) */}
            <div
              className="rounded-lg border border-sky-400/40 p-2 text-center"
              style={{ backgroundColor: quadrantBg(quadrantPressure.frontToe, '16, 185, 129') }}
            >
              <div className="text-[10px] text-slate-200">前脚(右) · 前刃</div>
              <div className="text-sm font-bold tabular-nums text-white">
                {quadrantPressure.frontToe}%
              </div>
            </div>

            {/* Rear Heel (-X, +Z) */}
            <div
              className="rounded-lg border border-indigo-400/30 p-2 text-center"
              style={{ backgroundColor: quadrantBg(quadrantPressure.rearHeel, '249, 115, 22') }}
            >
              <div className="text-[10px] text-slate-200">后脚 · 后刃</div>
              <div className="text-sm font-bold tabular-nums text-white">
                {quadrantPressure.rearHeel}%
              </div>
            </div>

            {/* Front Heel (+X, +Z) */}
            <div
              className="rounded-lg border border-sky-400/40 p-2 text-center"
              style={{ backgroundColor: quadrantBg(quadrantPressure.frontHeel, '249, 115, 22') }}
            >
              <div className="text-[10px] text-slate-200">前脚(右) · 后刃</div>
              <div className="text-sm font-bold tabular-nums text-white">
                {quadrantPressure.frontHeel}%
              </div>
            </div>
          </div>

          <div className="mt-1 text-center text-[10px] text-orange-300">
            后刃 Heel (+Z)
          </div>
        </div>

        {/* COM Eccentricity Gauge */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-700/60 bg-[#0f172a] p-3 sm:col-span-5">
          <div className="text-[11px] font-semibold text-slate-200">
            COM 质心偏心仪
          </div>
          <div className="my-1.5 flex items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              className="h-24 w-24"
              role="img"
              aria-label={`质心偏心仪：前后比 ${comEccentricity.foreAftRatio}，侧向比 ${comEccentricity.lateralRatio}`}
            >
              <rect
                x="6"
                y="6"
                width="88"
                height="88"
                rx="12"
                fill="#070b14"
                stroke="#334155"
                strokeWidth="1.5"
              />
              {/* Safe balance zone */}
              <circle
                cx="50"
                cy="50"
                r="22"
                fill="rgba(56, 189, 248, 0.08)"
                stroke="#38bdf8"
                strokeOpacity="0.4"
                strokeDasharray="3 2"
              />
              <line x1="50" y1="10" x2="50" y2="90" stroke="#1e293b" strokeWidth="1" />
              <line x1="10" y1="50" x2="90" y2="50" stroke="#1e293b" strokeWidth="1" />
              {/* Labels */}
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
              {/* COM dot */}
              <circle cx={comDotX} cy={comDotY} r="5.5" fill="#facc15" />
              <circle
                cx={comDotX}
                cy={comDotY}
                r="9"
                fill="none"
                stroke="#facc15"
                strokeOpacity="0.45"
                strokeWidth="1.2"
              />
            </svg>
          </div>
          <div className="flex justify-between text-[10px] tabular-nums text-slate-300">
            <span>前后 {comEccentricity.foreAftRatio.toFixed(2)}</span>
            <span>侧向 {comEccentricity.lateralRatio.toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Precision Sliders */}
      <div className="space-y-3 rounded-xl border border-slate-700/60 bg-[#0f172a] p-3.5">
        {SLIDER_CONFIGS.map((cfg) => {
          const val = activeParams[cfg.key];
          const formatted = `${val > 0 && cfg.min < 0 ? `+${val}` : val}${cfg.unit}`;
          return (
            <label key={cfg.key} className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">{cfg.label}</span>
                <span className="font-mono text-xs font-semibold tabular-nums text-sky-300">
                  {formatted}
                </span>
              </div>
              <input
                type="range"
                min={cfg.min}
                max={cfg.max}
                step={cfg.step}
                value={val}
                aria-valuetext={`${cfg.label} ${formatted}`}
                onChange={(e) => updateParam(cfg.key, Number(e.target.value))}
                className="alpine-slider"
              />
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>{cfg.leftPolarity}</span>
                <span>{cfg.rightPolarity}</span>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
