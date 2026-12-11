export type Vec3 = [number, number, number];
export type QuatWxyz = [number, number, number, number];
export type Pose = { translation: Vec3; rotation_wxyz: QuatWxyz };
export type Scene = { id: string; name: string; frame_count: number };
export type FrameSummary = { id: string; scene_id: string; frame_index: number; timestamp_us: number };
export type CameraSample = {
  channel: string; sample_data_id: string | null; timestamp_us: number | null;
  width: number | null; height: number | null; intrinsics: [Vec3, Vec3, Vec3] | null;
  ego_from_camera: Pose | null; global_from_ego: Pose | null;
  image_url: string | null; available: boolean; warning: string | null;
};
export type FrameDetail = FrameSummary & {
  lidar_sample_data_id: string; global_from_ego: Pose; ego_from_lidar: Pose;
  pointcloud_url: string; cameras: CameraSample[];
};
export type Health = { status: string; version: string; dataset_mode: 'demo' | 'nuscenes';
  annotation_enabled: boolean; database_checked: boolean };
