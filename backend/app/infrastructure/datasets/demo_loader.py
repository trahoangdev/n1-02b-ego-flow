"""Deterministic synthetic point cloud; not nuScenes or benchmark data."""
from pathlib import Path
import numpy as np

from app.schemas.dataset import CHANNELS, CameraSample, FrameDetail, FrameSummary, Pose, Scene


class DemoDataset:
    scene_id = "demo-scene"
    count = 13

    def scenes(self):
        return [Scene(id=self.scene_id, name="Synthetic demo (not nuScenes)", frame_count=self.count)]

    def frames(self, scene_id):
        if scene_id != self.scene_id:
            raise KeyError(scene_id)
        return [FrameSummary(id=f"demo-{i:03}", scene_id=scene_id,
                             frame_index=i, timestamp_us=i * 500_000) for i in range(self.count)]

    def frame(self, frame_id):
        summary = next((f for f in self.frames(self.scene_id) if f.id == frame_id), None)
        if summary is None:
            raise KeyError(frame_id)
        i = summary.frame_index
        return FrameDetail(**summary.model_dump(), lidar_sample_data_id=f"lidar-{frame_id}",
            global_from_ego=Pose(translation=(i * 0.8, 0, 0), rotation_wxyz=(1, 0, 0, 0)),
            ego_from_lidar=Pose(translation=(0, 0, 1.5), rotation_wxyz=(1, 0, 0, 0)),
            pointcloud_url=f"/api/v1/frames/{frame_id}/pointcloud",
            cameras=[CameraSample(channel=c, warning="Synthetic demo has no RGB images") for c in CHANNELS])

    def pointcloud(self, frame_id):
        frame = self.frame(frame_id)
        rng = np.random.default_rng(2026)
        road = rng.uniform([-22, -10, -1.55], [38, 10, -1.45], size=(3500, 3))
        objects = [rng.uniform([x, y, -1.5], [x+length, y+width, 0.15], size=(500, 3))
                   for x, y, length, width in [(8, -2, 4.5, 1.8), (18, 3, 4.2, 1.9), (26, -4, 5.2, 2.2)]]
        pts = np.concatenate([road, *objects])
        pts[:, 0] -= frame.frame_index * 0.8
        intensity = rng.uniform(0, 1, size=(len(pts), 1))
        return np.column_stack((pts, intensity)).astype("<f4").tobytes()

    def camera_image(self, frame_id: str, channel: str) -> Path:
        self.frame(frame_id)
        raise KeyError(channel)
