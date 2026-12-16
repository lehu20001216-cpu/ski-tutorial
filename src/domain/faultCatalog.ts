import type { BiomechControlParams, BiomechSimulationResult, FaultDefinition } from './types';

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
    detect: (_params, sim) => sim.frontFootPressurePct < 40,
  },
  {
    id: 'downhill-edge-catch',
    titleZh: '下坡刃误切（高危卡刃）',
    titleEn: 'Downhill Edge Catch',
    severity: 'high',
    kpFeedback: '在横向滑行状态下，靠近山下的一侧板刃切入雪面，重心与立刃方向冲突。',
    krFeedback: '雪板瞬间急停并把身体猛烈甩向下坡方向，是初学者最主要的摔倒原因。',
    rootCause: '斜滑控速时过度放平或未过滚落线就提前切入新刃。',
    correctiveDrill:
      '后刃/前刃推坡“油门刹车”练习 + 花环练习：确认板头已指向滚落线后再切换另一侧刃。',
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
    detect: (params) => params.kneeFlexion < 0.22,
  },
];

export function diagnoseFaults(
  params: BiomechControlParams,
  sim: BiomechSimulationResult,
): FaultDefinition[] {
  return FAULT_CATALOG.filter((fault) => fault.detect(params, sim));
}
