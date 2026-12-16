import { create } from 'zustand';
import {
  DEFAULT_GOOFY_NEUTRAL_PARAMS,
  interpolateSkillKeyframes,
} from '@/domain/biomechanicsEngine';
import { CASI_GOOFY_SKILL_TREE, getSkillById } from '@/domain/casiGoofyCurriculum';
import type {
  AppModuleId,
  ArchivePayload,
  BiomechControlParams,
  CompareMode,
  OnSnowSessionLog,
  PlaybackSpeed,
} from '@/domain/types';

export type CameraPreset = 'threeQuarter' | 'frontNose' | 'rearTail' | 'topDown' | 'sideToe';

const STORAGE_KEY = 'ski-tutorial:goofy-v1';

interface PersistedState {
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];
  pinnedDrillFaultIds: string[];
}

const DEFAULT_PERSISTED: PersistedState = {
  logs: [],
  cognitiveCompletedIds: ['basics-stance'],
  pinnedDrillFaultIds: [],
};

function loadPersisted(): PersistedState {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PERSISTED };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      cognitiveCompletedIds: Array.isArray(parsed.cognitiveCompletedIds)
        ? parsed.cognitiveCompletedIds
        : [...DEFAULT_PERSISTED.cognitiveCompletedIds],
      pinnedDrillFaultIds: Array.isArray(parsed.pinnedDrillFaultIds)
        ? parsed.pinnedDrillFaultIds
        : [],
    };
  } catch {
    return { ...DEFAULT_PERSISTED };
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

export interface AppState {
  activeModule: AppModuleId;
  selectedSkillId: string;
  params: BiomechControlParams;
  previewErrorParams: BiomechControlParams | null;
  compareMode: CompareMode;
  showSkeletonOverlay: boolean;
  cameraPreset: CameraPreset;
  timelineT: number;
  isPlaying: boolean;
  playbackSpeed: PlaybackSpeed;
  loopPlayback: boolean;
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];
  pinnedDrillFaultIds: string[];

  setActiveModule: (mod: AppModuleId) => void;
  selectSkill: (skillId: string) => void;
  updateParam: <K extends keyof BiomechControlParams>(
    key: K,
    value: BiomechControlParams[K],
  ) => void;
  setParams: (next: BiomechControlParams) => void;
  setPreviewErrorParams: (next: BiomechControlParams | null) => void;
  resetParamsToSkill: () => void;
  setCompareMode: (mode: CompareMode) => void;
  setShowSkeletonOverlay: (v: boolean) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setTimelineT: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
  setLoopPlayback: (loop: boolean) => void;
  addOnSnowLog: (log: Omit<OnSnowSessionLog, 'id'>) => void;
  markCognitiveCompleted: (skillId: string) => void;
  togglePinFault: (faultId: string) => void;
  importArchive: (payload: ArchivePayload) => void;
}

const initialPersisted = loadPersisted();
const initialSkill = CASI_GOOFY_SKILL_TREE[0];

export const useAppStore = create<AppState>((set, get) => ({
  activeModule: 'curriculum',
  selectedSkillId: initialSkill.id,
  params: { ...DEFAULT_GOOFY_NEUTRAL_PARAMS, ...interpolateSkillKeyframes(initialSkill, 0).params },
  previewErrorParams: null,
  compareMode: 'standard',
  showSkeletonOverlay: false,
  cameraPreset: 'threeQuarter',
  timelineT: 0,
  isPlaying: false,
  playbackSpeed: 0.5,
  loopPlayback: true,
  logs: initialPersisted.logs,
  cognitiveCompletedIds: initialPersisted.cognitiveCompletedIds,
  pinnedDrillFaultIds: initialPersisted.pinnedDrillFaultIds,

  setActiveModule: (activeModule) =>
    set((s) => ({
      activeModule,
      isPlaying: activeModule === 'lesson3d' ? s.isPlaying : false,
    })),

  selectSkill: (skillId) => {
    const skill = getSkillById(skillId);
    set({
      selectedSkillId: skill.id,
      params: interpolateSkillKeyframes(skill, 0).params,
      previewErrorParams: null,
      compareMode: 'standard',
      timelineT: 0,
      isPlaying: false,
    });
  },

  updateParam: (key, value) =>
    set((s) => {
      const baseParams =
        s.compareMode === 'error'
          ? (s.previewErrorParams ?? computeSynchronizedErrorParams(s.selectedSkillId, s.params))
          : s.params;
      return {
        params: { ...baseParams, [key]: value },
        previewErrorParams: s.compareMode === 'error' ? null : s.previewErrorParams,
        isPlaying: false,
        compareMode: s.compareMode === 'error' ? 'standard' : s.compareMode,
      };
    }),

  setParams: (next) =>
    set((s) => ({
      params: { ...next },
      previewErrorParams: null,
      isPlaying: false,
      compareMode: s.compareMode === 'error' ? 'standard' : s.compareMode,
    })),

  setPreviewErrorParams: (previewErrorParams) => set({ previewErrorParams }),

  resetParamsToSkill: () => {
    const skill = getSkillById(get().selectedSkillId);
    set({
      params: { ...skill.referenceParams },
      previewErrorParams: null,
      compareMode: 'standard',
      timelineT: 0,
      isPlaying: false,
    });
  },

  setCompareMode: (compareMode) =>
    set((s) => ({
      compareMode,
      previewErrorParams: compareMode === 'standard' ? null : s.previewErrorParams,
    })),
  setShowSkeletonOverlay: (showSkeletonOverlay) => set({ showSkeletonOverlay }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),

  setTimelineT: (t) => {
    const clamped = Math.max(0, Math.min(1, t));
    const skill = getSkillById(get().selectedSkillId);
    const interpolated = interpolateSkillKeyframes(skill, clamped);
    set({
      timelineT: clamped,
      params: interpolated.params,
    });
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
  setLoopPlayback: (loopPlayback) => set({ loopPlayback }),

  addOnSnowLog: (entry) => {
    const nextLog: OnSnowSessionLog = {
      ...entry,
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    const nextLogs = [...get().logs, nextLog];
    savePersisted({
      logs: nextLogs,
      cognitiveCompletedIds: get().cognitiveCompletedIds,
      pinnedDrillFaultIds: get().pinnedDrillFaultIds,
    });
    set({ logs: nextLogs });
  },

  markCognitiveCompleted: (skillId) => {
    const existing = get().cognitiveCompletedIds;
    if (existing.includes(skillId)) return;
    const next = [...existing, skillId];
    savePersisted({
      logs: get().logs,
      cognitiveCompletedIds: next,
      pinnedDrillFaultIds: get().pinnedDrillFaultIds,
    });
    set({ cognitiveCompletedIds: next });
  },

  togglePinFault: (faultId) => {
    const existing = get().pinnedDrillFaultIds;
    const next = existing.includes(faultId)
      ? existing.filter((id) => id !== faultId)
      : [faultId, ...existing];
    savePersisted({
      logs: get().logs,
      cognitiveCompletedIds: get().cognitiveCompletedIds,
      pinnedDrillFaultIds: next,
    });
    set({ pinnedDrillFaultIds: next });
  },

  importArchive: (payload) => {
    savePersisted({
      logs: payload.logs,
      cognitiveCompletedIds: payload.cognitiveCompletedIds,
      pinnedDrillFaultIds: get().pinnedDrillFaultIds,
    });
    set({
      logs: payload.logs,
      cognitiveCompletedIds: payload.cognitiveCompletedIds,
    });
  },
}));

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes synchronized error parameters for side-by-side comparison during timeline playback,
 * applying the skill's commonErrorParams delta relative to referenceParams onto the current frame.
 */
export function computeSynchronizedErrorParams(
  skillId: string,
  currentParams: BiomechControlParams,
): BiomechControlParams {
  const skill = getSkillById(skillId);
  const ref = skill.referenceParams;
  const err = skill.commonErrorParams;
  return {
    slopeAngleDeg: currentParams.slopeAngleDeg,
    comForeAft: clamp(currentParams.comForeAft + (err.comForeAft - ref.comForeAft), -1, 1),
    comLateral: clamp(currentParams.comLateral + (err.comLateral - ref.comLateral), -1, 1),
    kneeFlexion: clamp(currentParams.kneeFlexion + (err.kneeFlexion - ref.kneeFlexion), 0, 1),
    hipHinge: clamp(currentParams.hipHinge + (err.hipHinge - ref.hipHinge), 0, 1),
    edgeAngleDeg: clamp(currentParams.edgeAngleDeg + (err.edgeAngleDeg - ref.edgeAngleDeg), -60, 60),
    torsionalTwistDeg: clamp(
      currentParams.torsionalTwistDeg + (err.torsionalTwistDeg - ref.torsionalTwistDeg),
      -15,
      15,
    ),
    upperBodyCounterRotationDeg: clamp(
      currentParams.upperBodyCounterRotationDeg +
        (err.upperBodyCounterRotationDeg - ref.upperBodyCounterRotationDeg),
      -45,
      45,
    ),
    boardHeadingDeg: currentParams.boardHeadingDeg,
    speedMps: currentParams.speedMps,
  };
}
