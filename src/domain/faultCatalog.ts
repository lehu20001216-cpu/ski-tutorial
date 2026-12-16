import { DEFAULT_GOOFY_NEUTRAL_PARAMS } from './biomechanicsEngine';
import type {
  BiomechControlParams,
  BiomechSimulationResult,
  FaultDefinition,
  SymptomMatchResult,
  SymptomOption,
} from './types';

function withDefaults(overrides: Partial<BiomechControlParams>): BiomechControlParams {
  return { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, ...overrides };
}

export const FAULT_CATALOG: FaultDefinition[] = [
  {
    id: 'backseat-riding',
    titleZh: '重心后坐（压后脚）',
    titleEn: 'Back-Seat Riding',
    severity: 'high',
    kpFeedback: '你的重心偏离中心向后脚（左脚）移动，前脚（右脚）承重低于 40%。',
    krFeedback: '板头失去抓地与导向能力，入弯迟缓且雪板容易突然加速失控。',
    rootCause: '面对下坡速度产生本能防御性后仰，试图远离山下方向。',
    correctiveDrill:
      '缓坡单脚直滑与花环练习：入弯前刻意想象右膝轻触前脚雪鞋鞋舌上方，保持前脚 55%–60% 压力。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 11,
      comForeAft: -0.68,
      comLateral: 0.25,
      kneeFlexion: 0.32,
      edgeAngleDeg: 16,
      boardHeadingDeg: 20,
      speedMps: 4.0,
    }),
    symptomTags: ['nose-wont-drop', 'butt-falls-back'],
    detect: (params, sim) =>
      Math.abs(params.boardHeadingDeg) <= 90 && sim.frontFootPressurePct < 40,
  },
  {
    id: 'downhill-edge-catch',
    titleZh: '下坡刃误切（高危卡刃）',
    titleEn: 'Downhill Edge Catch',
    severity: 'high',
    kpFeedback: '在斜滑控速时踝膝过度放松放平或过早向山下倾倒重心，身体姿态与安全立刃方向冲突。',
    krFeedback:
      '靠近山下的一侧板刃瞬间切雪急停，雪板把身体猛烈甩向下坡方向，是初学者最主要的摔倒原因。',
    rootCause: '斜滑控速时过度放平或未过滚落线就提前切入新刃。',
    correctiveDrill:
      '后刃/前刃推坡“油门刹车”练习 + 花环练习：确认板头已指向滚落线后再切换另一侧刃。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 11,
      comForeAft: 0.0,
      comLateral: -0.1,
      kneeFlexion: 0.24,
      hipHinge: 0.45,
      edgeAngleDeg: -14,
      boardHeadingDeg: 78,
      speedMps: 4.5,
    }),
    symptomTags: ['toeside-faceplant', 'butt-falls-back'],
    detect: (_params, sim) => sim.catchEdgeRisk >= 60,
  },
  {
    id: 'broken-waist',
    titleZh: '折髋撅臀（弯腰不屈膝）',
    titleEn: 'Breaking at the Waist',
    severity: 'medium',
    kpFeedback: '上半身过度前倾弯腰，髋部向后刃侧撅出，而非通过膝踝弯曲降低重心。',
    krFeedback: '重心投影偏离有效支撑刃，前刃推坡易滑倒、后刃易坐屁股。',
    rootCause: '低头看雪板或把“降低重心”误解为“弯腰”。',
    correctiveDrill:
      '原地穿板做“电梯垂直上下”练习：背部贴想象墙面，仅靠屈膝屈踝上下移动，视线平视前方。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 11,
      comForeAft: 0.05,
      comLateral: -0.25,
      kneeFlexion: 0.24,
      hipHinge: 0.72,
      edgeAngleDeg: -20,
      boardHeadingDeg: -65,
      speedMps: 2.8,
    }),
    symptomTags: ['toeside-slip', 'butt-falls-back'],
    detect: (params) => params.hipHinge > 0.48,
  },
  {
    id: 'counter-rotation',
    titleZh: '上半身反拧（拧麻花）',
    titleEn: 'Upper-Body Counter-Rotation',
    severity: 'medium',
    kpFeedback: '肩部朝向与雪板纵轴偏差超过 20°，上半身与下半身向相反方向扭转。',
    krFeedback: '板尾被迫横扫搓雪而非顺畅走弧，出弯后身体失衡难以衔接下一个弯。',
    rootCause: '习惯用甩手臂或拧肩膀强行掰动雪板，而非用前脚引导和立刃。',
    correctiveDrill: '双手轻扶裤缝或双手虚握指向板头/板尾滑行，用视线和前脚（右脚）膝盖引领转弯。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 12,
      comForeAft: 0.1,
      comLateral: 0.35,
      kneeFlexion: 0.38,
      edgeAngleDeg: 20,
      upperBodyCounterRotationDeg: -34,
      boardHeadingDeg: 45,
      speedMps: 3.8,
    }),
    symptomTags: ['tail-skid-no-link', 'nose-wont-drop'],
    detect: (params) => Math.abs(params.upperBodyCounterRotationDeg) > 20,
  },
  {
    id: 'stiff-legs',
    titleZh: '双腿僵直（缺乏膝踝缓冲）',
    titleEn: 'Stiff Legs',
    severity: 'low',
    kpFeedback: '膝关节与踝关节屈曲不足，身体呈僵硬直立状态。',
    krFeedback: '雪面微小颠簸直接传导到躯干导致失衡，立刃角度无法细腻调节。',
    rootCause: '肌肉过度紧张，忘记把下肢当成减震弹簧。',
    correctiveDrill:
      '缓坡直线滑行时有节奏地做 3 次小幅屈伸弹跳感练习，感受脚踝在雪鞋内的前后活动空间。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 9,
      comForeAft: 0.05,
      comLateral: 0.1,
      kneeFlexion: 0.1,
      hipHinge: 0.18,
      edgeAngleDeg: 8,
      boardHeadingDeg: 10,
      speedMps: 3.2,
    }),
    symptomTags: ['stiff-bumps', 'toeside-slip'],
    detect: (params) => params.kneeFlexion < 0.22,
  },
  {
    id: 'premature-edge-whip',
    titleZh: '换刃过早急甩',
    titleEn: 'Premature Edge Whip',
    severity: 'high',
    kpFeedback: '板头尚未顺坡指向滚落线，未通过前脚柔和拧板过渡，而是借助上半身急甩强行切入板刃。',
    krFeedback: '雪板在斜滑中突然横扫搓雪，极易触发下坡刃卡雪或出弯节奏断裂。',
    rootCause: '害怕板头直指山下的短暂加速窗口，急于在滚落线前甩尾减速。',
    correctiveDrill:
      '花环练习（Garlands）进阶：默数“1-2 放平右脚看山下，3 再立新刃”，刻意感受前脚先拧板。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 12,
      comForeAft: -0.15,
      comLateral: -0.3,
      kneeFlexion: 0.34,
      edgeAngleDeg: -22,
      torsionalTwistDeg: 0,
      upperBodyCounterRotationDeg: 30,
      boardHeadingDeg: 38,
      speedMps: 4.8,
    }),
    symptomTags: ['tail-skid-no-link', 'toeside-faceplant'],
    detect: (params) =>
      params.boardHeadingDeg * params.edgeAngleDeg < 0 &&
      params.speedMps > 1 &&
      Math.abs(params.upperBodyCounterRotationDeg) >= 22 &&
      Math.abs(params.boardHeadingDeg) >= 25 &&
      Math.abs(params.edgeAngleDeg) >= 12 &&
      Math.abs(params.torsionalTwistDeg) <= 2,
  },
  {
    id: 'toeside-looking-down',
    titleZh: '前刃低头看脚',
    titleEn: 'Toeside Looking Down',
    severity: 'medium',
    kpFeedback: '立前刃时弯腰低头盯雪板，膝踝未能主动顶鞋舌且小腿代偿紧张，导致髋部远离山坡。',
    krFeedback: '雪板前刃抓雪不足、板底频繁侧滑漂移，难以划出稳定的前刃弧线。',
    rootCause: '前刃面朝山坡缺乏安全感，本能低头确认脚下位置，破坏胸髋竖直对齐。',
    correctiveDrill:
      '前刃推坡“看山坡远点”练习：双眼平视前方山坡 5 米处目标，让髋部轻推向山坡、胫骨贴紧鞋舌。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 11,
      comForeAft: 0.1,
      comLateral: -0.35,
      kneeFlexion: 0.26,
      hipHinge: 0.56,
      edgeAngleDeg: -22,
      boardHeadingDeg: -62,
      speedMps: 3.0,
    }),
    symptomTags: ['toeside-slip', 'toeside-faceplant'],
    detect: (params) =>
      params.edgeAngleDeg <= -10 && params.hipHinge >= 0.42 && params.kneeFlexion <= 0.36,
  },
  {
    id: 'heelside-low-sit',
    titleZh: '后刃坐雪面重心过低',
    titleEn: 'Heelside Low-Sit Collapse',
    severity: 'medium',
    kpFeedback: '后刃滑行时过度深蹲且重心向后刃侧过度倾倒，骨盆落到后刃外侧下方。',
    krFeedback: '雪板后刃容易打滑飘出，学习者频繁一屁股坐向山坡摔倒。',
    rootCause: '试图通过把屁股压低来找安全感，反而让重心投影脱离有效支撑面。',
    correctiveDrill:
      '后刃推坡“高髋轻屈膝”练习：保持膝盖微屈（约 45%–55%），用脚踝抬脚尖控刃而非下坐屁股。',
    exampleErrorParams: withDefaults({
      slopeAngleDeg: 11,
      comForeAft: -0.1,
      comLateral: 0.82,
      kneeFlexion: 0.84,
      hipHinge: 0.36,
      edgeAngleDeg: 32,
      boardHeadingDeg: 80,
      speedMps: 2.5,
    }),
    symptomTags: ['butt-falls-back'],
    detect: (params) =>
      params.edgeAngleDeg >= 15 && params.kneeFlexion >= 0.72 && params.comLateral >= 0.65,
  },
];

export const SYMPTOM_OPTIONS: SymptomOption[] = [
  {
    id: 'butt-falls-back',
    labelZh: '老是向后倒摔屁股',
    descriptionZh: '后刃推坡或减速时经常失去平衡直接坐向山坡',
    faultIds: ['heelside-low-sit', 'backseat-riding', 'broken-waist', 'downhill-edge-catch'],
  },
  {
    id: 'toeside-faceplant',
    labelZh: '换前刃瞬间板头卡雪摔脸',
    descriptionZh: '后刃切前刃或斜滑放平时突然急停向前扑倒',
    faultIds: ['downhill-edge-catch', 'premature-edge-whip', 'toeside-looking-down'],
  },
  {
    id: 'nose-wont-drop',
    labelZh: '板头下不去滚落线',
    descriptionZh: '想入弯却感觉右脚板头很飘，雪板一直横着走下不去',
    faultIds: ['backseat-riding', 'counter-rotation'],
  },
  {
    id: 'tail-skid-no-link',
    labelZh: '搓雪甩尾难以衔接下一弯',
    descriptionZh: '每次转弯都靠猛甩后脚刹车，出弯后身体拧巴接不上',
    faultIds: ['premature-edge-whip', 'counter-rotation'],
  },
  {
    id: 'toeside-slip',
    labelZh: '前刃推坡脚尖打滑/膝盖不稳',
    descriptionZh: '前刃觉得脚底发虚、小腿酸累，一推坡就晃',
    faultIds: ['toeside-looking-down', 'broken-waist', 'stiff-legs'],
  },
  {
    id: 'stiff-bumps',
    labelZh: '滑行时双腿发僵颠簸就失衡',
    descriptionZh: '遇到雪包或硬雪面立刻弹飞失控，腿部完全无法吸收震动',
    faultIds: ['stiff-legs'],
  },
];

export function getFaultById(faultId: string): FaultDefinition | undefined {
  return FAULT_CATALOG.find((f) => f.id === faultId);
}

export function diagnoseFaults(
  params: BiomechControlParams,
  sim: BiomechSimulationResult,
): FaultDefinition[] {
  return FAULT_CATALOG.filter((fault) => fault.detect(params, sim));
}

/**
 * Reverse-lookup faults from user-selected on-snow symptoms.
 * Returns ranked FaultDefinition matches with match reasons (sorted by score desc, severity desc).
 */
export function matchFaultsBySymptoms(selectedSymptomIds: string[]): SymptomMatchResult[] {
  if (selectedSymptomIds.length === 0) return [];

  const selectedSet = new Set(selectedSymptomIds);
  const symptomById = new Map<string, SymptomOption>();
  for (const s of SYMPTOM_OPTIONS) {
    symptomById.set(s.id, s);
  }

  const severityWeight: Record<FaultDefinition['severity'], number> = {
    high: 3,
    medium: 2,
    low: 1,
  };

  const results: SymptomMatchResult[] = [];

  for (const fault of FAULT_CATALOG) {
    const matchedSymptomIds: string[] = [];
    const matchedSymptomLabels: string[] = [];
    let score = 0;

    for (const symId of selectedSet) {
      const sym = symptomById.get(symId);
      if (!sym) continue;
      const rankIdx = sym.faultIds.indexOf(fault.id);
      const hasTag = fault.symptomTags.includes(symId);
      if (rankIdx !== -1 || hasTag) {
        matchedSymptomIds.push(symId);
        matchedSymptomLabels.push(sym.labelZh);
        // Higher score for primary fault in symptom list
        score += rankIdx === 0 ? 3 : rankIdx === 1 ? 2 : 1;
      }
    }

    if (matchedSymptomIds.length > 0) {
      results.push({
        fault,
        matchedSymptomIds,
        matchedSymptomLabels,
        score,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.matchedSymptomIds.length !== a.matchedSymptomIds.length) {
      return b.matchedSymptomIds.length - a.matchedSymptomIds.length;
    }
    return severityWeight[b.fault.severity] - severityWeight[a.fault.severity];
  });

  return results;
}
