import type { QuatWxyz, Vec3 } from './dataset';

export type Cuboid = {
  coordinate_system: 'global';
  center: Vec3;
  size_lwh: Vec3;
  orientation_wxyz: QuatWxyz;
};

export type AnnotationSource = 'keyframe' | 'interpolated' | 'extrapolated';
export type ReviewStatus = 'pending' | 'accepted' | 'rejected';

export type Annotation = {
  cuboid: Cuboid;
  id: string;
  track_id: string;
  frame_id: string;
  source: AnnotationSource;
  review_status: ReviewStatus;
  revision: number;
  source_frame_id?: string | null;
};

// Preview is intentionally a separate non-persistable type.
export type Preview = {
  cuboid: Cuboid;
  track_id: string;
  target_frame_id: string;
  source: 'preview';
  source_frame_id: string;
};

export type FrameCuboidItem = Annotation | Preview;

/**
 * Compatible superset of CameraPanel's CameraDraft ({ frame_id, track_id, cuboid }).
 * Unconfirmed client draft: never persisted automatically on drag or frame navigation.
 */
export type WorkspaceDraft = {
  frame_id: string;
  track_id: string;
  class_id: string;
  cuboid: Cuboid;
  is_new_track: boolean;
  dirty: boolean;
  base_source: AnnotationSource | 'preview' | 'new';
};

export type TrackSummary = {
  id: string;
  workspace_id: string;
  scene_id: string;
  class_id: string;
  start_frame: number;
  end_frame: number | null;
  revision: number;
  keyframe_indices?: number[];
  keyframe_frame_ids?: string[];
};

export type KeyframeRecord = {
  id?: string | null;
  track_id: string;
  frame_id: string;
  frame_index?: number;
  cuboid: Cuboid;
  revision: number;
  review_status: ReviewStatus;
};

export type PropagationChange = {
  track_id: string;
  frame_id: string;
  frame_index: number;
  source: AnnotationSource | 'retracted';
  revision: number | null;
  action: 'created' | 'updated' | 'replaced' | 'retracted' | 'unchanged';
};

export type PropagationResult = {
  track_id: string;
  frame_id?: string | null;
  track_revision: number;
  action: 'created' | 'updated' | 'deleted' | 'unchanged';
  changed: PropagationChange[];
  retracted: string[];
  qc_obsoleted: number;
};

export type WarningStatus = 'unread' | 'acknowledged' | 'resolved' | 'obsolete';

export type QcWarning = {
  id: string;
  track_id: string;
  frame_id: string;
  annotation_id: string | null;
  annotation_revision: number;
  point_count: number;
  reason: string;
  status: WarningStatus;
};

export type KeyframeWritePayload = {
  cuboid: Cuboid;
  expected_track_revision: number;
};

export type TrackCreatePayload = {
  workspace_id: string;
  frame_id: string;
  class_id: string;
  cuboid: Cuboid;
};

export type TrackUpdatePayload = {
  end_frame: number | null;
  expected_track_revision: number;
};

export type WarningUpdatePayload = {
  status: 'acknowledged' | 'resolved';
  expected_annotation_revision: number;
};

export const NUSCENES_CLASSES = [
  'car',
  'truck',
  'bus',
  'trailer',
  'construction_vehicle',
  'pedestrian',
  'motorcycle',
  'bicycle',
  'traffic_cone',
  'barrier',
] as const;

export type NuScenesClass = (typeof NUSCENES_CLASSES)[number];
