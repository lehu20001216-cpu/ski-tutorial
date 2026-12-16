import {
  CASI_GOOFY_SKILL_TREE,
  getRecommendedNextSkill,
  isSkillUnlocked,
} from './casiGoofyCurriculum';
import { FAULT_CATALOG, getFaultById } from './faultCatalog';
import type {
  ArchiveValidationResult,
  MissionItem,
  OnSnowMission,
  OnSnowSessionLog,
  RetentionStatus,
  SkillMasteryLevel,
  SkillTransferSummary,
  SlopeType,
  SnowCondition,
} from './types';

const VALID_SLOPE_TYPES: ReadonlySet<string> = new Set<SlopeType>([
  'flat',
  'green-gentle',
  'green-standard',
  'blue',
]);

const VALID_SNOW_CONDITIONS: ReadonlySet<string> = new Set<SnowCondition>([
  'groomed',
  'icy',
  'slush',
  'powder',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function daysBetweenMs(olderMs: number, newerMs: number): number {
  if (Number.isNaN(olderMs) || Number.isNaN(newerMs)) return 0;
  return Math.max(0, Math.floor((newerMs - olderMs) / (1000 * 60 * 60 * 24)));
}

function daysBetween(olderIso: string, newerIso: string): number {
  return daysBetweenMs(Date.parse(olderIso), Date.parse(newerIso));
}

function compareIsoAsc(a: OnSnowSessionLog, b: OnSnowSessionLog): number {
  if (a.dateIso < b.dateIso) return -1;
  if (a.dateIso > b.dateIso) return 1;
  return 0;
}

export function computeRetentionStatus(
  daysSinceLastPractice: number | null,
): RetentionStatus {
  if (daysSinceLastPractice === null) return 'untested';
  if (daysSinceLastPractice <= 7) return 'fresh';
  if (daysSinceLastPractice <= 21) return 'fading';
  return 'needs-refresh';
}

/**
 * Evaluates mastery strictly from real on-snow session logs (plus cognitive completion flag).
 * Never grants 'practicing', 'proficient', or 'mastered' from screen viewing alone.
 * Optimized to single-pass O(S + L) indexing.
 */
export function evaluateSkillTransfer(
  logs: OnSnowSessionLog[],
  cognitiveCompletedIds: string[],
  todayIso: string,
): Record<string, SkillTransferSummary> {
  // Single-pass pre-index logs by skillId
  const logsBySkill = new Map<string, OnSnowSessionLog[]>();
  for (const log of logs) {
    let bucket = logsBySkill.get(log.skillId);
    if (!bucket) {
      bucket = [];
      logsBySkill.set(log.skillId, bucket);
    }
    bucket.push(log);
  }

  const cognitiveSet = new Set(cognitiveCompletedIds);
  const todayMs = Date.parse(todayIso);
  const rawMastery: Record<string, SkillMasteryLevel> = {};
  const summaries: Record<string, SkillTransferSummary> = {};

  for (const skill of CASI_GOOFY_SKILL_TREE) {
    const rawBucket = logsBySkill.get(skill.id);
    const skillLogs = rawBucket ? [...rawBucket].sort(compareIsoAsc) : [];

    const unlocked = isSkillUnlocked(skill.id, rawMastery);
    const hasCognitive = cognitiveSet.has(skill.id);

    let mastery: SkillMasteryLevel = 'locked';
    if (!unlocked && skillLogs.length === 0) {
      mastery = 'locked';
    } else if (skillLogs.length === 0) {
      mastery = 'cognitive';
    } else {
      const qualifyingProficient = skillLogs.filter(
        (l) => l.successRatePct >= 70 && l.caughtEdgeCount === 0,
      );
      if (qualifyingProficient.length >= 2) {
        // Check Retention (>=24h / >=1 day span) + Transfer (>=2 slope/snow contexts)
        const firstGood = qualifyingProficient[0];
        const latestGood = qualifyingProficient[qualifyingProficient.length - 1];
        const retentionSpanDays = daysBetween(firstGood.dateIso, latestGood.dateIso);
        const distinctContexts = new Set(
          qualifyingProficient.map((l) => `${l.slopeType}|${l.snowCondition}`),
        );

        if (
          retentionSpanDays >= 1 &&
          latestGood.successRatePct >= 80 &&
          distinctContexts.size >= 2
        ) {
          mastery = 'mastered';
        } else {
          mastery = 'proficient';
        }
      } else {
        mastery = 'practicing';
      }
    }

    rawMastery[skill.id] = mastery;

    const latest = skillLogs.length > 0 ? skillLogs[skillLogs.length - 1] : null;
    const daysSinceLast = latest ? daysBetweenMs(Date.parse(latest.dateIso), todayMs) : null;
    const retention = computeRetentionStatus(daysSinceLast);

    let nextActionZh = '完成前置技能的雪场实操后再解锁。';
    if (mastery === 'cognitive') {
      nextActionZh = hasCognitive
        ? '已完成 3D 认知预习，带上雪场任务单去真实雪面完成首次实操。'
        : '先在 3D 示教与生物力学实验室熟悉要领，然后带任务单上雪实操。';
    } else if (mastery === 'practicing') {
      nextActionZh = '继续在缓坡练习，目标是连续 2 次训练成功率 ≥ 70% 且零卡刃。';
    } else if (mastery === 'proficient') {
      nextActionZh =
        '间隔至少 24 小时后在不同坡度/雪质下复测成功率 ≥ 80%，完成保持与迁移认证。';
    } else if (mastery === 'mastered') {
      nextActionZh =
        retention === 'needs-refresh'
          ? '距离上次验证已超过 21 天，建议下一次雪场热身复训 2 趟。'
          : retention === 'fading'
            ? '距上次实操已超过 7 天，建议下次上雪先热身复检 1–2 趟保持手感。'
            : '已通过真实雪场保持与迁移检验，可推进后续技能。';
    }

    summaries[skill.id] = {
      skillId: skill.id,
      mastery,
      retention,
      sessionCount: skillLogs.length,
      latestSuccessRatePct: latest ? latest.successRatePct : null,
      daysSinceLastPractice: daysSinceLast,
      nextActionZh,
    };
  }

  return summaries;
}

/**
 * Generates a structured 3-item on-snow mission:
 * 1. Warmup / Retention Refresh
 * 2. Primary Focus Skill (next recommended in CASI DAG)
 * 3. Targeted Fault Drill (pinned > most frequent logged fault > primary skill's related fault)
 */
export function generateOnSnowMission(
  summaries: Record<string, SkillTransferSummary>,
  logs: OnSnowSessionLog[],
  pinnedDrillFaultIds: string[],
  todayIso: string = new Date().toISOString().slice(0, 10),
): OnSnowMission {
  // 2. Pick Primary Focus Skill first so Warmup never duplicates it
  const primarySkill = getRecommendedNextSkill(summaries);
  const primarySummary = summaries[primarySkill.id];
  const primaryItem: MissionItem = {
    slot: 'primary',
    slotLabelZh: '2. 主攻突破技能（Primary Focus）',
    titleZh: primarySkill.titleZh,
    subtitleZh: `${primarySkill.stageLabel} · 建议坡度 ${primarySkill.recommendedSlopeDeg[0]}°–${primarySkill.recommendedSlopeDeg[1]}°`,
    cueZh: primarySkill.externalFocusCue,
    krTargetZh: primarySummary ? `${primarySkill.krGoal}（${primarySummary.nextActionZh}）` : primarySkill.krGoal,
    skillId: primarySkill.id,
  };

  // 1. Warmup / Retention Refresh (strictly excluding primarySkill.id)
  const needsRefresh = CASI_GOOFY_SKILL_TREE.find((s) => {
    if (s.id === primarySkill.id) return false;
    const sum = summaries[s.id];
    return (
      sum &&
      (sum.mastery === 'mastered' || sum.mastery === 'proficient') &&
      sum.retention === 'needs-refresh'
    );
  });
  const fading =
    needsRefresh ??
    CASI_GOOFY_SKILL_TREE.find((s) => {
      if (s.id === primarySkill.id) return false;
      const sum = summaries[s.id];
      return (
        sum &&
        (sum.mastery === 'mastered' ||
          sum.mastery === 'proficient' ||
          sum.mastery === 'practicing') &&
        sum.retention === 'fading'
      );
    });
  const practicedWarmup =
    fading ??
    CASI_GOOFY_SKILL_TREE.slice()
      .reverse()
      .find((s) => {
        if (s.id === primarySkill.id) return false;
        const sum = summaries[s.id];
        return sum && sum.sessionCount > 0;
      });

  const warmupItem: MissionItem = practicedWarmup
    ? (() => {
        const warmupSummary = summaries[practicedWarmup.id];
        return {
          slot: 'warmup',
          slotLabelZh: needsRefresh
            ? '1. 保持复检热身（Retention Refresh）'
            : '1. 热身与手感激活（Warmup）',
          titleZh: practicedWarmup.titleZh,
          subtitleZh:
            warmupSummary?.retention === 'needs-refresh'
              ? `距上次验证 ${warmupSummary.daysSinceLastPractice} 天 · 需复训 2 趟防衰减`
              : warmupSummary?.retention === 'fading'
                ? `距上次验证 ${warmupSummary.daysSinceLastPractice} 天 · 巩固保持率`
                : `${practicedWarmup.stageLabel} · 缓坡 2 趟激活站姿与平衡`,
          cueZh: practicedWarmup.externalFocusCue,
          krTargetZh: practicedWarmup.krGoal,
          skillId: practicedWarmup.id,
        };
      })()
    : {
        slot: 'warmup',
        slotLabelZh: '1. 平地关节激活与站姿热身（Warmup）',
        titleZh: '平地踝膝活动与 Goofy 居中站姿激活',
        subtitleZh: '上雪前 5 分钟 · 脱板/单脚平地找准双脚均匀承重感',
        cueZh: '轻柔活动脚踝、膝盖与髋关节，双脚模拟 Goofy 鸭式站位做 10 次垂直微屈伸。',
        krTargetZh: '双脚站稳无僵硬感，上下屈伸时上半身竖直居中、不折髋弯腰。',
      };

  // 3. Targeted Fault Drill
  let selectedFault = pinnedDrillFaultIds
    .map((id) => getFaultById(id))
    .find((f) => f !== undefined);
  let drillSource = '来自你加入任务单的重点纠错';

  if (!selectedFault && logs.length > 0) {
    const counts = new Map<string, number>();
    for (const log of logs) {
      for (const fId of log.observedFaultIds) {
        counts.set(fId, (counts.get(fId) ?? 0) + 1);
      }
    }
    let topFaultId: string | null = null;
    let topCount = 0;
    for (const [fId, count] of counts.entries()) {
      if (count > topCount && getFaultById(fId)) {
        topCount = count;
        topFaultId = fId;
      }
    }
    if (topFaultId) {
      selectedFault = getFaultById(topFaultId);
      drillSource = `历史复盘高频失误（出现 ${topCount} 次）`;
    }
  }

  if (!selectedFault) {
    const relatedId = primarySkill.relatedFaultIds[0];
    selectedFault = getFaultById(relatedId) ?? FAULT_CATALOG[0];
    drillSource = `针对「${primarySkill.titleZh}」的高发风险预防`;
  }

  const drillItem: MissionItem = {
    slot: 'drill',
    slotLabelZh: '3. 专项纠错练习（Targeted Fault Drill）',
    titleZh: `攻克：${selectedFault.titleZh}`,
    subtitleZh: drillSource,
    cueZh: selectedFault.correctiveDrill,
    krTargetZh: `消除现象：${selectedFault.krFeedback}`,
    faultId: selectedFault.id,
  };

  return {
    generatedForDateIso: todayIso,
    items: [warmupItem, primaryItem, drillItem],
  };
}

export function formatMissionAsMarkdown(mission: OnSnowMission): string {
  const lines: string[] = [
    `# CASI QuickRide 雪场实战任务单（Goofy · ${mission.generatedForDateIso}）`,
    '',
  ];
  for (const item of mission.items) {
    lines.push(`## ${item.slotLabelZh}：${item.titleZh}`);
    lines.push(`- **说明**：${item.subtitleZh}`);
    lines.push(`- **外部注意提示（External Focus）**：${item.cueZh}`);
    lines.push(`- **雪场可观察目标（KR）**：${item.krTargetZh}`);
    lines.push('');
  }
  lines.push('> 滑行后记得花 2 分钟在「雪场技能迁移」面板记录成功率、坡度与失误标签。');
  return lines.join('\n');
}

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

function sanitizeOwnRecord(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!FORBIDDEN_KEYS.has(key)) {
      clean[key] = raw[key];
    }
  }
  return clean;
}

/**
 * Strictly validates an imported JSON archive payload before persisting to localStorage.
 */
export function validateArchivePayload(raw: unknown): ArchiveValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '档案格式无效：根节点必须是 JSON 对象。' };
  }

  const obj = sanitizeOwnRecord(raw as Record<string, unknown>);
  if (!Array.isArray(obj.logs)) {
    return { ok: false, error: '档案缺少合法的 logs 数组字段。' };
  }
  if (obj.logs.length > 5000) {
    return { ok: false, error: '档案记录数量超过上限（最多 5000 条）。' };
  }
  if (!Array.isArray(obj.cognitiveCompletedIds)) {
    return { ok: false, error: '档案缺少合法的 cognitiveCompletedIds 数组字段。' };
  }

  const validSkillIds = new Set(CASI_GOOFY_SKILL_TREE.map((s) => s.id));
  const seenIds = new Set<string>();
  const validatedLogs: OnSnowSessionLog[] = [];

  for (let i = 0; i < obj.logs.length; i++) {
    const entry = obj.logs[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `第 ${i + 1} 条雪场记录格式无效。` };
    }
    const rec = sanitizeOwnRecord(entry as Record<string, unknown>);
    if (typeof rec.id !== 'string' || rec.id.trim().length === 0 || FORBIDDEN_KEYS.has(rec.id)) {
      return { ok: false, error: `第 ${i + 1} 条记录缺少有效 id。` };
    }
    if (seenIds.has(rec.id)) {
      return { ok: false, error: `第 ${i + 1} 条记录包含重复的 id（${rec.id}）。` };
    }
    seenIds.add(rec.id);

    if (typeof rec.skillId !== 'string' || !validSkillIds.has(rec.skillId)) {
      return { ok: false, error: `第 ${i + 1} 条记录的 skillId（${String(rec.skillId)}）不在课程树中。` };
    }
    if (typeof rec.dateIso !== 'string' || !ISO_DATE_RE.test(rec.dateIso)) {
      return { ok: false, error: `第 ${i + 1} 条记录的日期格式需为 YYYY-MM-DD。` };
    }
    const ts = Date.parse(`${rec.dateIso}T00:00:00.000Z`);
    if (Number.isNaN(ts) || new Date(ts).toISOString().slice(0, 10) !== rec.dateIso) {
      return { ok: false, error: `第 ${i + 1} 条记录的日期 ${rec.dateIso} 不是有效的日历日期。` };
    }
    if (typeof rec.slopeType !== 'string' || !VALID_SLOPE_TYPES.has(rec.slopeType)) {
      return { ok: false, error: `第 ${i + 1} 条记录的 slopeType 不合法。` };
    }
    if (typeof rec.snowCondition !== 'string' || !VALID_SNOW_CONDITIONS.has(rec.snowCondition)) {
      return { ok: false, error: `第 ${i + 1} 条记录的 snowCondition 不合法。` };
    }
    if (
      typeof rec.successRatePct !== 'number' ||
      !Number.isFinite(rec.successRatePct) ||
      rec.successRatePct < 0 ||
      rec.successRatePct > 100
    ) {
      return { ok: false, error: `第 ${i + 1} 条记录的 successRatePct 必须为 0–100 的数字。` };
    }
    if (
      typeof rec.caughtEdgeCount !== 'number' ||
      !Number.isFinite(rec.caughtEdgeCount) ||
      rec.caughtEdgeCount < 0 ||
      rec.caughtEdgeCount > 100
    ) {
      return { ok: false, error: `第 ${i + 1} 条记录的 caughtEdgeCount 必须为 0–100 的数字。` };
    }
    if (
      !Array.isArray(rec.observedFaultIds) ||
      !rec.observedFaultIds.every((f) => typeof f === 'string' && !FORBIDDEN_KEYS.has(f))
    ) {
      return { ok: false, error: `第 ${i + 1} 条记录的 observedFaultIds 必须为字符串数组。` };
    }
    if (typeof rec.notes !== 'string' || rec.notes.length > 1000) {
      return { ok: false, error: `第 ${i + 1} 条记录的 notes 必须为不超过 1000 字的字符串。` };
    }

    validatedLogs.push({
      id: rec.id,
      skillId: rec.skillId,
      dateIso: rec.dateIso,
      slopeType: rec.slopeType as SlopeType,
      snowCondition: rec.snowCondition as SnowCondition,
      successRatePct: Math.round(rec.successRatePct),
      caughtEdgeCount: Math.round(rec.caughtEdgeCount),
      observedFaultIds: [...rec.observedFaultIds],
      notes: rec.notes,
    });
  }

  const validatedCognitive: string[] = [];
  for (const id of obj.cognitiveCompletedIds) {
    if (typeof id !== 'string') {
      return { ok: false, error: 'cognitiveCompletedIds 中包含非字符串项。' };
    }
    if (!FORBIDDEN_KEYS.has(id) && validSkillIds.has(id) && !validatedCognitive.includes(id)) {
      validatedCognitive.push(id);
    }
  }

  let onboardingCompleted: boolean | undefined;
  if (obj.onboardingCompleted !== undefined) {
    if (typeof obj.onboardingCompleted !== 'boolean') {
      return { ok: false, error: 'onboardingCompleted 必须为布尔值。' };
    }
    onboardingCompleted = obj.onboardingCompleted;
  }

  let onboardingRecommendedSkillId: string | null | undefined;
  if (obj.onboardingRecommendedSkillId !== undefined) {
    if (obj.onboardingRecommendedSkillId === null) {
      onboardingRecommendedSkillId = null;
    } else if (
      typeof obj.onboardingRecommendedSkillId === 'string' &&
      !FORBIDDEN_KEYS.has(obj.onboardingRecommendedSkillId) &&
      validSkillIds.has(obj.onboardingRecommendedSkillId)
    ) {
      onboardingRecommendedSkillId = obj.onboardingRecommendedSkillId;
    } else {
      return { ok: false, error: 'onboardingRecommendedSkillId 必须为 null 或合法的课程节点 ID。' };
    }
  }

  return {
    ok: true,
    data: {
      logs: validatedLogs,
      cognitiveCompletedIds: validatedCognitive,
      ...(onboardingCompleted !== undefined ? { onboardingCompleted } : {}),
      ...(onboardingRecommendedSkillId !== undefined
        ? { onboardingRecommendedSkillId }
        : {}),
    },
  };
}
