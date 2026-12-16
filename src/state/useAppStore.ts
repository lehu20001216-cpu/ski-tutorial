import { create } from 'zustand';
import { interpolateSkillKeyframes } from '@/domain/biomechanicsEngine';
import {
  CASI_GOOFY_SKILL_TREE,
  SKILL_BY_ID,
  cycleSkillBookmarkStatus,
  getSkillBookmarkStatus,
  getSkillById,
} from '@/domain/casiGoofyCurriculum';
import type {
  AppModuleId,
  BiomechControlParams,
  CompareMode,
  PlaybackSpeed,
  SkillBookmarkStatus,
} from '@/domain/types';

export type CameraPreset = 'threeQuarter' | 'frontNose' | 'rearTail' | 'topDown' | 'sideToe';

const STORAGE_KEY = 'ski-tutorial:goofy-v2';
const initialSkill = CASI_GOOFY_SKILL_TREE[0];

interface PersistedState {
  skillBookmarks: Record<string, SkillBookmarkStatus>;
  skillNotes: Record<string, string>;
}

const DEFAULT_PERSISTED: PersistedState = {
  skillBookmarks: {},
  skillNotes: {},
};

function sanitizeBookmarks(raw: unknown): Record<string, SkillBookmarkStatus> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, SkillBookmarkStatus> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (SKILL_BY_ID.has(key) && (val === 'studied' || val === 'focus')) {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeNotes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (SKILL_BY_ID.has(key) && typeof val === 'string' && val.length > 0) {
      result[key] = val.slice(0, 1000);
    }
  }
  return result;
}

function loadPersisted(): PersistedState {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PERSISTED };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      skillBookmarks: sanitizeBookmarks(parsed.skillBookmarks),
      skillNotes: sanitizeNotes(parsed.skillNotes),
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
    return '本地存储受限，学习标记与随身备忘仅在本次会话保留。';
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
  scrollToTopSeq: number;
  timelineT: number;
  isPlaying: boolean;
  playbackSpeed: PlaybackSpeed;
  loopPlayback: boolean;
  skillBookmarks: Record<string, SkillBookmarkStatus>;
  skillNotes: Record<string, string>;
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
  requestScrollToTop: () => void;
  setTimelineT: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
  setLoopPlayback: (loop: boolean) => void;
  setSkillBookmark: (skillId: string, status: SkillBookmarkStatus) => void;
  cycleSkillBookmark: (skillId: string) => void;
  setSkillNote: (skillId: string, note: string) => void;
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
  scrollToTopSeq: 0,
  timelineT: 0,
  isPlaying: false,
  playbackSpeed: 0.5,
  loopPlayback: true,
  skillBookmarks: initialPersisted.skillBookmarks,
  skillNotes: initialPersisted.skillNotes,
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
  requestScrollToTop: () => set((s) => ({ scrollToTopSeq: s.scrollToTopSeq + 1 })),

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

  setSkillBookmark: (skillId, status) => {
    if (!SKILL_BY_ID.has(skillId)) return;
    const s = get();
    const nextBookmarks = { ...s.skillBookmarks };
    if (status === 'unseen') {
      delete nextBookmarks[skillId];
    } else {
      nextBookmarks[skillId] = status;
    }
    const storageError = savePersisted({
      skillBookmarks: nextBookmarks,
      skillNotes: s.skillNotes,
    });
    set({ skillBookmarks: nextBookmarks, storageError });
  },

  cycleSkillBookmark: (skillId) => {
    const current = getSkillBookmarkStatus(get().skillBookmarks, skillId);
    get().setSkillBookmark(skillId, cycleSkillBookmarkStatus(current));
  },

  setSkillNote: (skillId, note) => {
    if (!SKILL_BY_ID.has(skillId)) return;
    const s = get();
    const trimmed = note.slice(0, 1000);
    const nextNotes = { ...s.skillNotes };
    if (trimmed.length === 0) {
      delete nextNotes[skillId];
    } else {
      nextNotes[skillId] = trimmed;
    }
    const storageError = savePersisted({
      skillBookmarks: s.skillBookmarks,
      skillNotes: nextNotes,
    });
    set({ skillNotes: nextNotes, storageError });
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
    edgeAngleDeg: clamp(
      currentParams.edgeAngleDeg + (err.edgeAngleDeg - ref.edgeAngleDeg),
      -60,
      60,
    ),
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
