import {
  CASI_GOOFY_SKILL_TREE,
  SKILL_BY_ID,
  UNLOCK_QUALIFYING_LEVEL_SET,
  getSkillById,
} from './casiGoofyCurriculum';
import type {
  OnboardingTriageInput,
  OnboardingTriageResult,
  SkillProgressSummary,
} from './types';

function pickRecommendedSkillId(input: OnboardingTriageInput): {
  skillId: string;
  rationaleZh: string;
} {
  const { abilityLevel, comfortSlope, mainLeak } = input;

  switch (abilityLevel) {
    case 'brand-new':
      return {
        skillId: 'basics-stance',
        rationaleZh:
          '你目前处于零基础起步阶段，先建立 Goofy（右脚在前）居中运动站姿与雪板对齐感，是避免后期折髋与卡刃的最重要地基。',
      };

    case 'one-foot-gliding':
      if (mainLeak === 'balance-and-stance' || comfortSlope === 'flat-magic-carpet') {
        return {
          skillId: 'basics-straight-glide',
          rationaleZh:
            '已具备平地推滑经验，建议先在缓坡用单脚直线滑行巩固前脚（右脚）承重与放松缓冲，克服对速度的后仰反射。',
        };
      }
      if (mainLeak === 'speed-and-rhythm') {
        return {
          skillId: 'sliding-j-turn-toe',
          rationaleZh:
            '单脚直滑已较稳定，推荐通过单脚前刃 J 型转弯练习胫骨顶鞋舌向左划弧控速，提前建立前刃信心。',
        };
      }
      return {
        skillId: 'sliding-j-turn-heel',
        rationaleZh:
          '单脚直滑基础已具备，建议进入单脚后刃 J 型转弯，学会用右脚轻微抬脚尖向右划弧稳稳刹停。',
      };

    case 'sideslipping':
      if (mainLeak === 'balance-and-stance' || comfortSlope === 'flat-magic-carpet') {
        return {
          skillId: 'control-sideslip-heel',
          rationaleZh:
            '当前处于双脚推坡阶段，先打磨后刃推坡的 50/50 双脚压力与油门/刹车控速感，确保随时 2 米内稳停。',
        };
      }
      if (mainLeak === 'edge-control-catch') {
        return {
          skillId: 'control-sideslip-toe',
          rationaleZh:
            '你最需要攻克的是用刃稳定与防卡刃，建议强化前刃推坡（髋部贴近山坡、不撅屁股），彻底消除下坡刃误卡。',
        };
      }
      return {
        skillId: 'control-pendulum-heel',
        rationaleZh:
          '推坡控速已基本成型，建议升级到后刃落叶飘，通过重心向板头（右脚）与板尾（左脚）平滑转移学会控制横穿方向。',
      };

    case 'falling-leaf':
      if (mainLeak === 'balance-and-stance' || mainLeak === 'edge-control-catch') {
        return {
          skillId: 'control-pendulum-toe',
          rationaleZh:
            '已能完成基础落叶飘，建议补齐前刃落叶飘的左右控向与视野引导，让双刃横穿能力达到对称。',
        };
      }
      return {
        skillId: 'turning-garland',
        rationaleZh:
          '落叶飘控速已经熟练，下一步关键是通过花环练习（半弯）学会“只让右脚先放平产生拧板”，建立板头下指滚落线的信任感。',
      };

    case 'linking-turns':
      if (comfortSlope === 'blue-intermediate' && mainLeak === 'speed-and-rhythm') {
        return {
          skillId: 'flow-linked-s-turns',
          rationaleZh:
            '你已具备在较陡雪道衔接弯形的能力，建议直接打磨连续 S 型换刃的上下屈伸节奏与板头顺畅换刃。',
        };
      }
      return {
        skillId: 'turning-novice-c-turn',
        rationaleZh:
          '你已进入独立转弯阶段，重点攻克独立 C 型转弯的“放平过滚落线 → 柔和切新刃”窗口，消除提前甩尾与卡刃隐患。',
      };
  }
}

/**
 * Pure domain triage for Goofy beginners.
 * Maps self-reported ability, slope comfort, and primary technical leak to a CASI QuickRide node,
 * computes unmet prerequisites against real on-snow progress, and NEVER grants mastery.
 */
export function evaluateOnboardingTriage(
  input: OnboardingTriageInput,
  progressBySkillId?: Record<string, SkillProgressSummary>,
): OnboardingTriageResult {
  const picked = pickRecommendedSkillId(input);
  const targetSkill = SKILL_BY_ID.get(picked.skillId) ?? CASI_GOOFY_SKILL_TREE[0];

  const unmetPrerequisiteIds: string[] = [];
  for (const prereqId of targetSkill.prerequisites) {
    const mastery = progressBySkillId?.[prereqId]?.mastery ?? 'locked';
    if (!UNLOCK_QUALIFYING_LEVEL_SET.has(mastery)) {
      unmetPrerequisiteIds.push(prereqId);
    }
  }

  let firstMissionNoteZh: string;
  if (unmetPrerequisiteIds.length > 0) {
    const prereqNames = unmetPrerequisiteIds
      .map((id) => getSkillById(id).titleZh)
      .join('、');
    firstMissionNoteZh = `你可以先在 3D 示教中预习「${targetSkill.titleZh}」；按真实雪场通关规则，请先在雪场完成前置技能（${prereqNames}）的实操记录，系统不会因问卷跳过雪面验证。`;
  } else {
    firstMissionNoteZh = `建议先在 3D 示教中观察「${targetSkill.titleZh}」的动作要领，随后带上雪场任务单去真雪完成首次实操并打卡记录。`;
  }

  return {
    recommendedSkillId: targetSkill.id,
    rationaleZh: picked.rationaleZh,
    unmetPrerequisiteIds,
    firstMissionNoteZh,
  };
}
