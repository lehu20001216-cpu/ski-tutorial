import { getSkillById } from './casiGoofyCurriculum';
import { FAULT_CATALOG, getFaultById } from './faultCatalog';
import type { PocketFieldAid, SkillKeyframe } from './types';

function pickThreeKeyframes(keyframes: SkillKeyframe[]): [SkillKeyframe, SkillKeyframe, SkillKeyframe] {
  if (keyframes.length >= 3) {
    const midIdx = Math.floor(keyframes.length / 2);
    return [keyframes[0], keyframes[midIdx], keyframes[keyframes.length - 1]];
  }
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1] ?? first;
  return [first, first, last];
}

/**
 * Builds a concise, glanceable Just-in-Time Field Aid (雪场随身口袋卡)
 * for any CASI QuickRide Goofy skill, strictly derived from pure domain data.
 */
export function buildPocketFieldAid(skillId: string): PocketFieldAid {
  const skill = getSkillById(skillId);
  const [kfStart, kfMid, kfEnd] = pickThreeKeyframes(skill.keyframes);

  const actionableCues: [string, string, string] = [
    `${kfStart.label}：${kfStart.cue}`,
    `${kfMid.label}：${kfMid.cue}`,
    `${kfEnd.label}：${kfEnd.cue}`,
  ];

  const primaryFaultId = skill.relatedFaultIds[0];
  const primaryFault =
    (primaryFaultId ? getFaultById(primaryFaultId) : undefined) ?? FAULT_CATALOG[0];

  return {
    skillId: skill.id,
    stageLabel: skill.stageLabel,
    titleZh: skill.titleZh,
    titleEn: skill.titleEn,
    recommendedSlopeDeg: skill.recommendedSlopeDeg,
    mantraZh: skill.externalFocusCue,
    actionableCues,
    redLine: {
      faultId: primaryFault.id,
      titleZh: primaryFault.titleZh,
      titleEn: primaryFault.titleEn,
      kpWarningZh: primaryFault.kpFeedback,
      krRiskZh: primaryFault.krFeedback,
      correctiveDrillZh: primaryFault.correctiveDrill,
      errorParams: primaryFault.exampleErrorParams,
    },
    krGoalZh: skill.krGoal,
  };
}

/**
 * Formats a Pocket Field Aid card as clean plain text / Markdown for one-click
 * copying to a phone memo or chat before heading onto the lift.
 */
export function formatPocketFieldAidAsText(
  card: PocketFieldAid,
  personalNote: string = '',
): string {
  const lines: string[] = [
    `# 雪场随身口袋卡 · ${card.titleZh}（${card.titleEn}）`,
    `阶段：${card.stageLabel} · 建议坡度 ${card.recommendedSlopeDeg[0]}°–${card.recommendedSlopeDeg[1]}°`,
    '',
    `## 核心外焦点口诀`,
    card.mantraZh,
    '',
    `## 3 条雪场可执行提示`,
    `1. ${card.actionableCues[0]}`,
    `2. ${card.actionableCues[1]}`,
    `3. ${card.actionableCues[2]}`,
    '',
    `## 防卡刃红线：${card.redLine.titleZh}`,
    `- 风险预警：${card.redLine.krRiskZh}`,
    `- 纠错动作：${card.redLine.correctiveDrillZh}`,
  ];

  const trimmedNote = personalNote.trim();
  if (trimmedNote.length > 0) {
    lines.push('', `## 我的随手记`, trimmedNote);
  }

  return lines.join('\n');
}
