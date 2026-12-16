import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOFY_NEUTRAL_PARAMS,
  evaluateBiomechanics,
} from './biomechanicsEngine';
import { CASI_GOOFY_SKILL_TREE, isSkillUnlocked } from './casiGoofyCurriculum';
import { diagnoseFaults } from './faultCatalog';
import { evaluateSkillTransfer } from './transferEvaluation';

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
});

describe('On-Snow Motor Skill Transfer Evaluation', () => {
  it('requires retention (>=24h) and transfer (>=2 contexts) to reach mastered', () => {
    const logs = [
      {
        id: '1',
        skillId: 'basics-stance',
        dateIso: '2026-12-10',
        slopeType: 'flat' as const,
        snowCondition: 'groomed' as const,
        successRatePct: 80,
        caughtEdgeCount: 0,
        observedFaultIds: [],
        notes: 'Day 1 flat practice',
      },
      {
        id: '2',
        skillId: 'basics-stance',
        dateIso: '2026-12-12',
        slopeType: 'green-gentle' as const,
        snowCondition: 'groomed' as const,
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
  });
});
