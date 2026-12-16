import { create } from 'zustand';
import {
  DEFAULT_GOOFY_NEUTRAL_PARAMS,
  evaluateBiomechanics,
} from '@/domain/biomechanicsEngine';
import { CASI_GOOFY_SKILL_TREE, getSkillById } from '@/domain/casiGoofyCurriculum';
import type {
  AppModuleId,
  BiomechControlParams,
  OnSnowSessionLog,
} from '@/domain/types';

export type CameraPreset = 'threeQuarter' | 'frontNose' | 'rearTail' | 'topDown' | 'sideToe';

const STORAGE_KEY = 'ski-tutorial:goofy-v1';

interface PersistedState {
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];
}

function loadPersisted(): PersistedState {
  if (typeof window === 'undefined') {
    return { logs: [], cognitiveCompletedIds: ['basics-stance'] };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { logs: [], cognitiveCompletedIds: ['basics-stance'] };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      cognitiveCompletedIds: Array.isArray(parsed.cognitiveCompletedIds)
        ? parsed.cognitiveCompletedIds
        : ['basics-stance'],
    };
  } catch {
    return { logs: [], cognitiveCompletedIds: ['basics-stance'] };
  }
}

function savePersisted(state: PersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

interface AppState {
  activeModule: AppModuleId;
  selectedSkillId: string;
  params: BiomechControlParams;
  compareErrorMode: boolean;
  showSkeletonOverlay: boolean;
  cameraPreset: CameraPreset;
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];

  setActiveModule: (mod: AppModuleId) => void;
  selectSkill: (skillId: string) => void;
  updateParam: <K extends keyof BiomechControlParams>(
    key: K,
    value: BiomechControlParams[K],
  ) => void;
  setParams: (next: BiomechControlParams) => void;
  resetParamsToSkill: () => void;
  setCompareErrorMode: (v: boolean) => void;
  setShowSkeletonOverlay: (v: boolean) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  addOnSnowLog: (log: Omit<OnSnowSessionLog, 'id'>) => void;
  markCognitiveCompleted: (skillId: string) => void;
}

const initialPersisted = loadPersisted();
const initialSkill = CASI_GOOFY_SKILL_TREE[0];

export const useAppStore = create<AppState>((set, get) => ({
  activeModule: 'curriculum',
  selectedSkillId: initialSkill.id,
  params: { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, ...initialSkill.referenceParams },
  compareErrorMode: false,
  showSkeletonOverlay: true,
  cameraPreset: 'threeQuarter',
  logs: initialPersisted.logs,
  cognitiveCompletedIds: initialPersisted.cognitiveCompletedIds,

  setActiveModule: (activeModule) => set({ activeModule }),

  selectSkill: (skillId) => {
    const skill = getSkillById(skillId);
    set({
      selectedSkillId: skill.id,
      params: { ...skill.referenceParams },
      compareErrorMode: false,
    });
  },

  updateParam: (key, value) =>
    set((s) => ({
      params: { ...s.params, [key]: value },
    })),

  setParams: (next) => set({ params: { ...next } }),

  resetParamsToSkill: () => {
    const skill = getSkillById(get().selectedSkillId);
    set({ params: { ...skill.referenceParams }, compareErrorMode: false });
  },

  setCompareErrorMode: (compareErrorMode) => set({ compareErrorMode }),
  setShowSkeletonOverlay: (showSkeletonOverlay) => set({ showSkeletonOverlay }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),

  addOnSnowLog: (entry) => {
    const nextLog: OnSnowSessionLog = {
      ...entry,
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    const nextLogs = [...get().logs, nextLog];
    savePersisted({
      logs: nextLogs,
      cognitiveCompletedIds: get().cognitiveCompletedIds,
    });
    set({ logs: nextLogs });
  },

  markCognitiveCompleted: (skillId) => {
    const existing = get().cognitiveCompletedIds;
    if (existing.includes(skillId)) return;
    const next = [...existing, skillId];
    savePersisted({ logs: get().logs, cognitiveCompletedIds: next });
    set({ cognitiveCompletedIds: next });
  },
}));

export function selectActiveSimulation(state: AppState) {
  const skill = getSkillById(state.selectedSkillId);
  const activeParams = state.compareErrorMode
    ? skill.commonErrorParams
    : state.params;
  return {
    skill,
    activeParams,
    simulation: evaluateBiomechanics(activeParams),
  };
}
