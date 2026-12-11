import type { QuatWxyz, Vec3 } from './dataset';
export type Cuboid = { coordinate_system: 'global'; center: Vec3; size_lwh: Vec3; orientation_wxyz: QuatWxyz };
export type AnnotationSource = 'keyframe' | 'interpolated' | 'extrapolated';
export type Annotation = { cuboid: Cuboid; id: string; track_id: string; frame_id: string; source: AnnotationSource;
  review_status: 'pending' | 'accepted' | 'rejected'; revision: number };
// Preview is intentionally a separate non-persistable type.
export type Preview = { cuboid: Cuboid; track_id: string; target_frame_id: string; source: 'preview'; source_frame_id: string };
