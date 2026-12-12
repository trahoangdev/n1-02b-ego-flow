import { create } from 'zustand';
import type { ColorByMode, TracksOrdering } from '../features/cuboid/cuboid.utils';
import type { PointColorMode } from '../shared/geometry/pointcloud';
import type {
  AnnotationSource,
  Cuboid,
  NuScenesClass,
  WorkspaceDraft,
} from '../shared/types/annotation';

export type EditorTool = 'select' | 'draw' | 'translate' | 'rotate' | 'scale' | 'recenter';
export type CameraPreset3D = 'iso' | 'chase' | 'top' | 'side';

export type OrientationVisibility = {
  x: boolean;
  y: boolean;
  z: boolean;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_DRAFT_HISTORY = 40;
const COALESCING_WINDOW_MS = 180;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Generates a deterministic RFC-4122 v4-shaped UUID per sceneId so FastAPI UUID path
 * parameters always validate cleanly until the user pastes a specific Supabase workspace UUID.
 */
export function defaultWorkspaceIdForScene(sceneId: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;
  for (let i = 0; i < sceneId.length; i++) {
    const code = sceneId.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (code * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (code * 131), 0x27d4eb2f) >>> 0;
  }
  const hex = (n: number, len: number) => (n >>> 0).toString(16).padStart(len, '0').slice(0, len);
  const p1 = hex(h1, 8);
  const p2 = hex(h2, 4);
  const p3 = `4${hex(h2 >>> 4, 3)}`;
  const p4 = `${((8 + (h3 & 0x3)) & 0xf).toString(16)}${hex(h3 >>> 4, 3)}`;
  const p5 = `${hex(h4, 8)}${hex((h1 ^ h3) >>> 0, 4)}`;
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function cloneDraft(draft: WorkspaceDraft): WorkspaceDraft {
  return {
    ...draft,
    cuboid: {
      coordinate_system: 'global',
      center: [...draft.cuboid.center],
      size_lwh: [...draft.cuboid.size_lwh],
      orientation_wxyz: [...draft.cuboid.orientation_wxyz],
    },
  };
}

export type WorkspaceState = {
  sceneId: string | null;
  workspaceId: string;
  frameIndex: number;
  selectedTrackId: string | null;
  activeTool: EditorTool;
  defaultClassId: NuScenesClass;

  // CVAT Appearance & 3D Configuration (from cvat-canvas3d Configuration + appearance-block)
  pointSize: number;
  pointColorMode: PointColorMode;
  colorBy: ColorByMode;
  shapeOpacity: number;
  selectedShapeOpacity: number;
  outlinedBorders: boolean;
  orientationAxes: OrientationVisibility;
  focusedObjectPadding: number;
  showCameraFrustums: boolean;
  showLabels: boolean;
  wireframeOnly: boolean;

  // CVAT Objects Sidebar state (bulk hide/lock, pin, ordering)
  hiddenTrackIds: Record<string, boolean>;
  lockedTrackIds: Record<string, boolean>;
  pinnedTrackIds: Record<string, boolean>;
  tracksOrdering: TracksOrdering;

  // CVAT Player settings
  frameStep: number;
  playbackFps: number;
  isPlaying: boolean;

  // Shared global draft + CVAT Undo/Redo draft history stack
  draft: WorkspaceDraft | null;
  draftUndoStack: WorkspaceDraft[];
  draftRedoStack: WorkspaceDraft[];
  lastDraftPushMs: number;
  pendingNavigationFrame: number | null;
  pendingQc: { warningId: string; trackId: string } | null;

  // 3D Camera requests
  focusNonce: number;
  resetCameraNonce: number;
  cameraPresetRequest: { preset: CameraPreset3D; nonce: number };

  selectScene: (id: string) => void;
  setWorkspaceId: (workspaceId: string) => void;
  goToFrame: (index: number) => void;
  requestFrameChange: (index: number, maxCount?: number) => void;
  requestQcJump: (index: number, trackId: string, warningId: string) => void;
  confirmDiscardAndNavigate: () => void;
  cancelPendingNavigation: () => void;
  selectTrack: (id: string | null) => void;
  setActiveTool: (tool: EditorTool) => void;
  setDefaultClassId: (classId: NuScenesClass) => void;

  // Appearance actions
  setPointSize: (size: number) => void;
  setPointColorMode: (mode: PointColorMode) => void;
  setColorBy: (mode: ColorByMode) => void;
  setShapeOpacity: (opacity: number) => void;
  setSelectedShapeOpacity: (opacity: number) => void;
  toggleOutlinedBorders: () => void;
  setOrientationAxisVisible: (axis: keyof OrientationVisibility, visible: boolean) => void;
  setFocusedObjectPadding: (padding: number) => void;
  toggleShowCameraFrustums: () => void;
  toggleShowLabels: () => void;
  toggleWireframeOnly: () => void;

  // Object state actions
  toggleTrackHidden: (trackId: string) => void;
  toggleTrackLocked: (trackId: string) => void;
  toggleTrackPinned: (trackId: string) => void;
  setAllTracksHidden: (trackIds: readonly string[], hidden: boolean) => void;
  setAllTracksLocked: (trackIds: readonly string[], locked: boolean) => void;
  setTracksOrdering: (ordering: TracksOrdering) => void;

  // Player & 3D Camera actions
  setFrameStep: (step: number) => void;
  setPlaybackFps: (fps: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  requestFocusSelected: () => void;
  requestResetCamera: () => void;
  requestCameraPreset: (preset: CameraPreset3D) => void;

  // Draft & Undo/Redo actions
  startNewTrackDraft: (params: {
    frameId: string;
    cuboid: Cuboid;
    classId?: string;
    draftTrackId?: string;
  }) => string;
  startEditDraft: (params: {
    frameId: string;
    trackId: string;
    classId: string;
    cuboid: Cuboid;
    baseSource: AnnotationSource | 'preview';
    dirty?: boolean;
  }) => void;
  updateDraftCuboid: (cuboid: Cuboid, classId?: string) => void;
  undoDraft: () => void;
  redoDraft: () => void;
  discardDraft: () => void;
};

function navigationState(
  frameIndex: number,
  hiddenTrackIds: Record<string, boolean>,
  trackId?: string,
): Partial<WorkspaceState> {
  return {
    frameIndex,
    ...(trackId && {
      selectedTrackId: trackId,
      hiddenTrackIds: { ...hiddenTrackIds, [trackId]: false },
      activeTool: 'select' as const,
    }),
    isPlaying: false,
    draft: null,
    draftUndoStack: [],
    draftRedoStack: [],
    lastDraftPushMs: 0,
    pendingNavigationFrame: null,
    pendingQc: null,
  };
}

let draftSeq = 1;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  sceneId: null,
  workspaceId: defaultWorkspaceIdForScene('demo-scene'),
  frameIndex: 0,
  selectedTrackId: null,
  activeTool: 'select',
  defaultClassId: 'car',

  pointSize: 0.085,
  pointColorMode: 'height',
  colorBy: 'source',
  shapeOpacity: 0.14,
  selectedShapeOpacity: 0.26,
  outlinedBorders: true,
  orientationAxes: { x: true, y: false, z: false },
  focusedObjectPadding: 2.1,
  showCameraFrustums: false,
  showLabels: true,
  wireframeOnly: false,

  hiddenTrackIds: {},
  lockedTrackIds: {},
  pinnedTrackIds: {},
  tracksOrdering: 'default',

  frameStep: 4,
  playbackFps: 2,
  isPlaying: false,

  draft: null,
  draftUndoStack: [],
  draftRedoStack: [],
  lastDraftPushMs: 0,
  pendingNavigationFrame: null,
  pendingQc: null,

  focusNonce: 0,
  resetCameraNonce: 0,
  cameraPresetRequest: { preset: 'iso', nonce: 0 },

  selectScene: (id) =>
    set((state) =>
      state.sceneId === id
        ? state
        : {
            sceneId: id,
            workspaceId: defaultWorkspaceIdForScene(id),
            frameIndex: 0,
            selectedTrackId: null,
            isPlaying: false,
            draft: null,
            draftUndoStack: [],
            draftRedoStack: [],
            lastDraftPushMs: 0,
            pendingNavigationFrame: null,
            pendingQc: null,
            hiddenTrackIds: {},
            lockedTrackIds: {},
            pinnedTrackIds: {},
          },
    ),

  setWorkspaceId: (workspaceId) =>
    set((state) =>
      state.workspaceId === workspaceId
        ? state
        : {
            workspaceId,
            selectedTrackId: null,
            isPlaying: false,
            draft: null,
            draftUndoStack: [],
            draftRedoStack: [],
            lastDraftPushMs: 0,
            pendingNavigationFrame: null,
            pendingQc: null,
          },
    ),

  goToFrame: (index) =>
    set((state) => {
      const nextIndex = Math.max(0, Math.trunc(index));
      if (nextIndex === state.frameIndex) return { pendingNavigationFrame: null, pendingQc: null };
      // Navigating frames preserves selectedTrackId within the same scene (Invariant #1)
      // and NEVER auto-saves a draft (Invariant #2).
      return {
        frameIndex: nextIndex,
        draft: null,
        draftUndoStack: [],
        draftRedoStack: [],
        lastDraftPushMs: 0,
        pendingNavigationFrame: null,
        pendingQc: null,
      };
    }),

  requestFrameChange: (index, maxCount) => {
    const state = get();
    const upper = maxCount !== undefined && maxCount > 0 ? maxCount - 1 : Number.MAX_SAFE_INTEGER;
    const clamped = Math.min(upper, Math.max(0, Math.trunc(index)));
    if (clamped === state.frameIndex) return;
    if (state.draft?.dirty) {
      set({ isPlaying: false, pendingNavigationFrame: clamped, pendingQc: null });
      return;
    }
    state.goToFrame(clamped);
  },

  requestQcJump: (index, trackId, warningId) => {
    const state = get();
    if (!Number.isInteger(index) || index < 0 || !trackId) return;
    // Stage both coordinates together. Cancel must leave the current selection intact.
    if (state.draft?.dirty) {
      set({ isPlaying: false, pendingNavigationFrame: index, pendingQc: { trackId, warningId } });
      return;
    }
    set(navigationState(index, state.hiddenTrackIds, trackId));
  },

  confirmDiscardAndNavigate: () => {
    const { pendingNavigationFrame: target, pendingQc, hiddenTrackIds } = get();
    if (target === null) return;
    set(navigationState(target, hiddenTrackIds, pendingQc?.trackId));
  },

  cancelPendingNavigation: () => set({ pendingNavigationFrame: null, pendingQc: null }),

  selectTrack: (id) =>
    set((state) => ({
      selectedTrackId: id,
      draft: state.draft && (state.draft.track_id === id || state.draft.dirty) ? state.draft : null,
    })),

  setActiveTool: (activeTool) => set({ activeTool }),
  setDefaultClassId: (defaultClassId) => set({ defaultClassId }),

  setPointSize: (size) => set({ pointSize: Math.min(0.4, Math.max(0.02, size)) }),
  setPointColorMode: (pointColorMode) => set({ pointColorMode }),
  setColorBy: (colorBy) => set({ colorBy }),
  setShapeOpacity: (opacity) => set({ shapeOpacity: Math.min(0.8, Math.max(0, opacity)) }),
  setSelectedShapeOpacity: (opacity) =>
    set({ selectedShapeOpacity: Math.min(0.9, Math.max(0.05, opacity)) }),
  toggleOutlinedBorders: () => set((state) => ({ outlinedBorders: !state.outlinedBorders })),
  setOrientationAxisVisible: (axis, visible) =>
    set((state) => ({
      orientationAxes: { ...state.orientationAxes, [axis]: visible },
    })),
  setFocusedObjectPadding: (padding) =>
    set({ focusedObjectPadding: Math.min(4.5, Math.max(1.2, padding)) }),
  toggleShowCameraFrustums: () =>
    set((state) => ({ showCameraFrustums: !state.showCameraFrustums })),
  toggleShowLabels: () => set((state) => ({ showLabels: !state.showLabels })),
  toggleWireframeOnly: () => set((state) => ({ wireframeOnly: !state.wireframeOnly })),

  toggleTrackHidden: (trackId) =>
    set((state) => ({
      hiddenTrackIds: { ...state.hiddenTrackIds, [trackId]: !state.hiddenTrackIds[trackId] },
    })),
  toggleTrackLocked: (trackId) =>
    set((state) => ({
      lockedTrackIds: { ...state.lockedTrackIds, [trackId]: !state.lockedTrackIds[trackId] },
    })),
  toggleTrackPinned: (trackId) =>
    set((state) => ({
      pinnedTrackIds: { ...state.pinnedTrackIds, [trackId]: !state.pinnedTrackIds[trackId] },
    })),
  setAllTracksHidden: (trackIds, hidden) =>
    set((state) => {
      const next = { ...state.hiddenTrackIds };
      for (const id of trackIds) next[id] = hidden;
      return { hiddenTrackIds: next };
    }),
  setAllTracksLocked: (trackIds, locked) =>
    set((state) => {
      const next = { ...state.lockedTrackIds };
      for (const id of trackIds) next[id] = locked;
      return { lockedTrackIds: next };
    }),
  setTracksOrdering: (tracksOrdering) => set({ tracksOrdering }),

  setFrameStep: (step) => set({ frameStep: Math.min(50, Math.max(1, Math.trunc(step))) }),
  setPlaybackFps: (fps) => set({ playbackFps: Math.min(30, Math.max(1, fps)) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  togglePlaying: () =>
    set((state) => {
      if (!state.isPlaying && state.draft?.dirty) return state;
      return { isPlaying: !state.isPlaying };
    }),
  requestFocusSelected: () => set((state) => ({ focusNonce: state.focusNonce + 1 })),
  requestResetCamera: () => set((state) => ({ resetCameraNonce: state.resetCameraNonce + 1 })),
  requestCameraPreset: (preset) =>
    set((state) => ({
      cameraPresetRequest: { preset, nonce: state.cameraPresetRequest.nonce + 1 },
    })),

  startNewTrackDraft: ({ frameId, cuboid, classId, draftTrackId }) => {
    const id = draftTrackId ?? `draft-new-${draftSeq++}`;
    const cls = classId ?? get().defaultClassId;
    set({
      selectedTrackId: id,
      activeTool: 'translate',
      isPlaying: false,
      pendingNavigationFrame: null,
      pendingQc: null,
      draftUndoStack: [],
      draftRedoStack: [],
      lastDraftPushMs: 0,
      draft: {
        frame_id: frameId,
        track_id: id,
        class_id: cls,
        cuboid,
        is_new_track: true,
        dirty: true,
        base_source: 'new',
      },
    });
    return id;
  },

  startEditDraft: ({ frameId, trackId, classId, cuboid, baseSource, dirty = false }) => {
    if (get().lockedTrackIds[trackId]) return;
    set({
      selectedTrackId: trackId,
      isPlaying: false,
      pendingNavigationFrame: null,
      pendingQc: null,
      draftUndoStack: [],
      draftRedoStack: [],
      lastDraftPushMs: 0,
      draft: {
        frame_id: frameId,
        track_id: trackId,
        class_id: classId,
        cuboid,
        is_new_track: false,
        dirty,
        base_source: baseSource,
      },
    });
  },

  updateDraftCuboid: (cuboid, classId) =>
    set((state) => {
      if (!state.draft) return state;
      if (state.lockedTrackIds[state.draft.track_id]) return state;
      const now = Date.now();
      const shouldPushCheckpoint = now - state.lastDraftPushMs >= COALESCING_WINDOW_MS;
      const nextUndo = shouldPushCheckpoint
        ? [...state.draftUndoStack.slice(-(MAX_DRAFT_HISTORY - 1)), cloneDraft(state.draft)]
        : state.draftUndoStack;
      return {
        draftUndoStack: nextUndo,
        draftRedoStack: [],
        lastDraftPushMs: now,
        draft: {
          ...state.draft,
          cuboid,
          class_id: classId ?? state.draft.class_id,
          dirty: true,
        },
      };
    }),

  undoDraft: () =>
    set((state) => {
      if (!state.draft || state.draftUndoStack.length === 0) return state;
      const prev = state.draftUndoStack[state.draftUndoStack.length - 1];
      return {
        draft: cloneDraft(prev),
        draftUndoStack: state.draftUndoStack.slice(0, -1),
        draftRedoStack: [
          ...state.draftRedoStack.slice(-(MAX_DRAFT_HISTORY - 1)),
          cloneDraft(state.draft),
        ],
        lastDraftPushMs: 0,
      };
    }),

  redoDraft: () =>
    set((state) => {
      if (!state.draft || state.draftRedoStack.length === 0) return state;
      const next = state.draftRedoStack[state.draftRedoStack.length - 1];
      return {
        draft: cloneDraft(next),
        draftUndoStack: [
          ...state.draftUndoStack.slice(-(MAX_DRAFT_HISTORY - 1)),
          cloneDraft(state.draft),
        ],
        draftRedoStack: state.draftRedoStack.slice(0, -1),
        lastDraftPushMs: 0,
      };
    }),

  discardDraft: () =>
    set((state) => ({
      draft: null,
      draftUndoStack: [],
      draftRedoStack: [],
      lastDraftPushMs: 0,
      pendingNavigationFrame: null,
      pendingQc: null,
      selectedTrackId:
        state.draft?.is_new_track && state.selectedTrackId === state.draft.track_id
          ? null
          : state.selectedTrackId,
    })),
}));
