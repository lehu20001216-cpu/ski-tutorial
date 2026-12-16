import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOFY_NEUTRAL_PARAMS,
  evaluateBiomechanics,
  interpolateSkillKeyframes,
} from './biomechanicsEngine';
import {
  CASI_GOOFY_SKILL_TREE,
  getRecommendedNextSkill,
  getSkillById,
  getStageProgress,
  isSkillUnlocked,
} from './casiGoofyCurriculum';
import {
  FAULT_CATALOG,
  SYMPTOM_OPTIONS,
  diagnoseFaults,
  matchFaultsBySymptoms,
} from './faultCatalog';
import {
  evaluateSkillTransfer,
  formatMissionAsMarkdown,
  generateOnSnowMission,
  validateArchivePayload,
} from './transferEvaluation';
import { evaluateOnboardingTriage } from './onboardingTriage';
import type { OnSnowSessionLog } from './types';

describe('CASI Goofy Curriculum DAG', () => {
  it('contains 12 nodes across all 5 CASI QuickRide stages with valid prerequisites', () => {
    expect(CASI_GOOFY_SKILL_TREE).toHaveLength(12);
    const ids = new Set(CASI_GOOFY_SKILL_TREE.map((s) => s.id));
    for (const node of CASI_GOOFY_SKILL_TREE) {
      for (const pre of node.prerequisites) {
        expect(ids.has(pre)).toBe(true);
      }
    }
  });

  it('unlocks dependent skills only after prerequisite on-snow practice', () => {
    expect(isSkillUnlocked('basics-stance', {})).toBe(true);
    expect(isSkillUnlocked('basics-skating', { 'basics-stance': 'cognitive' })).toBe(false);
    expect(isSkillUnlocked('basics-skating', { 'basics-stance': 'practicing' })).toBe(true);
  });

  it('computes stage progress and recommends the next highest-leverage skill', () => {
    const emptySummaries = evaluateSkillTransfer([], ['basics-stance'], '2026-12-16');
    expect(getRecommendedNextSkill(emptySummaries).id).toBe('basics-stance');

    const stages = getStageProgress(emptySummaries);
    expect(stages).toHaveLength(5);
    expect(stages.every((s) => s.completionPct === 0)).toBe(true);

    const logs: OnSnowSessionLog[] = [
      {
        id: 'log-1',
        skillId: 'basics-stance',
        dateIso: '2026-12-14',
        slopeType: 'flat',
        snowCondition: 'groomed',
        successRatePct: 80,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'Good stance',
      },
    ];
    const progressSummaries = evaluateSkillTransfer(logs, ['basics-stance'], '2026-12-16');
    // basics-stance is practicing, so it stays primary focus until proficient
    expect(getRecommendedNextSkill(progressSummaries).id).toBe('basics-stance');
    const basicsStage = getStageProgress(progressSummaries).find((s) => s.stage === 'basics');
    expect(basicsStage?.practicingOrAbove).toBe(1);
    expect(basicsStage?.completionPct).toBe(33);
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
      { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, comForeAft: 1, comLateral: 1, edgeAngleDeg: 55, torsionalTwistDeg: 15 },
      { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, comForeAft: -1, comLateral: -1, edgeAngleDeg: -55, torsionalTwistDeg: -15 },
      { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, comForeAft: 0.33, comLateral: -0.47, edgeAngleDeg: 19, torsionalTwistDeg: -11 },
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
});

describe('On-Snow Motor Skill Transfer Evaluation', () => {
  it('requires retention (>=24h) and transfer (>=2 contexts) to reach mastered', () => {
    const logs: OnSnowSessionLog[] = [
      {
        id: '1',
        skillId: 'basics-stance',
        dateIso: '2026-12-10',
        slopeType: 'flat',
        snowCondition: 'groomed',
        successRatePct: 80,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'Day 1 flat practice',
      },
      {
        id: '2',
        skillId: 'basics-stance',
        dateIso: '2026-12-12',
        slopeType: 'green-gentle',
        snowCondition: 'groomed',
        successRatePct: 85,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'Day 3 retention + gentle slope transfer',
      },
    ];

    const summary = evaluateSkillTransfer(logs, ['basics-stance'], '2026-12-16');
    expect(summary['basics-stance'].mastery).toBe('mastered');
    expect(summary['basics-stance'].retention).toBe('fresh');
    expect(summary['basics-skating'].mastery).toBe('cognitive');
    // Differentiate cognitive-completed vs not-yet-studied in nextActionZh
    expect(summary['basics-skating'].nextActionZh).toContain('3D 示教');
  });

  it('generates a 3-item on-snow mission prioritizing retention refresh and pinned drills', () => {
    const oldLogs: OnSnowSessionLog[] = [
      {
        id: 'old-1',
        skillId: 'basics-stance',
        dateIso: '2026-11-01',
        slopeType: 'flat',
        snowCondition: 'groomed',
        successRatePct: 85,
        caughtEdgeCount: 0,
        observedFaultIds: ['stiff-legs'],
        notes: 'Day 1',
      },
      {
        id: 'old-2',
        skillId: 'basics-stance',
        dateIso: '2026-11-05',
        slopeType: 'green-gentle',
        snowCondition: 'groomed',
        successRatePct: 90,
        caughtEdgeCount: 0,
        observedFaultIds: ['stiff-legs'],
        notes: 'Day 2',
      },
    ];

    const summaries = evaluateSkillTransfer(oldLogs, ['basics-stance', 'basics-skating'], '2026-12-16');
    expect(summaries['basics-stance'].retention).toBe('needs-refresh');

    const mission = generateOnSnowMission(
      summaries,
      oldLogs,
      ['premature-edge-whip'],
      '2026-12-16',
    );
    expect(mission.items).toHaveLength(3);
    expect(mission.items[0].slot).toBe('warmup');
    expect(mission.items[0].skillId).toBe('basics-stance');
    expect(mission.items[1].slot).toBe('primary');
    expect(mission.items[1].skillId).toBe('basics-skating');
    expect(mission.items[2].slot).toBe('drill');
    expect(mission.items[2].faultId).toBe('premature-edge-whip');

    const md = formatMissionAsMarkdown(mission);
    expect(md).toContain('CASI QuickRide 雪场实战任务单');
    expect(md).toContain('换刃过早急甩');
  });

  it('validates imported JSON archives and rejects malformed payloads', () => {
    const valid = validateArchivePayload({
      logs: [
        {
          id: 'log-1',
          skillId: 'basics-stance',
          dateIso: '2026-12-15',
          slopeType: 'flat',
          snowCondition: 'groomed',
          successRatePct: 80,
          caughtEdgeCount: 0,
          observedFaultIds: ['stiff-legs'],
          notes: 'Solid session',
        },
      ],
      cognitiveCompletedIds: ['basics-stance'],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.logs).toHaveLength(1);
    }

    expect(validateArchivePayload(null).ok).toBe(false);
    expect(validateArchivePayload({ logs: 'not-an-array', cognitiveCompletedIds: [] }).ok).toBe(false);
    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'bad-1',
            skillId: 'non-existent-skill',
            dateIso: '2026-12-15',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 80,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: '',
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);
    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'bad-2',
            skillId: 'basics-stance',
            dateIso: '2026/12/15',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 120,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: '',
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);

    // Reject impossible calendar date like 2026-02-31
    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'bad-cal',
            skillId: 'basics-stance',
            dateIso: '2026-02-31',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 80,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: '',
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);

    // Reject duplicate log IDs
    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'dup-1',
            skillId: 'basics-stance',
            dateIso: '2026-12-15',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 80,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: '',
          },
          {
            id: 'dup-1',
            skillId: 'basics-stance',
            dateIso: '2026-12-16',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 85,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: '',
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);

    // Reject excessive caughtEdgeCount (> 100) and notes (> 1000 chars)
    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'cap-1',
            skillId: 'basics-stance',
            dateIso: '2026-12-15',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 80,
            caughtEdgeCount: 150,
            observedFaultIds: [],
            notes: '',
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);

    expect(
      validateArchivePayload({
        logs: [
          {
            id: 'cap-2',
            skillId: 'basics-stance',
            dateIso: '2026-12-15',
            slopeType: 'flat',
            snowCondition: 'groomed',
            successRatePct: 80,
            caughtEdgeCount: 0,
            observedFaultIds: [],
            notes: 'x'.repeat(1001),
          },
        ],
        cognitiveCompletedIds: [],
      }).ok,
    ).toBe(false);
  });

  it('guards NaN/Infinity inputs, unknown skill IDs, empty summaries, and knee hyperextension', () => {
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

    // Unknown skill ID must not unlock
    expect(isSkillUnlocked('unknown-skill-id', {})).toBe(false);
    // Empty summaries falls back to first node
    expect(getRecommendedNextSkill({}).id).toBe(CASI_GOOFY_SKILL_TREE[0].id);

    // Extreme heel lateral + low knee flexion must never hyperextend knee backward (z <= -0.01)
    const extremeSim = evaluateBiomechanics({
      ...DEFAULT_GOOFY_NEUTRAL_PARAMS,
      kneeFlexion: 0,
      comLateral: 1,
      torsionalTwistDeg: 0,
    });
    expect(extremeSim.skeleton.rightKnee.z).toBeLessThanOrEqual(-0.01);
    expect(extremeSim.skeleton.leftKnee.z).toBeLessThanOrEqual(-0.01);

    // Over-squat penalty drops heelside-low-sit balanceScore well below 94
    const lowSitFault = FAULT_CATALOG.find((f) => f.id === 'heelside-low-sit')!;
    const lowSitSim = evaluateBiomechanics(lowSitFault.exampleErrorParams);
    expect(lowSitSim.balanceScore).toBeLessThan(85);
  });

  it('guarantees mission Slot 1 never duplicates Slot 2, bidirectional symptom/fault consistency, and zero high-severity faults on referenceParams & Falling Leaf keyframes', () => {
    // 0-log beginner mission: Slot 1 (warmup) !== Slot 2 (primary)
    const zeroSummaries = evaluateSkillTransfer([], ['basics-stance'], '2026-12-16');
    const zeroMission = generateOnSnowMission(zeroSummaries, [], [], '2026-12-16');
    expect(zeroMission.items[0].skillId).not.toBe(zeroMission.items[1].skillId);
    expect(zeroMission.items[1].skillId).toBe('basics-stance');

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
        const highFaults = diagnoseFaults(kf.params, sim).filter(
          (f) => f.severity === 'high',
        );
        expect(highFaults).toHaveLength(0);
      }
    }
  });
});

describe('Onboarding Skill Triage & Archive Onboarding Fields', () => {
  it('maps all 5 ability tiers to valid CASI nodes, detects unmet prerequisites, and never grants mastery', () => {
    const emptyProgress = evaluateSkillTransfer([], ['basics-stance'], '2026-12-16');

    const brandNew = evaluateOnboardingTriage(
      {
        abilityLevel: 'brand-new',
        comfortSlope: 'flat-magic-carpet',
        mainLeak: 'balance-and-stance',
      },
      emptyProgress,
    );
    expect(brandNew.recommendedSkillId).toBe('basics-stance');
    expect(brandNew.unmetPrerequisiteIds).toEqual([]);
    expect(brandNew.rationaleZh.length).toBeGreaterThan(10);

    const oneFoot = evaluateOnboardingTriage(
      {
        abilityLevel: 'one-foot-gliding',
        comfortSlope: 'green-gentle',
        mainLeak: 'edge-control-catch',
      },
      emptyProgress,
    );
    expect(oneFoot.recommendedSkillId).toBe('sliding-j-turn-heel');
    expect(oneFoot.unmetPrerequisiteIds).toContain('basics-straight-glide');

    const sideslip = evaluateOnboardingTriage(
      {
        abilityLevel: 'sideslipping',
        comfortSlope: 'green-gentle',
        mainLeak: 'edge-control-catch',
      },
      emptyProgress,
    );
    expect(sideslip.recommendedSkillId).toBe('control-sideslip-toe');
    expect(sideslip.unmetPrerequisiteIds).toContain('sliding-j-turn-toe');

    const fallingLeaf = evaluateOnboardingTriage(
      {
        abilityLevel: 'falling-leaf',
        comfortSlope: 'green-gentle',
        mainLeak: 'heel-to-toe-transition',
      },
      emptyProgress,
    );
    expect(fallingLeaf.recommendedSkillId).toBe('turning-garland');
    expect(fallingLeaf.unmetPrerequisiteIds).toEqual([
      'control-pendulum-heel',
      'control-pendulum-toe',
    ]);

    const linking = evaluateOnboardingTriage(
      {
        abilityLevel: 'linking-turns',
        comfortSlope: 'blue-intermediate',
        mainLeak: 'speed-and-rhythm',
      },
      emptyProgress,
    );
    expect(linking.recommendedSkillId).toBe('flow-linked-s-turns');
    expect(linking.unmetPrerequisiteIds).toContain('turning-novice-c-turn');

    // Never mutates or grants mastery in progressBySkillId
    expect(emptyProgress['flow-linked-s-turns'].mastery).toBe('locked');
    expect(emptyProgress['turning-garland'].mastery).toBe('locked');
  });

  it('clears unmet prerequisites when prerequisites have real on-snow practice', () => {
    const logs: OnSnowSessionLog[] = [
      {
        id: 'log-prereq-1',
        skillId: 'basics-stance',
        dateIso: '2026-12-12',
        slopeType: 'flat',
        snowCondition: 'groomed',
        successRatePct: 85,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'ok',
      },
      {
        id: 'log-prereq-2',
        skillId: 'basics-skating',
        dateIso: '2026-12-13',
        slopeType: 'flat',
        snowCondition: 'groomed',
        successRatePct: 80,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'ok',
      },
      {
        id: 'log-prereq-3',
        skillId: 'basics-straight-glide',
        dateIso: '2026-12-14',
        slopeType: 'green-gentle',
        snowCondition: 'groomed',
        successRatePct: 80,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'ok',
      },
    ];
    const progress = evaluateSkillTransfer(logs, ['basics-stance'], '2026-12-16');
    const result = evaluateOnboardingTriage(
      {
        abilityLevel: 'one-foot-gliding',
        comfortSlope: 'green-gentle',
        mainLeak: 'edge-control-catch',
      },
      progress,
    );
    expect(result.recommendedSkillId).toBe('sliding-j-turn-heel');
    expect(result.unmetPrerequisiteIds).toEqual([]);
  });

  it('validates onboardingCompleted and onboardingRecommendedSkillId in JSON archives', () => {
    const okWithOnboarding = validateArchivePayload({
      logs: [],
      cognitiveCompletedIds: ['basics-stance'],
      onboardingCompleted: true,
      onboardingRecommendedSkillId: 'turning-garland',
    });
    expect(okWithOnboarding.ok).toBe(true);
    if (okWithOnboarding.ok) {
      expect(okWithOnboarding.data.onboardingCompleted).toBe(true);
      expect(okWithOnboarding.data.onboardingRecommendedSkillId).toBe('turning-garland');
    }

    const okNullSkill = validateArchivePayload({
      logs: [],
      cognitiveCompletedIds: [],
      onboardingCompleted: false,
      onboardingRecommendedSkillId: null,
    });
    expect(okNullSkill.ok).toBe(true);

    expect(
      validateArchivePayload({
        logs: [],
        cognitiveCompletedIds: [],
        onboardingCompleted: 'yes',
      }).ok,
    ).toBe(false);

    expect(
      validateArchivePayload({
        logs: [],
        cognitiveCompletedIds: [],
        onboardingRecommendedSkillId: 'invalid-node-id',
      }).ok,
    ).toBe(false);
  });
});
