import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOFY_NEUTRAL_PARAMS,
  evaluateBiomechanics,
  interpolateSkillKeyframes,
} from './biomechanicsEngine';
import {
  CASI_GOOFY_SKILL_TREE,
  cycleSkillBookmarkStatus,
  getNextRecommendedSkill,
  getSkillBookmarkStatus,
  getSkillById,
  getStageBookmarkStats,
} from './casiGoofyCurriculum';
import {
  FAULT_CATALOG,
  SYMPTOM_OPTIONS,
  diagnoseFaults,
  matchFaultsBySymptoms,
} from './faultCatalog';
import {
  buildPocketFieldAid,
  buildPocketFieldCard,
  formatPocketFieldAidAsText,
} from './transferEvaluation';
import type { SkillBookmarkStatus } from './types';

describe('CASI Goofy Non-Gated Curriculum & Study Bookmarks', () => {
  it('contains 12 nodes across all 5 CASI QuickRide stages with valid prerequisite links', () => {
    expect(CASI_GOOFY_SKILL_TREE).toHaveLength(12);
    const ids = new Set(CASI_GOOFY_SKILL_TREE.map((s) => s.id));
    for (const node of CASI_GOOFY_SKILL_TREE) {
      for (const pre of node.prerequisites) {
        expect(ids.has(pre)).toBe(true);
      }
    }
  });

  it('cycles personal study bookmarks cleanly (unseen -> studied -> focus -> unseen)', () => {
    expect(cycleSkillBookmarkStatus('unseen')).toBe('studied');
    expect(cycleSkillBookmarkStatus('studied')).toBe('focus');
    expect(cycleSkillBookmarkStatus('focus')).toBe('unseen');

    expect(getSkillBookmarkStatus({}, 'basics-stance')).toBe('unseen');
    expect(getSkillBookmarkStatus({ 'basics-stance': 'focus' }, 'basics-stance')).toBe('focus');
  });

  it('computes per-stage studied/focus counts and recommends focus -> unseen -> first skill', () => {
    expect(getNextRecommendedSkill({}).id).toBe('basics-stance');

    const emptyStages = getStageBookmarkStats({});
    expect(emptyStages).toHaveLength(5);
    expect(emptyStages.every((s) => s.studiedCount === 0 && s.focusCount === 0)).toBe(true);

    const bookmarks: Record<string, SkillBookmarkStatus> = {
      'basics-stance': 'studied',
      'basics-skating': 'studied',
      'control-sideslip-heel': 'focus',
    };
    // Focus skill takes priority over unseen skills
    expect(getNextRecommendedSkill(bookmarks).id).toBe('control-sideslip-heel');

    const stats = getStageBookmarkStats(bookmarks);
    const basicsStage = stats.find((s) => s.stage === 'basics');
    const controlStage = stats.find((s) => s.stage === 'control');
    expect(basicsStage?.studiedCount).toBe(2);
    expect(basicsStage?.focusCount).toBe(0);
    expect(controlStage?.focusCount).toBe(1);

    // Without focus skills, recommends first unseen skill
    expect(
      getNextRecommendedSkill({
        'basics-stance': 'studied',
        'basics-skating': 'studied',
      }).id,
    ).toBe('basics-straight-glide');

    // When all skills are studied, falls back to Skill 1
    const allStudied = Object.fromEntries(
      CASI_GOOFY_SKILL_TREE.map((s) => [s.id, 'studied' as const]),
    );
    expect(getNextRecommendedSkill(allStudied).id).toBe('basics-stance');
  });
});

describe('Biomechanics Engine (Goofy Phase 1)', () => {
  it('maps positive edge angle to heelside-right and negative to toeside-left', () => {
    const heel = evaluateBiomechanics({
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      edgeAngleDeg: 25,
      comLateral: 0.5,
    });
    expect(heel.activeEdge).toBe('heel');
    expect(heel.turnDirection).toBe('heelside-right');
    expect(heel.turnRadiusM).not.toBeNull();

    const toe = evaluateBiomechanics({
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      edgeAngleDeg: -25,
      comLateral: -0.5,
    });
    expect(toe.activeEdge).toBe('toe');
    expect(toe.turnDirection).toBe('toeside-left');
  });

  it('flags back-seat riding when COM shifts strongly to rear (left) foot', () => {
    const params = {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      comForeAft: -0.65,
    };
    const sim = evaluateBiomechanics(params);
    expect(sim.frontFootPressurePct).toBeLessThan(40);
    const faults = diagnoseFaults(params, sim);
    expect(faults.some((f) => f.id === 'backseat-riding')).toBe(true);
  });

  it('flags high catch-edge risk when engaging downhill edge during traverse', () => {
    const params = {
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      boardHeadingDeg: 80, // Nose right, toe edge (-Z) is downhill
      edgeAngleDeg: -15, // Engaging toe edge while traversing -> downhill edge catch
      speedMps: 4.5,
    };
    const sim = evaluateBiomechanics(params);
    expect(sim.catchEdgeRisk).toBeGreaterThanOrEqual(60);
    const faults = diagnoseFaults(params, sim);
    expect(faults.some((f) => f.id === 'downhill-edge-catch')).toBe(true);
  });

  it('interpolates skill keyframes smoothly at t=0, t=0.5, t=1 and clamps out-of-range t', () => {
    const cTurn = getSkillById('turning-novice-c-turn');

    const start = interpolateSkillKeyframes(cTurn, 0);
    expect(start.activeKeyframeIndex).toBe(0);
    expect(start.params.edgeAngleDeg).toBe(cTurn.keyframes[0].params.edgeAngleDeg);

    const end = interpolateSkillKeyframes(cTurn, 1);
    expect(end.activeKeyframeIndex).toBe(cTurn.keyframes.length - 1);
    expect(end.params.edgeAngleDeg).toBe(
      cTurn.keyframes[cTurn.keyframes.length - 1].params.edgeAngleDeg,
    );

    const mid = interpolateSkillKeyframes(cTurn, 0.5);
    expect(mid.params.edgeAngleDeg).toBeLessThanOrEqual(0);
    expect(mid.params.edgeAngleDeg).toBeGreaterThanOrEqual(-26);
    expect(mid.phaseLabel.length).toBeGreaterThan(0);

    // Clamping checks
    const below = interpolateSkillKeyframes(cTurn, -0.5);
    expect(below.params).toEqual(start.params);
    const above = interpolateSkillKeyframes(cTurn, 1.8);
    expect(above.params).toEqual(end.params);
  });

  it('conserves 4-quadrant pressure strictly to 100 across extreme parameter combinations', () => {
    const testCases = [
      DEFAULT_GOOFY_NEUTRAL_PARAMS,
      {
        ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
        comForeAft: 1,
        comLateral: 1,
        edgeAngleDeg: 55,
        torsionalTwistDeg: 15,
      },
      {
        ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
        comForeAft: -1,
        comLateral: -1,
        edgeAngleDeg: -55,
        torsionalTwistDeg: -15,
      },
      {
        ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
        comForeAft: 0.33,
        comLateral: -0.47,
        edgeAngleDeg: 19,
        torsionalTwistDeg: -11,
      },
    ];

    for (const tc of testCases) {
      const sim = evaluateBiomechanics(tc);
      const { frontToe, frontHeel, rearToe, rearHeel } = sim.quadrantPressure;
      expect(frontToe + frontHeel + rearToe + rearHeel).toBe(100);
      expect(frontToe + frontHeel).toBe(sim.frontFootPressurePct);
      expect(rearToe + rearHeel).toBe(sim.rearFootPressurePct);
      expect(frontToe).toBeGreaterThanOrEqual(0);
      expect(frontHeel).toBeGreaterThanOrEqual(0);
      expect(rearToe).toBeGreaterThanOrEqual(0);
      expect(rearHeel).toBeGreaterThanOrEqual(0);
    }
  });

  it('computes bounded balancing arm poses, torsional twist response, and gaze target', () => {
    const neutral = evaluateBiomechanics(DEFAULT_GOOFY_NEUTRAL_PARAMS);
    const leaned = evaluateBiomechanics({
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      comLateral: 0.7,
      edgeAngleDeg: 35,
      torsionalTwistDeg: -12,
      upperBodyCounterRotationDeg: 25,
    });

    // Arms extend outward from shoulders in finite bounds
    expect(leaned.skeleton.rightHand.x).toBeGreaterThan(leaned.skeleton.rightShoulder.x);
    expect(leaned.skeleton.leftHand.x).toBeLessThan(leaned.skeleton.leftShoulder.x);
    expect(leaned.skeleton.rightElbow.y).toBeGreaterThan(0.5);
    expect(leaned.skeleton.leftElbow.y).toBeGreaterThan(0.5);

    // Torsional twist differentiates front (right) vs rear (left) knee Z
    expect(leaned.skeleton.rightKnee.z).not.toBe(leaned.skeleton.leftKnee.z);

    // Gaze leads toward Goofy nose (+X) and into heel turn (+Z)
    expect(neutral.skeleton.gazeTarget.x).toBeGreaterThan(neutral.skeleton.head.x);
    expect(leaned.skeleton.gazeTarget.z).toBeGreaterThan(neutral.skeleton.gazeTarget.z);

    // COM eccentricity stays normalized in [-1, 1]
    expect(leaned.comEccentricity.foreAftRatio).toBeGreaterThanOrEqual(-1);
    expect(leaned.comEccentricity.foreAftRatio).toBeLessThanOrEqual(1);
    expect(leaned.comEccentricity.lateralRatio).toBeGreaterThanOrEqual(-1);
    expect(leaned.comEccentricity.lateralRatio).toBeLessThanOrEqual(1);
  });

  it('guards NaN/Infinity inputs, knee hyperextension, and over-squat penalty', () => {
    const nanSim = evaluateBiomechanics({
      slopeAngleDeg: Number.NaN,
      comForeAft: Number.POSITIVE_INFINITY,
      comLateral: Number.NEGATIVE_INFINITY,
      kneeFlexion: Number.NaN,
      hipHinge: Number.NaN,
      edgeAngleDeg: Number.NaN,
      torsionalTwistDeg: Number.NaN,
      upperBodyCounterRotationDeg: Number.NaN,
      boardHeadingDeg: Number.NaN,
      speedMps: Number.NaN,
    });
    expect(Number.isFinite(nanSim.frontFootPressurePct)).toBe(true);
    expect(Number.isFinite(nanSim.balanceScore)).toBe(true);
    expect(Number.isFinite(nanSim.catchEdgeRisk)).toBe(true);
    expect(Number.isFinite(nanSim.skeleton.com.x)).toBe(true);
    expect(Object.is(nanSim.comEccentricity.foreAftRatio, -0)).toBe(false);

    // Extreme heel lateral + low knee flexion must never hyperextend knee backward (z <= -0.01)
    const extremeSim = evaluateBiomechanics({
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      kneeFlexion: 0,
      comLateral: 1,
      torsionalTwistDeg: 0,
    });
    expect(extremeSim.skeleton.rightKnee.z).toBeLessThanOrEqual(-0.01);
    expect(extremeSim.skeleton.leftKnee.z).toBeLessThanOrEqual(-0.01);

    // Over-squat penalty drops heelside-low-sit balanceScore well below 85
    const lowSitFault = FAULT_CATALOG.find((f) => f.id === 'heelside-low-sit')!;
    const lowSitSim = evaluateBiomechanics(lowSitFault.exampleErrorParams);
    expect(lowSitSim.balanceScore).toBeLessThan(85);
  });
});

describe('CASI 8-Fault Catalog & Symptom Reverse Lookup', () => {
  it('contains 8 faults and each exampleErrorParams triggers its own detector', () => {
    expect(FAULT_CATALOG).toHaveLength(8);
    expect(SYMPTOM_OPTIONS.length).toBeGreaterThanOrEqual(6);

    // Neutral stance should not trigger any fault
    const neutralSim = evaluateBiomechanics(DEFAULT_GOOFY_NEUTRAL_PARAMS);
    expect(diagnoseFaults(DEFAULT_GOOFY_NEUTRAL_PARAMS, neutralSim)).toHaveLength(0);

    // Every fault's exampleErrorParams must trigger that fault
    for (const fault of FAULT_CATALOG) {
      const sim = evaluateBiomechanics(fault.exampleErrorParams);
      expect(fault.detect(fault.exampleErrorParams, sim)).toBe(true);
      expect(fault.symptomTags.length).toBeGreaterThan(0);
    }
  });

  it('ranks relevant faults highest when matching on-snow symptoms', () => {
    const faceplantMatches = matchFaultsBySymptoms(['toeside-faceplant']);
    expect(faceplantMatches.length).toBeGreaterThanOrEqual(2);
    expect(faceplantMatches[0].fault.id).toBe('downhill-edge-catch');
    expect(faceplantMatches[0].matchedSymptomLabels).toContain('换前刃瞬间板头卡雪摔脸');

    const multiMatches = matchFaultsBySymptoms(['nose-wont-drop', 'butt-falls-back']);
    expect(multiMatches[0].fault.id).toBe('backseat-riding');
    expect(multiMatches[0].matchedSymptomIds).toHaveLength(2);
  });

  it('maintains bidirectional symptom/fault consistency and zero high-severity faults on referenceParams & Falling Leaf keyframes', () => {
    // Bidirectional SYMPTOM_OPTIONS <-> FAULT_CATALOG.symptomTags consistency
    for (const sym of SYMPTOM_OPTIONS) {
      for (const fId of sym.faultIds) {
        const fault = FAULT_CATALOG.find((f) => f.id === fId);
        expect(fault).toBeDefined();
        expect(fault!.symptomTags).toContain(sym.id);
      }
    }
    for (const fault of FAULT_CATALOG) {
      for (const symId of fault.symptomTags) {
        const sym = SYMPTOM_OPTIONS.find((s) => s.id === symId);
        expect(sym).toBeDefined();
        expect(sym!.faultIds).toContain(fault.id);
      }
    }

    // Zero high-severity faults on referenceParams across all 12 skills
    for (const skill of CASI_GOOFY_SKILL_TREE) {
      const sim = evaluateBiomechanics(skill.referenceParams);
      const highFaults = diagnoseFaults(skill.referenceParams, sim).filter(
        (f) => f.severity === 'high',
      );
      expect(highFaults).toHaveLength(0);
    }

    // Textbook Falling Leaf tail-first keyframes (+105 / -105 deg) trigger 0 high-severity faults
    for (const id of ['control-pendulum-heel', 'control-pendulum-toe']) {
      const skill = getSkillById(id);
      for (const kf of skill.keyframes) {
        const sim = evaluateBiomechanics(kf.params);
        const highFaults = diagnoseFaults(kf.params, sim).filter((f) => f.severity === 'high');
        expect(highFaults).toHaveLength(0);
      }
    }
  });
});

describe('Just-in-Time Pocket Field Aid (雪场随身口袋卡)', () => {
  it('builds a complete pocket field-aid card for every skill in the 12-node curriculum', () => {
    for (const skill of CASI_GOOFY_SKILL_TREE) {
      const card = buildPocketFieldCard(skill, FAULT_CATALOG);
      expect(card).toEqual(buildPocketFieldAid(skill.id));
      expect(card.skillId).toBe(skill.id);
      expect(card.mantraZh).toBe(skill.externalFocusCue);
      expect(card.actionableCues).toHaveLength(3);
      expect(card.actionableCues.every((c) => c.length > 0)).toBe(true);
      expect(card.redLine.faultId).toBe(skill.relatedFaultIds[0]);
      expect(card.redLine.titleZh.length).toBeGreaterThan(0);

      // The redLine's errorParams must trigger its corresponding fault
      const fault = FAULT_CATALOG.find((f) => f.id === card.redLine.faultId)!;
      const sim = evaluateBiomechanics(card.redLine.errorParams);
      expect(fault.detect(card.redLine.errorParams, sim)).toBe(true);
    }

    // Unknown skill ID safely falls back to Skill 1
    expect(buildPocketFieldAid('non-existent').skillId).toBe('basics-stance');
  });

  it('formats the pocket card cleanly as copyable text with optional personal note', () => {
    const card = buildPocketFieldAid('turning-novice-c-turn');
    const textWithoutNote = formatPocketFieldAidAsText(card);
    expect(textWithoutNote).toContain('雪场随身口袋卡');
    expect(textWithoutNote).toContain(card.titleZh);
    expect(textWithoutNote).toContain(card.mantraZh);
    expect(textWithoutNote).toContain(card.redLine.titleZh);
    expect(textWithoutNote).not.toContain('我的随手记');

    const textWithNote = formatPocketFieldAidAsText(card, '右脚先放平再换刃');
    expect(textWithNote).toContain('我的随手记');
    expect(textWithNote).toContain('右脚先放平再换刃');
  });
});
