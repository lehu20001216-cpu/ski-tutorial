import { DEFAULT_GOOFY_NEUTRAL_PARAMS } from './biomechanicsEngine';
import type {
  BiomechControlParams,
  CasiStageId,
  SkillBookmarkStatus,
  SkillNode,
  StageBookmarkStats,
} from './types';

function withOverrides(overrides: Partial<BiomechControlParams>): BiomechControlParams {
  return { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, ...overrides };
}

/**
 * CASI QuickRide 5-stage, 12-node skill tree tailored for Phase 1 Goofy stance.
 */
export const CASI_GOOFY_SKILL_TREE: SkillNode[] = [
  {
    id: 'basics-stance',
    stage: 'basics',
    stageLabel: '1. 基础认知 Basics',
    titleZh: '基础运动站姿',
    titleEn: 'Basic Athletic Stance',
    prerequisites: [],
    externalFocusCue: '把肩膀与雪板对齐，视线越过右肩看向板头前进方向，双脚均匀踩实雪面。',
    krGoal: '平地穿板静止与轻晃时能保持重心居中，无需摆臂救平衡。',
    recommendedSlopeDeg: [0, 3],
    referenceParams: withOverrides({
      slopeAngleDeg: 0,
      comForeAft: 0.02,
      comLateral: 0,
      kneeFlexion: 0.42,
      hipHinge: 0.12,
      edgeAngleDeg: 0,
      speedMps: 0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 0,
      comForeAft: -0.45,
      kneeFlexion: 0.08,
      hipHinge: 0.68,
      upperBodyCounterRotationDeg: 28,
      speedMps: 0,
    }),
    commonErrorLabel: '僵直腿弯腰 + 上半身正对脚尖（非对齐站姿）',
    keyframes: [
      {
        t: 0,
        label: '对齐准备',
        cue: '右脚在前、左脚在后，肩髋线与雪板纵轴平行',
        params: withOverrides({ slopeAngleDeg: 0, kneeFlexion: 0.3, speedMps: 0 }),
      },
      {
        t: 0.5,
        label: '标准屈膝居中',
        cue: '膝踝柔和弯曲，重心均匀落在双脚之间',
        params: withOverrides({ slopeAngleDeg: 0, kneeFlexion: 0.45, speedMps: 0 }),
      },
      {
        t: 1,
        label: '动态上下缓冲',
        cue: '上下微屈伸时保持躯干直立、不折髋',
        params: withOverrides({ slopeAngleDeg: 0, kneeFlexion: 0.6, speedMps: 0 }),
      },
    ],
    relatedFaultIds: ['stiff-legs', 'broken-waist', 'counter-rotation'],
  },
  {
    id: 'basics-skating',
    stage: 'basics',
    stageLabel: '1. 基础认知 Basics',
    titleZh: '单脚平地推滑',
    titleEn: 'Skating',
    prerequisites: ['basics-stance'],
    externalFocusCue: '把重心稳稳压在绑着固定器的右脚上，左脚像滑滑板一样小步轻推。',
    krGoal: '平地连续推滑 15 米保持直线，左脚放回板面后能平稳滑停。',
    recommendedSlopeDeg: [0, 3],
    referenceParams: withOverrides({
      slopeAngleDeg: 2,
      comForeAft: 0.35,
      kneeFlexion: 0.4,
      edgeAngleDeg: 0,
      speedMps: 2.0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 2,
      comForeAft: -0.35,
      kneeFlexion: 0.15,
      upperBodyCounterRotationDeg: 32,
      speedMps: 2.0,
    }),
    commonErrorLabel: '重心留在后脚（左脚），导致前脚雪板左右乱飘',
    keyframes: [
      {
        t: 0,
        label: '前脚承重',
        cue: '重心移至右脚，雪板放平贴雪',
        params: withOverrides({ slopeAngleDeg: 2, comForeAft: 0.4, speedMps: 1.5 }),
      },
      {
        t: 0.5,
        label: '左脚蹬推',
        cue: '左脚在后刃侧或前刃侧小步蹬雪',
        params: withOverrides({ slopeAngleDeg: 2, comForeAft: 0.32, speedMps: 2.4 }),
      },
      {
        t: 1,
        label: '收脚滑行',
        cue: '左脚轻贴防滑垫，重心回到居中',
        params: withOverrides({ slopeAngleDeg: 2, comForeAft: 0.1, speedMps: 2.0 }),
      },
    ],
    relatedFaultIds: ['backseat-riding', 'stiff-legs'],
  },
  {
    id: 'basics-straight-glide',
    stage: 'basics',
    stageLabel: '1. 基础认知 Basics',
    titleZh: '单脚直线滑行',
    titleEn: 'Straight Running (One Foot)',
    prerequisites: ['basics-skating'],
    externalFocusCue: '看着前方 10 米处的平整雪面，让雪板完全放平顺坡滑行。',
    krGoal: '缓坡单脚直滑 10 米以上不偏航、不后仰，自然减速停下。',
    recommendedSlopeDeg: [4, 7],
    referenceParams: withOverrides({
      slopeAngleDeg: 6,
      comForeAft: 0.15,
      comLateral: 0,
      kneeFlexion: 0.45,
      edgeAngleDeg: 0,
      speedMps: 3.2,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 6,
      comForeAft: -0.55,
      kneeFlexion: 0.12,
      edgeAngleDeg: 8,
      speedMps: 3.2,
    }),
    commonErrorLabel: '害怕速度而重心后坐，雪板无意立刃偏航',
    keyframes: [
      {
        t: 0,
        label: '缓坡起步',
        cue: '前脚略多承重，放平雪板顺坡进入',
        params: withOverrides({ slopeAngleDeg: 6, comForeAft: 0.2, speedMps: 2.0 }),
      },
      {
        t: 0.5,
        label: '稳定直滑',
        cue: '膝踝缓冲雪面起伏，双肩对齐雪板',
        params: withOverrides({ slopeAngleDeg: 6, comForeAft: 0.12, speedMps: 3.4 }),
      },
      {
        t: 1,
        label: '自然减速',
        cue: '保持站姿直至平缓区停稳',
        params: withOverrides({ slopeAngleDeg: 2, comForeAft: 0.08, speedMps: 1.0 }),
      },
    ],
    relatedFaultIds: ['backseat-riding', 'stiff-legs'],
  },
  {
    id: 'sliding-j-turn-heel',
    stage: 'sliding',
    stageLabel: '2. 滑行控速 Sliding',
    titleZh: '单脚后刃 J 型转弯',
    titleEn: 'J-Turn (Heelside)',
    prerequisites: ['basics-straight-glide'],
    externalFocusCue: '视线向右上方山坡看，轻抬右脚脚尖让后刃贴雪，把板头带向右侧停稳。',
    krGoal: '直滑后向右划出平滑 J 形弧线并完全刹停。',
    recommendedSlopeDeg: [5, 9],
    referenceParams: withOverrides({
      slopeAngleDeg: 7,
      comForeAft: 0.18,
      comLateral: 0.45,
      kneeFlexion: 0.48,
      edgeAngleDeg: 22,
      boardHeadingDeg: 45,
      speedMps: 3.0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 7,
      comForeAft: -0.45,
      comLateral: 0.65,
      hipHinge: 0.72,
      edgeAngleDeg: 25,
      upperBodyCounterRotationDeg: -30,
      boardHeadingDeg: 45,
      speedMps: 3.0,
    }),
    commonErrorLabel: '坐马桶式过度后仰折髋 + 甩臂强拧',
    keyframes: [
      {
        t: 0,
        label: '直滑蓄速',
        cue: '放平雪板直滑建立基础速度',
        params: withOverrides({
          slopeAngleDeg: 7,
          edgeAngleDeg: 0,
          boardHeadingDeg: 0,
          speedMps: 3.0,
        }),
      },
      {
        t: 0.5,
        label: '右脚引导立后刃',
        cue: '右脚脚尖微抬，重心向后刃侧微倾',
        params: withOverrides({
          slopeAngleDeg: 7,
          comForeAft: 0.2,
          comLateral: 0.38,
          edgeAngleDeg: 18,
          boardHeadingDeg: 35,
          speedMps: 2.8,
        }),
      },
      {
        t: 1,
        label: '向右划弧刹停',
        cue: '加大后刃角度，板头转向右侧山坡停稳',
        params: withOverrides({
          slopeAngleDeg: 7,
          comForeAft: 0.08,
          comLateral: 0.58,
          edgeAngleDeg: 32,
          boardHeadingDeg: 78,
          speedMps: 0.6,
        }),
      },
    ],
    relatedFaultIds: ['broken-waist', 'backseat-riding', 'counter-rotation'],
  },
  {
    id: 'sliding-j-turn-toe',
    stage: 'sliding',
    stageLabel: '2. 滑行控速 Sliding',
    titleZh: '单脚前刃 J 型转弯',
    titleEn: 'J-Turn (Toeside)',
    prerequisites: ['basics-straight-glide'],
    externalFocusCue: '把右脚小腿前侧轻顶雪鞋鞋舌，视线看向左侧山坡，让前刃带板头向左划弧。',
    krGoal: '直滑后向左划出平滑 J 形弧线并面向山坡刹停。',
    recommendedSlopeDeg: [5, 9],
    referenceParams: withOverrides({
      slopeAngleDeg: 7,
      comForeAft: 0.18,
      comLateral: -0.45,
      kneeFlexion: 0.5,
      hipHinge: 0.12,
      edgeAngleDeg: -22,
      boardHeadingDeg: -45,
      speedMps: 3.0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 7,
      comForeAft: -0.3,
      comLateral: -0.25,
      kneeFlexion: 0.2,
      hipHinge: 0.78,
      edgeAngleDeg: -14,
      boardHeadingDeg: -45,
      speedMps: 3.0,
    }),
    commonErrorLabel: '只弯腰低头、屁股后撅，未用胫骨压前刃',
    keyframes: [
      {
        t: 0,
        label: '直滑蓄速',
        cue: '放平雪板直滑，视线朝前',
        params: withOverrides({
          slopeAngleDeg: 7,
          edgeAngleDeg: 0,
          boardHeadingDeg: 0,
          speedMps: 3.0,
        }),
      },
      {
        t: 0.5,
        label: '胫骨顶鞋舌立前刃',
        cue: '髋部向前刃侧平移，右脚膝盖向左压',
        params: withOverrides({
          slopeAngleDeg: 7,
          comForeAft: 0.2,
          comLateral: -0.4,
          edgeAngleDeg: -18,
          boardHeadingDeg: -35,
          speedMps: 2.8,
        }),
      },
      {
        t: 1,
        label: '向左划弧刹停',
        cue: '保持躯干舒展立稳前刃，向左停住',
        params: withOverrides({
          slopeAngleDeg: 7,
          comForeAft: 0.08,
          comLateral: -0.58,
          edgeAngleDeg: -32,
          boardHeadingDeg: -78,
          speedMps: 0.6,
        }),
      },
    ],
    relatedFaultIds: ['broken-waist', 'stiff-legs'],
  },
  {
    id: 'control-sideslip-heel',
    stage: 'control',
    stageLabel: '3. 控速控向 Control',
    titleZh: '后刃推坡（双脚）',
    titleEn: 'Heelside Sideslipping',
    prerequisites: ['sliding-j-turn-heel'],
    externalFocusCue: '把两脚脚尖当成油门刹车：轻放脚尖下坡、轻抬脚尖刹停，保持双脚压力 50/50。',
    krGoal: '在初级道背山面谷匀速推坡，能按指令在 2 米内随时刹停与重启。',
    recommendedSlopeDeg: [8, 14],
    referenceParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.0,
      comLateral: 0.55,
      kneeFlexion: 0.5,
      hipHinge: 0.16,
      edgeAngleDeg: 28,
      boardHeadingDeg: 85,
      speedMps: 2.2,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.0,
      comLateral: -0.1,
      kneeFlexion: 0.2,
      hipHinge: 0.65,
      edgeAngleDeg: -8,
      boardHeadingDeg: 85,
      speedMps: 2.6,
    }),
    commonErrorLabel: '脚尖放过头导致下坡刃（前刃）切雪卡刃',
    keyframes: [
      {
        t: 0,
        label: '后刃静止刹停',
        cue: '立刃约 38°，稳稳停在雪道上',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: 0.68,
          edgeAngleDeg: 38,
          boardHeadingDeg: 88,
          speedMps: 0.2,
        }),
      },
      {
        t: 0.5,
        label: '微放脚尖控速滑降',
        cue: '减小立刃角至约 22°，匀速垂直下推',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: 0.45,
          edgeAngleDeg: 22,
          boardHeadingDeg: 88,
          speedMps: 2.4,
        }),
      },
      {
        t: 1,
        label: '抬脚尖平稳刹停',
        cue: '屈膝加深并抬脚尖重新立刃停稳',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: 0.68,
          kneeFlexion: 0.6,
          edgeAngleDeg: 38,
          boardHeadingDeg: 88,
          speedMps: 0.2,
        }),
      },
    ],
    relatedFaultIds: ['downhill-edge-catch', 'broken-waist'],
  },
  {
    id: 'control-sideslip-toe',
    stage: 'control',
    stageLabel: '3. 控速控向 Control',
    titleZh: '前刃推坡（双脚）',
    titleEn: 'Toeside Sideslipping',
    prerequisites: ['sliding-j-turn-toe'],
    externalFocusCue: '把髋部轻推向山坡一侧、小腿贴紧鞋舌，用脚跟高低微调速度，不要撅屁股。',
    krGoal: '在初级道面山背谷稳定前刃推坡，能随时刹停并保持雪板与滚落线垂直。',
    recommendedSlopeDeg: [8, 14],
    referenceParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.0,
      comLateral: -0.55,
      kneeFlexion: 0.52,
      hipHinge: 0.1,
      edgeAngleDeg: -28,
      boardHeadingDeg: -85,
      speedMps: 2.2,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.0,
      comLateral: 0.1,
      kneeFlexion: 0.18,
      hipHinge: 0.72,
      edgeAngleDeg: 8,
      boardHeadingDeg: -85,
      speedMps: 2.6,
    }),
    commonErrorLabel: '过度折髋撅臀导致重心落到下坡侧（后刃卡刃）',
    keyframes: [
      {
        t: 0,
        label: '前刃静止刹停',
        cue: '胫骨顶紧鞋舌，立前刃约 -38° 停稳',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: -0.68,
          edgeAngleDeg: -38,
          boardHeadingDeg: -88,
          speedMps: 0.2,
        }),
      },
      {
        t: 0.5,
        label: '微降脚跟匀速滑降',
        cue: '微松踝关节至 -22°，匀速下推',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: -0.45,
          edgeAngleDeg: -22,
          boardHeadingDeg: -88,
          speedMps: 2.4,
        }),
      },
      {
        t: 1,
        label: '压鞋舌平稳刹停',
        cue: '髋部向山坡送出并加大立刃停稳',
        params: withOverrides({
          slopeAngleDeg: 11,
          comLateral: -0.68,
          kneeFlexion: 0.6,
          edgeAngleDeg: -38,
          boardHeadingDeg: -88,
          speedMps: 0.2,
        }),
      },
    ],
    relatedFaultIds: ['downhill-edge-catch', 'broken-waist'],
  },
  {
    id: 'control-pendulum-heel',
    stage: 'control',
    stageLabel: '3. 控速控向 Control',
    titleZh: '后刃落叶飘',
    titleEn: 'Heelside Pendulum (Falling Leaf)',
    prerequisites: ['control-sideslip-heel'],
    externalFocusCue: '想去右脚板头方向就把视线看右、髋部微移向右脚并轻放右脚尖；减速时重心回中。',
    krGoal: '在初级道用后刃完成至少 4 次平滑左右往返斜滑，全程速度可控。',
    recommendedSlopeDeg: [8, 14],
    referenceParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.35,
      comLateral: 0.52,
      kneeFlexion: 0.48,
      edgeAngleDeg: 26,
      torsionalTwistDeg: -5,
      boardHeadingDeg: 62,
      speedMps: 3.0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: -0.4,
      comLateral: 0.52,
      upperBodyCounterRotationDeg: 35,
      edgeAngleDeg: 26,
      boardHeadingDeg: 62,
      speedMps: 3.0,
    }),
    commonErrorLabel: '想向右滑却重心靠后脚且拧肩甩臂',
    keyframes: [
      {
        t: 0,
        label: '向右斜滑（板头方向）',
        cue: '重心 60% 压右脚，右脚微放平引导向右',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0.38,
          comLateral: 0.5,
          edgeAngleDeg: 24,
          torsionalTwistDeg: -5,
          boardHeadingDeg: 60,
          speedMps: 3.2,
        }),
      },
      {
        t: 0.5,
        label: '居中减速转换',
        cue: '重心回到 50/50 并立刃减速',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0,
          comLateral: 0.65,
          edgeAngleDeg: 35,
          torsionalTwistDeg: 0,
          boardHeadingDeg: 85,
          speedMps: 1.0,
        }),
      },
      {
        t: 1,
        label: '向左斜滑（板尾方向）',
        cue: '重心 60% 移向左脚，视线看左方',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: -0.38,
          comLateral: 0.5,
          edgeAngleDeg: 24,
          torsionalTwistDeg: 5,
          boardHeadingDeg: 105,
          speedMps: 3.0,
        }),
      },
    ],
    relatedFaultIds: ['backseat-riding', 'counter-rotation', 'downhill-edge-catch'],
  },
  {
    id: 'control-pendulum-toe',
    stage: 'control',
    stageLabel: '3. 控速控向 Control',
    titleZh: '前刃落叶飘',
    titleEn: 'Toeside Pendulum (Falling Leaf)',
    prerequisites: ['control-sideslip-toe'],
    externalFocusCue: '面朝山坡，想去哪一侧就把髋部和视线移向那只脚，保持胸口舒展不低头看板。',
    krGoal: '在初级道用前刃完成至少 4 次平滑左右往返斜滑，不出现后刃误卡。',
    recommendedSlopeDeg: [8, 14],
    referenceParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.35,
      comLateral: -0.52,
      kneeFlexion: 0.5,
      edgeAngleDeg: -26,
      torsionalTwistDeg: 5,
      boardHeadingDeg: -62,
      speedMps: 3.0,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.2,
      comLateral: -0.2,
      hipHinge: 0.72,
      edgeAngleDeg: -16,
      upperBodyCounterRotationDeg: -32,
      boardHeadingDeg: -62,
      speedMps: 3.0,
    }),
    commonErrorLabel: '回头看山下时带动肩膀反拧并折髋',
    keyframes: [
      {
        t: 0,
        label: '向板头方向斜滑',
        cue: '重心移向右脚，轻压前刃滑行',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0.38,
          comLateral: -0.5,
          edgeAngleDeg: -24,
          torsionalTwistDeg: 5,
          boardHeadingDeg: -60,
          speedMps: 3.2,
        }),
      },
      {
        t: 0.5,
        label: '居中立刃减速',
        cue: '重心居中，加深前刃减速',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0,
          comLateral: -0.65,
          edgeAngleDeg: -35,
          torsionalTwistDeg: 0,
          boardHeadingDeg: -85,
          speedMps: 1.0,
        }),
      },
      {
        t: 1,
        label: '向板尾方向斜滑',
        cue: '重心移向左脚，平滑反向斜滑',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: -0.38,
          comLateral: -0.5,
          edgeAngleDeg: -24,
          torsionalTwistDeg: -5,
          boardHeadingDeg: -105,
          speedMps: 3.0,
        }),
      },
    ],
    relatedFaultIds: ['broken-waist', 'counter-rotation', 'downhill-edge-catch'],
  },
  {
    id: 'turning-garland',
    stage: 'turning',
    stageLabel: '4. 独立转弯 Turning',
    titleZh: '花环练习（半弯）',
    titleEn: 'Garlands (Heel & Toe)',
    prerequisites: ['control-pendulum-heel', 'control-pendulum-toe'],
    externalFocusCue: '只让前脚（右脚）先放平，像拧毛巾一样让板头顺坡下指，再重新立回同一条刃。',
    krGoal: '在单侧刃上连续画出 3 个波浪形花环轨迹，建立“前脚放平入弯”的信任感。',
    recommendedSlopeDeg: [9, 14],
    referenceParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: 0.32,
      comLateral: 0.22,
      kneeFlexion: 0.46,
      edgeAngleDeg: 10,
      torsionalTwistDeg: -9,
      boardHeadingDeg: 28,
      speedMps: 3.8,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 11,
      comForeAft: -0.45,
      comLateral: 0.4,
      edgeAngleDeg: 18,
      torsionalTwistDeg: 0,
      upperBodyCounterRotationDeg: -28,
      boardHeadingDeg: 45,
      speedMps: 3.8,
    }),
    commonErrorLabel: '重心不敢压前脚，靠后脚硬扫板尾',
    keyframes: [
      {
        t: 0,
        label: '斜滑准备',
        cue: '稳定后刃斜滑，前脚占 55% 压力',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0.25,
          comLateral: 0.5,
          edgeAngleDeg: 25,
          torsionalTwistDeg: 0,
          boardHeadingDeg: 62,
          speedMps: 3.2,
        }),
      },
      {
        t: 0.5,
        label: '前脚放平下指滚落线',
        cue: '右脚先放平产生拧板，板头顺坡加速',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0.35,
          comLateral: 0.12,
          edgeAngleDeg: 6,
          torsionalTwistDeg: -10,
          boardHeadingDeg: 18,
          speedMps: 4.2,
        }),
      },
      {
        t: 1,
        label: '重新立刃回到斜滑',
        cue: '双脚回到后刃，划出半弧减速',
        params: withOverrides({
          slopeAngleDeg: 11,
          comForeAft: 0.15,
          comLateral: 0.55,
          edgeAngleDeg: 28,
          torsionalTwistDeg: 0,
          boardHeadingDeg: 68,
          speedMps: 2.8,
        }),
      },
    ],
    relatedFaultIds: ['backseat-riding', 'counter-rotation'],
  },
  {
    id: 'turning-novice-c-turn',
    stage: 'turning',
    stageLabel: '4. 独立转弯 Turning',
    titleZh: '独立 C 型转弯',
    titleEn: 'Novice C-Turns (Heel ↔ Toe)',
    prerequisites: ['turning-garland'],
    externalFocusCue: '放平雪板大胆通过滚落线，等板头指向山下后再柔和切换新刃完成完整 C 字弧。',
    krGoal: '分别独立完成干净的后刃转前刃与前刃转后刃 C 型弯，出弯速度可控且不卡刃。',
    recommendedSlopeDeg: [9, 15],
    referenceParams: withOverrides({
      slopeAngleDeg: 12,
      comForeAft: 0.28,
      comLateral: -0.42,
      kneeFlexion: 0.5,
      edgeAngleDeg: -24,
      torsionalTwistDeg: -6,
      boardHeadingDeg: -38,
      speedMps: 4.5,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 12,
      comForeAft: -0.5,
      comLateral: -0.15,
      edgeAngleDeg: -18,
      upperBodyCounterRotationDeg: 36,
      boardHeadingDeg: 35,
      speedMps: 4.5,
    }),
    commonErrorLabel: '未过滚落线就提前切下坡刃 + 后坐反拧',
    keyframes: [
      {
        t: 0,
        label: '旧刃斜滑（后刃）',
        cue: '保持站姿对齐，前脚略增压准备入弯',
        params: withOverrides({
          slopeAngleDeg: 12,
          comForeAft: 0.25,
          comLateral: 0.48,
          edgeAngleDeg: 24,
          boardHeadingDeg: 58,
          speedMps: 3.6,
        }),
      },
      {
        t: 0.35,
        label: '放平过滚落线（换刃窗口）',
        cue: '右脚先放平，板头直指滚落线，重心平稳过渡',
        params: withOverrides({
          slopeAngleDeg: 12,
          comForeAft: 0.32,
          comLateral: 0,
          edgeAngleDeg: 0,
          torsionalTwistDeg: -8,
          boardHeadingDeg: 0,
          speedMps: 4.8,
        }),
      },
      {
        t: 0.7,
        label: '建立新刃（前刃入弧）',
        cue: '胫骨顶鞋舌、髋部向前刃送出，向左划弧',
        params: withOverrides({
          slopeAngleDeg: 12,
          comForeAft: 0.22,
          comLateral: -0.48,
          edgeAngleDeg: -26,
          torsionalTwistDeg: -3,
          boardHeadingDeg: -42,
          speedMps: 4.4,
        }),
      },
      {
        t: 1,
        label: '闭合收弯控速',
        cue: '顺势完成 C 型弧线，速度降至可控区间',
        params: withOverrides({
          slopeAngleDeg: 12,
          comForeAft: 0.1,
          comLateral: -0.58,
          edgeAngleDeg: -32,
          torsionalTwistDeg: 0,
          boardHeadingDeg: -72,
          speedMps: 2.5,
        }),
      },
    ],
    relatedFaultIds: ['downhill-edge-catch', 'backseat-riding', 'counter-rotation'],
  },
  {
    id: 'flow-linked-s-turns',
    stage: 'flow',
    stageLabel: '5. 连续换刃 Flow',
    titleZh: '连续 S 型换刃',
    titleEn: 'Linked S-Turns',
    prerequisites: ['turning-novice-c-turn'],
    externalFocusCue: '把上一个弯的收尾当成下一个弯的起点，用稳定的上下屈伸节奏串联左右弧线。',
    krGoal: '在完整绿道上连续完成 6 个以上节奏均匀的左右换刃，无长时间推坡刹停。',
    recommendedSlopeDeg: [10, 16],
    referenceParams: withOverrides({
      slopeAngleDeg: 13,
      comForeAft: 0.24,
      comLateral: 0.52,
      kneeFlexion: 0.54,
      edgeAngleDeg: 30,
      torsionalTwistDeg: 4,
      boardHeadingDeg: 32,
      speedMps: 5.5,
    }),
    commonErrorParams: withOverrides({
      slopeAngleDeg: 13,
      comForeAft: -0.42,
      comLateral: 0.3,
      kneeFlexion: 0.14,
      hipHinge: 0.62,
      edgeAngleDeg: 20,
      upperBodyCounterRotationDeg: -34,
      boardHeadingDeg: 32,
      speedMps: 5.5,
    }),
    commonErrorLabel: '换刃间断推坡 + 僵直腿甩后脚',
    keyframes: [
      {
        t: 0,
        label: '后刃弧中段',
        cue: '屈膝压稳后刃向右划弧',
        params: withOverrides({
          slopeAngleDeg: 13,
          comForeAft: 0.22,
          comLateral: 0.55,
          kneeFlexion: 0.58,
          edgeAngleDeg: 30,
          boardHeadingDeg: 40,
          speedMps: 5.2,
        }),
      },
      {
        t: 0.28,
        label: '伸展释放切前刃',
        cue: '柔和起身减压，右脚引导放平过滚落线',
        params: withOverrides({
          slopeAngleDeg: 13,
          comForeAft: 0.3,
          comLateral: 0,
          kneeFlexion: 0.3,
          edgeAngleDeg: 0,
          torsionalTwistDeg: -8,
          boardHeadingDeg: 0,
          speedMps: 5.8,
        }),
      },
      {
        t: 0.55,
        label: '前刃弧中段',
        cue: '渐进屈膝压稳前刃向左划弧',
        params: withOverrides({
          slopeAngleDeg: 13,
          comForeAft: 0.22,
          comLateral: -0.55,
          kneeFlexion: 0.58,
          edgeAngleDeg: -30,
          boardHeadingDeg: -40,
          speedMps: 5.2,
        }),
      },
      {
        t: 0.82,
        label: '再次释放切后刃',
        cue: '右脚引导放平，自然过渡回后刃',
        params: withOverrides({
          slopeAngleDeg: 13,
          comForeAft: 0.3,
          comLateral: 0,
          kneeFlexion: 0.3,
          edgeAngleDeg: 0,
          torsionalTwistDeg: 8,
          boardHeadingDeg: 0,
          speedMps: 5.8,
        }),
      },
      {
        t: 1,
        label: '衔接下一后刃弯',
        cue: '保持视线前瞻，进入下一个对称弧线',
        params: withOverrides({
          slopeAngleDeg: 13,
          comForeAft: 0.22,
          comLateral: 0.55,
          kneeFlexion: 0.58,
          edgeAngleDeg: 30,
          boardHeadingDeg: 40,
          speedMps: 5.2,
        }),
      },
    ],
    relatedFaultIds: ['backseat-riding', 'counter-rotation', 'stiff-legs', 'downhill-edge-catch'],
  },
];

export const SKILL_BY_ID: ReadonlyMap<string, SkillNode> = new Map(
  CASI_GOOFY_SKILL_TREE.map((skill) => [skill.id, skill]),
);

export function getSkillById(skillId: string): SkillNode {
  return SKILL_BY_ID.get(skillId) ?? CASI_GOOFY_SKILL_TREE[0];
}

export const CASI_STAGE_ORDER: { id: CasiStageId; label: string }[] = [
  { id: 'basics', label: '1. 基础认知 Basics' },
  { id: 'sliding', label: '2. 滑行控速 Sliding' },
  { id: 'control', label: '3. 控速控向 Control' },
  { id: 'turning', label: '4. 独立转弯 Turning' },
  { id: 'flow', label: '5. 连续换刃 Flow' },
];

export const SKILL_BOOKMARK_ORDER: readonly SkillBookmarkStatus[] = ['unseen', 'studied', 'focus'];

/**
 * Cycles a skill's personal study bookmark: unseen -> studied -> focus -> unseen.
 */
export function cycleSkillBookmarkStatus(
  current: SkillBookmarkStatus = 'unseen',
): SkillBookmarkStatus {
  if (current === 'unseen') return 'studied';
  if (current === 'studied') return 'focus';
  return 'unseen';
}

/**
 * Resolves a skill's bookmark status safely, defaulting unknown entries to 'unseen'.
 */
export function getSkillBookmarkStatus(
  bookmarks: Record<string, SkillBookmarkStatus>,
  skillId: string,
): SkillBookmarkStatus {
  const status = bookmarks[skillId];
  if (status === 'studied' || status === 'focus') return status;
  return 'unseen';
}

/**
 * Suggests a skill to open next in the non-gated roadmap:
 * 1. First skill bookmarked as 'focus' (重点练)
 * 2. First skill still 'unseen' (未看)
 * 3. Fallback to Skill 1 (Basic Athletic Stance)
 */
export function getNextRecommendedSkill(bookmarks: Record<string, SkillBookmarkStatus>): SkillNode {
  const focusSkill = CASI_GOOFY_SKILL_TREE.find(
    (node) => getSkillBookmarkStatus(bookmarks, node.id) === 'focus',
  );
  if (focusSkill) return focusSkill;

  const unseenSkill = CASI_GOOFY_SKILL_TREE.find(
    (node) => getSkillBookmarkStatus(bookmarks, node.id) === 'unseen',
  );
  if (unseenSkill) return unseenSkill;

  return CASI_GOOFY_SKILL_TREE[0];
}

/**
 * Computes per-stage counts of 'studied' (已学) and 'focus' (重点练) bookmarks
 * across all 5 CASI QuickRide stages.
 */
export function getStageBookmarkStats(
  bookmarks: Record<string, SkillBookmarkStatus>,
): StageBookmarkStats[] {
  return CASI_STAGE_ORDER.map(({ id, label }) => {
    const nodes = CASI_GOOFY_SKILL_TREE.filter((n) => n.stage === id);
    let studiedCount = 0;
    let focusCount = 0;

    for (const node of nodes) {
      const status = getSkillBookmarkStatus(bookmarks, node.id);
      if (status === 'studied') studiedCount += 1;
      if (status === 'focus') focusCount += 1;
    }

    return {
      stage: id,
      stageLabel: label,
      total: nodes.length,
      studiedCount,
      focusCount,
    };
  });
}
