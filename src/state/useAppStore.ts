import { create } from 'zustand';
import { interpolateSkillKeyframes } from '@/domain/biomechanicsEngine';
import { CASI_GOOFY_SKILL_TREE, getSkillById } from '@/domain/casiGoofyCurriculum';
import { evaluateOnboardingTriage } from '@/domain/onboardingTriage';
import type {
  AppModuleId,
  ArchivePayload,
  BiomechControlParams,
  CompareMode,
  OnSnowSessionLog,
  OnboardingTriageInput,
  OnboardingTriageResult,
  PlaybackSpeed,
  SkillTransferSummary,
} from '@/domain/types';

export type CameraPreset = 'threeQuarter' | 'frontNose' | 'rearTail' | 'topDown' | 'sideToe';

const STORAGE_KEY = 'ski-tutorial:goofy-v1';
const initialSkill = CASI_GOOFY_SKILL_TREE[0];

interface PersistedState {
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];
  pinnedDrillFaultIds: string[];
  onboardingCompleted: boolean;
  onboardingRecommendedSkillId: string | null;
}

const DEFAULT_PERSISTED: PersistedState = {
  logs: [],
  cognitiveCompletedIds: [initialSkill.id],
  pinnedDrillFaultIds: [],
  onboardingCompleted: false,
  onboardingRecommendedSkillId: null,
};

function loadPersisted(): PersistedState {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PERSISTED };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const logs = Array.isArray(parsed.logs) ? parsed.logs : [];
    const onboardingCompleted =
      typeof parsed.onboardingCompleted === 'boolean'
        ? parsed.onboardingCompleted
        : logs.length > 0;
    const onboardingRecommendedSkillId =
      typeof parsed.onboardingRecommendedSkillId === 'string'
        ? parsed.onboardingRecommendedSkillId
        : null;
    return {
      logs,
      cognitiveCompletedIds: Array.isArray(parsed.cognitiveCompletedIds)
        ? parsed.cognitiveCompletedIds
        : [...DEFAULT_PERSISTED.cognitiveCompletedIds],
      pinnedDrillFaultIds: Array.isArray(parsed.pinnedDrillFaultIds)
        ? parsed.pinnedDrillFaultIds
        : [],
      onboardingCompleted,
      onboardingRecommendedSkillId,
    };
  } catch {
    return { ...DEFAULT_PERSISTED };
  }
}

function savePersisted(state: PersistedState): string | null {
  if (typeof window === 'undefined') return null;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return null;
  } catch {
    return '本地存储空间不足或被浏览器拦截，最新训练记录尚未写入浏览器缓存，请及时导出 JSON 备份。';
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
  cameraResetSeq: number;
  timelineT: number;
  isPlaying: boolean;
  playbackSpeed: PlaybackSpeed;
  loopPlayback: boolean;
  logs: OnSnowSessionLog[];
  cognitiveCompletedIds: string[];
  pinnedDrillFaultIds: string[];
  onboardingCompleted: boolean;
  onboardingRecommendedSkillId: string | null;
  storageError: string | null;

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
  updateOnSnowLog: (logId: string, patch: Partial<Omit<OnSnowSessionLog, 'id'>>) => void;
  deleteOnSnowLog: (logId: string) => void;
  markCognitiveCompleted: (skillId: string) => void;
  togglePinFault: (faultId: string) => void;
  importArchive: (payload: ArchivePayload) => void;
  completeOnboardingTriage: (
    input: OnboardingTriageInput,
    progressBySkillId?: Record<string, SkillTransferSummary>,
  ) => OnboardingTriageResult;
  skipOnboardingTriage: () => void;
  resetOnboardingTriage: () => void;
  dismissStorageError: () => void;
}

const initialPersisted = loadPersisted();

export const useAppStore = create<AppState>((set, get) => ({
  activeModule: 'curriculum',
  selectedSkillId: initialSkill.id,
  params: interpolateSkillKeyframes(initialSkill, 0).params,
  previewErrorParams: null,
  compareMode: 'standard',
  showSkeletonOverlay: false,
  cameraPreset: 'threeQuarter',
  cameraResetSeq: 0,
  timelineT: 0,
  isPlaying: false,
  playbackSpeed: 0.5,
  loopPlayback: true,
  logs: initialPersisted.logs,
  cognitiveCompletedIds: initialPersisted.cognitiveCompletedIds,
  pinnedDrillFaultIds: initialPersisted.pinnedDrillFaultIds,
  onboardingCompleted: initialPersisted.onboardingCompleted,
  onboardingRecommendedSkillId: initialPersisted.onboardingRecommendedSkillId,
  storageError: null,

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
  setCameraPreset: (cameraPreset) =>
    set((s) => ({ cameraPreset, cameraResetSeq: s.cameraResetSeq + 1 })),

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
      successRatePct: Math.round(clamp(entry.successRatePct, 0, 100)),
      caughtEdgeCount: Math.round(clamp(entry.caughtEdgeCount, 0, 30)),
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    const s = get();
    const nextLogs = [...s.logs, nextLog];
    const storageError = savePersisted({
      logs: nextLogs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: s.onboardingCompleted,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ logs: nextLogs, storageError });
  },

  updateOnSnowLog: (logId, patch) => {
    const s = get();
    const index = s.logs.findIndex((l) => l.id === logId);
    if (index === -1) return;
    const prev = s.logs[index];
    const updated: OnSnowSessionLog = {
      ...prev,
      ...patch,
      id: prev.id,
      successRatePct:
        patch.successRatePct !== undefined
          ? Math.round(clamp(patch.successRatePct, 0, 100))
          : prev.successRatePct,
      caughtEdgeCount:
        patch.caughtEdgeCount !== undefined
          ? Math.round(clamp(patch.caughtEdgeCount, 0, 30))
          : prev.caughtEdgeCount,
    };
    const nextLogs = s.logs.map((l, idx) => (idx === index ? updated : l));
    const storageError = savePersisted({
      logs: nextLogs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: s.onboardingCompleted,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ logs: nextLogs, storageError });
  },

  deleteOnSnowLog: (logId) => {
    const s = get();
    if (!s.logs.some((l) => l.id === logId)) return;
    const nextLogs = s.logs.filter((l) => l.id !== logId);
    const storageError = savePersisted({
      logs: nextLogs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: s.onboardingCompleted,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ logs: nextLogs, storageError });
  },

  markCognitiveCompleted: (skillId) => {
    const s = get();
    if (s.cognitiveCompletedIds.includes(skillId)) return;
    const next = [...s.cognitiveCompletedIds, skillId];
    const storageError = savePersisted({
      logs: s.logs,
      cognitiveCompletedIds: next,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: s.onboardingCompleted,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ cognitiveCompletedIds: next, storageError });
  },

  togglePinFault: (faultId) => {
    const s = get();
    const existing = s.pinnedDrillFaultIds;
    const next = existing.includes(faultId)
      ? existing.filter((id) => id !== faultId)
      : [faultId, ...existing];
    const storageError = savePersisted({
      logs: s.logs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: next,
      onboardingCompleted: s.onboardingCompleted,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ pinnedDrillFaultIds: next, storageError });
  },

  importArchive: (payload) => {
    const s = get();
    const onboardingCompleted =
      payload.onboardingCompleted !== undefined
        ? payload.onboardingCompleted
        : payload.logs.length > 0
          ? true
          : s.onboardingCompleted;
    const onboardingRecommendedSkillId =
      payload.onboardingRecommendedSkillId !== undefined
        ? payload.onboardingRecommendedSkillId
        : s.onboardingRecommendedSkillId;
    const storageError = savePersisted({
      logs: payload.logs,
      cognitiveCompletedIds: payload.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted,
      onboardingRecommendedSkillId,
    });
    set({
      logs: payload.logs,
      cognitiveCompletedIds: payload.cognitiveCompletedIds,
      onboardingCompleted,
      onboardingRecommendedSkillId,
      storageError,
    });
  },

  completeOnboardingTriage: (input, progressBySkillId) => {
    const result = evaluateOnboardingTriage(input, progressBySkillId);
    const s = get();
    const skill = getSkillById(result.recommendedSkillId);
    const storageError = savePersisted({
      logs: s.logs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: true,
      onboardingRecommendedSkillId: result.recommendedSkillId,
    });
    set({
      onboardingCompleted: true,
      onboardingRecommendedSkillId: result.recommendedSkillId,
      selectedSkillId: skill.id,
      params: interpolateSkillKeyframes(skill, 0).params,
      previewErrorParams: null,
      compareMode: 'standard',
      timelineT: 0,
      isPlaying: false,
      storageError,
    });
    return result;
  },

  skipOnboardingTriage: () => {
    const s = get();
    const storageError = savePersisted({
      logs: s.logs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: true,
      onboardingRecommendedSkillId: s.onboardingRecommendedSkillId,
    });
    set({ onboardingCompleted: true, storageError });
  },

  resetOnboardingTriage: () => {
    const s = get();
    const storageError = savePersisted({
      logs: s.logs,
      cognitiveCompletedIds: s.cognitiveCompletedIds,
      pinnedDrillFaultIds: s.pinnedDrillFaultIds,
      onboardingCompleted: false,
      onboardingRecommendedSkillId: null,
    });
    set({
      onboardingCompleted: false,
      onboardingRecommendedSkillId: null,
      storageError,
    });
  },

  dismissStorageError: () => set({ storageError: null }),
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
