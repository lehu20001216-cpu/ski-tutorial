import { CASI_GOOFY_SKILL_TREE, isSkillUnlocked } from './casiGoofyCurriculum';
import type {
  OnSnowSessionLog,
  RetentionStatus,
  SkillMasteryLevel,
  SkillTransferSummary,
} from './types';

function daysBetween(olderIso: string, newerIso: string): number {
  const a = Date.parse(olderIso);
  const b = Date.parse(newerIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / (1000 * 60 * 60 * 24)));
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
 * Never grants 'proficient' or 'mastered' from screen viewing alone.
 */
export function evaluateSkillTransfer(
  logs: OnSnowSessionLog[],
  cognitiveCompletedIds: string[],
  todayIso: string,
): Record<string, SkillTransferSummary> {
  const rawMastery: Record<string, SkillMasteryLevel> = {};
  const summaries: Record<string, SkillTransferSummary> = {};

  for (const skill of CASI_GOOFY_SKILL_TREE) {
    const skillLogs = logs
      .filter((l) => l.skillId === skill.id)
      .sort((a, b) => a.dateIso.localeCompare(b.dateIso));

    const unlocked = isSkillUnlocked(skill.id, rawMastery);
    const hasCognitive = cognitiveCompletedIds.includes(skill.id);

    let mastery: SkillMasteryLevel = 'locked';
    if (!unlocked && skillLogs.length === 0) {
      mastery = 'locked';
    } else if (skillLogs.length === 0) {
      mastery = hasCognitive ? 'cognitive' : 'cognitive';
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
    const daysSinceLast = latest ? daysBetween(latest.dateIso, todayIso) : null;
    const retention = computeRetentionStatus(daysSinceLast);

    let nextActionZh = '完成前置技能的雪场实操后再解锁。';
    if (mastery === 'cognitive') {
      nextActionZh = '先在 3D 示教与生物力学实验室熟悉要领，然后带任务单上雪实操。';
    } else if (mastery === 'practicing') {
      nextActionZh = '继续在缓坡练习，目标是连续 2 次训练成功率 ≥ 70% 且零卡刃。';
    } else if (mastery === 'proficient') {
      nextActionZh =
        '间隔至少 24 小时后在不同坡度/雪质下复测成功率 ≥ 80%，完成保持与迁移认证。';
    } else if (mastery === 'mastered') {
      nextActionZh =
        retention === 'needs-refresh'
          ? '距离上次验证已超过 21 天，建议下一次雪场热身复训 2 趟。'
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
