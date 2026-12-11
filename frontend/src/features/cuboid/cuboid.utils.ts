import type {
  Annotation,
  AnnotationSource,
  Cuboid,
  FrameCuboidItem,
  KeyframeRecord,
  NuScenesClass,
  Preview,
  TrackSummary,
  WorkspaceDraft,
} from '../../shared/types/annotation';
import type { FrameDetail, Vec3 } from '../../shared/types/dataset';
import {
  globalCuboidToLidar,
  lidarCuboidToGlobal,
  lidarFromGlobalMatrix,
  yawToQuatWxyz,
  type LocalCuboid,
} from '../../shared/geometry/transforms';

export type CuboidVisualSource = AnnotationSource | 'preview' | 'draft';
export type ColorByMode = 'source' | 'class' | 'instance';
export type TracksOrdering = 'default' | 'id' | 'class' | 'source';

export const CLASS_COLORS: Record<NuScenesClass, string> = {
  car: '#38bdf8',
  truck: '#fb923c',
  bus: '#f472b6',
  trailer: '#c084fc',
  construction_vehicle: '#facc15',
  pedestrian: '#4ade80',
  motorcycle: '#f87171',
  bicycle: '#2dd4bf',
  traffic_cone: '#fb7185',
  barrier: '#94a3b8',
};

const INSTANCE_PALETTE = [
  '#38bdf8',
  '#34d399',
  '#f472b6',
  '#fb923c',
  '#a78bfa',
  '#facc15',
  '#2dd4bf',
  '#fb7185',
  '#60a5fa',
  '#a3e635',
  '#e879f9',
  '#f87171',
] as const;

export function instanceColorForTrackId(trackId: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < trackId.length; i++) {
    hash = Math.imul(hash ^ trackId.charCodeAt(i), 0x01000193) >>> 0;
  }
  return INSTANCE_PALETTE[hash % INSTANCE_PALETTE.length];
}

export function resolveCuboidDisplayColor(
  item: Pick<ResolvedFrameCuboid, 'trackId' | 'classId' | 'source'>,
  colorBy: ColorByMode,
  selected: boolean,
): string {
  if (selected) return '#fde047';
  if (item.source === 'draft') return SOURCE_COLORS.draft;
  if (colorBy === 'class') {
    return CLASS_COLORS[item.classId as NuScenesClass] ?? SOURCE_COLORS[item.source];
  }
  if (colorBy === 'instance') {
    return instanceColorForTrackId(item.trackId);
  }
  return SOURCE_COLORS[item.source];
}

export type ResolvedFrameCuboid = {
  trackId: string;
  classId: string;
  source: CuboidVisualSource;
  baseSource: AnnotationSource | 'preview' | 'new';
  globalCuboid: Cuboid;
  localCuboid: LocalCuboid;
  isDraft: boolean;
  isDirtyDraft: boolean;
  isNewTrackDraft: boolean;
  revision?: number;
  reviewStatus?: Annotation['review_status'];
  sourceFrameId?: string | null;
};

export const CLASS_PRESET_LWH: Record<NuScenesClass, Vec3> = {
  car: [4.5, 1.85, 1.6],
  truck: [6.9, 2.5, 2.8],
  bus: [10.5, 2.9, 3.4],
  trailer: [12.0, 2.9, 3.7],
  construction_vehicle: [6.4, 2.7, 3.1],
  pedestrian: [0.75, 0.7, 1.75],
  motorcycle: [2.1, 0.8, 1.45],
  bicycle: [1.75, 0.65, 1.35],
  traffic_cone: [0.45, 0.45, 0.85],
  barrier: [0.55, 2.5, 1.0],
};

export const SOURCE_COLORS: Record<CuboidVisualSource, string> = {
  keyframe: '#5eead4',
  interpolated: '#a5b4fc',
  extrapolated: '#fdba74',
  preview: '#e2e8f0',
  draft: '#fde047',
};

export const SOURCE_BADGE_LABELS: Record<CuboidVisualSource, string> = {
  keyframe: 'KEYFRAME',
  interpolated: 'INTERP',
  extrapolated: 'EXTRAP',
  preview: 'PREVIEW',
  draft: 'DRAFT*',
};

export function presetSizeForClass(classId: string): Vec3 {
  const preset = CLASS_PRESET_LWH[classId as NuScenesClass];
  return preset ? [preset[0], preset[1], preset[2]] : [4.5, 1.85, 1.6];
}

export function formatShortTrackId(trackId: string, classId?: string): string {
  if (trackId.startsWith('draft-')) {
    return `${classId ?? 'new'}#draft`;
  }
  const compact = trackId.includes('-') ? trackId.slice(0, 8) : trackId;
  return classId ? `${classId}#${compact}` : compact;
}

export function clampPositiveSize(value: number, minMeters = 0.1, maxMeters = 40): number {
  if (!Number.isFinite(value)) return minMeters;
  return Math.min(maxMeters, Math.max(minMeters, value));
}

export function createDefaultGlobalCuboidAtLidar(
  frame: Pick<FrameDetail, 'global_from_ego' | 'ego_from_lidar'>,
  classId: string,
  lidarCenter?: Vec3,
  lidarYawRad = 0,
): Cuboid {
  const sizeLwh = presetSizeForClass(classId);
  // Default ground level in LiDAR frame: road is roughly -ego_from_lidar.translation[2]
  const groundZ = -frame.ego_from_lidar.translation[2];
  const center: Vec3 = lidarCenter ?? [10, 0, groundZ + sizeLwh[2] / 2];
  return lidarCuboidToGlobal(
    {
      center,
      size_lwh: sizeLwh,
      orientation_wxyz: yawToQuatWxyz(lidarYawRad),
    },
    frame,
  );
}

/**
 * Safely merges server frame annotations + previews with the active client draft for the current frame.
 * If frame ego/LiDAR pose or cuboid geometry metadata is missing or invalid, captures a structured
 * metadataError instead of crashing React or copying stale LiDAR coordinates (business-rules.md §Preview).
 */
export function resolveFrameCuboidsSafe(
  frame: FrameDetail | undefined,
  serverItems: readonly FrameCuboidItem[],
  tracks: readonly TrackSummary[],
  draft: WorkspaceDraft | null,
): { cuboids: ResolvedFrameCuboid[]; metadataError: string | null } {
  if (!frame) return { cuboids: [], metadataError: null };
  try {
    lidarFromGlobalMatrix(frame);
  } catch (err) {
    return {
      cuboids: [],
      metadataError:
        err instanceof Error
          ? `Invalid or missing frame ego/LiDAR pose metadata: ${err.message}`
          : 'Invalid or missing frame ego/LiDAR pose metadata',
    };
  }

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const merged = new Map<string, FrameCuboidItem>();

  for (const item of serverItems) {
    if (item.source === 'preview') {
      if (item.target_frame_id === frame.id && !merged.has(item.track_id)) {
        merged.set(item.track_id, item);
      }
    } else if (item.frame_id === frame.id) {
      merged.set(item.track_id, item);
    }
  }

  const resolved: ResolvedFrameCuboid[] = [];
  const geometryErrors: string[] = [];

  for (const [trackId, item] of merged) {
    const track = trackById.get(trackId);
    const activeDraft =
      draft && draft.frame_id === frame.id && draft.track_id === trackId ? draft : null;
    const globalCuboid = activeDraft ? activeDraft.cuboid : item.cuboid;
    try {
      const localCuboid = globalCuboidToLidar(globalCuboid, frame);
      const isPreview = item.source === 'preview';
      resolved.push({
        trackId,
        classId: activeDraft?.class_id ?? track?.class_id ?? 'car',
        source: activeDraft && activeDraft.dirty ? 'draft' : item.source,
        baseSource: item.source,
        globalCuboid,
        localCuboid,
        isDraft: Boolean(activeDraft),
        isDirtyDraft: Boolean(activeDraft?.dirty),
        isNewTrackDraft: false,
        revision: isPreview ? undefined : (item as Annotation).revision,
        reviewStatus: isPreview ? undefined : (item as Annotation).review_status,
        sourceFrameId: isPreview
          ? (item as Preview).source_frame_id
          : (item as Annotation).source_frame_id,
      });
    } catch (err) {
      geometryErrors.push(
        `Track ${trackId.slice(0, 8)}: ${err instanceof Error ? err.message : 'invalid cuboid'}`,
      );
    }
  }

  if (draft && draft.frame_id === frame.id && !merged.has(draft.track_id)) {
    const track = trackById.get(draft.track_id);
    try {
      resolved.push({
        trackId: draft.track_id,
        classId: draft.class_id ?? track?.class_id ?? 'car',
        source: 'draft',
        baseSource: draft.base_source,
        globalCuboid: draft.cuboid,
        localCuboid: globalCuboidToLidar(draft.cuboid, frame),
        isDraft: true,
        isDirtyDraft: draft.dirty,
        isNewTrackDraft: draft.is_new_track,
      });
    } catch (err) {
      geometryErrors.push(
        `Draft ${draft.track_id.slice(0, 8)}: ${err instanceof Error ? err.message : 'invalid cuboid'}`,
      );
    }
  }

  return {
    cuboids: resolved,
    metadataError: geometryErrors.length > 0 ? geometryErrors.join('; ') : null,
  };
}

export function resolveFrameCuboids(
  frame: FrameDetail | undefined,
  serverItems: readonly FrameCuboidItem[],
  tracks: readonly TrackSummary[],
  draft: WorkspaceDraft | null,
): ResolvedFrameCuboid[] {
  return resolveFrameCuboidsSafe(frame, serverItems, tracks, draft).cuboids;
}

export type TimelineCellState =
  | 'keyframe'
  | 'interpolated'
  | 'extrapolated'
  | 'unlabeled'
  | 'outside';

/**
 * Computes per-frame persisted timeline state for a track using the exact same bounded propagation
 * rule as backend segment_planner.py: min(scene_last, end_frame, K2 + (K2 - K1)).
 * Preview NEVER appears as a persisted label on the timeline (Proposal §6.3).
 */
export function computeTrackTimelineStates(
  frameCount: number,
  track: Pick<TrackSummary, 'start_frame' | 'end_frame' | 'keyframe_indices'> | null,
  keyframes?: readonly KeyframeRecord[],
  frameIndexById?: ReadonlyMap<string, number>,
): TimelineCellState[] {
  if (frameCount <= 0) return [];
  if (!track) return Array<TimelineCellState>(frameCount).fill('unlabeled');

  const anchorSet = new Set<number>(track.keyframe_indices ?? []);
  if (keyframes && frameIndexById) {
    for (const kf of keyframes) {
      const idx = kf.frame_index ?? frameIndexById.get(kf.frame_id);
      if (idx !== undefined) anchorSet.add(idx);
    }
  }
  const anchors = [...anchorSet].filter((i) => i >= 0 && i < frameCount).sort((a, b) => a - b);
  const sceneLast = frameCount - 1;
  const limit = track.end_frame !== null ? Math.min(sceneLast, track.end_frame) : sceneLast;

  const interpSet = new Set<number>();
  const extrapSet = new Set<number>();
  if (anchors.length >= 2) {
    for (let i = 0; i < anchors.length - 1; i++) {
      for (let f = anchors[i] + 1; f < anchors[i + 1]; f++) {
        if (f <= limit) interpSet.add(f);
      }
    }
    const prev = anchors[anchors.length - 2];
    const last = anchors[anchors.length - 1];
    const horizon = Math.min(limit, last + (last - prev));
    for (let f = last + 1; f <= horizon; f++) {
      extrapSet.add(f);
    }
  }

  const cells: TimelineCellState[] = [];
  for (let i = 0; i < frameCount; i++) {
    if (i < track.start_frame || (track.end_frame !== null && i > track.end_frame)) {
      cells.push('outside');
    } else if (anchorSet.has(i)) {
      cells.push('keyframe');
    } else if (interpSet.has(i)) {
      cells.push('interpolated');
    } else if (extrapSet.has(i)) {
      cells.push('extrapolated');
    } else {
      cells.push('unlabeled');
    }
  }
  return cells;
}
