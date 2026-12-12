"""Minimal sample-keyframe reader. Never opens sample_annotation.json.

The optional nuScenes devkit is reserved for reference checks/benchmark tooling.
"""
import json
from pathlib import Path

import numpy as np

from app.schemas.dataset import CHANNELS, CameraSample, FrameDetail, FrameSummary, Pose, Scene

from .base import DatasetError


class NuScenesDataset:
    def __init__(self, root: Path, version: str):
        self.root = root.resolve()
        if Path(version).name != version or version in (".", ".."):
            raise DatasetError("Invalid dataset version")
        self.version = version
        def table(name):
            try:
                with (self.root / version / f"{name}.json").open(encoding="utf-8") as f:
                    rows = json.load(f)
                result = {r["token"]: r for r in rows}
                if len(result) != len(rows):
                    raise DatasetError(f"Duplicate tokens in {name}")
                return result
            except (OSError, ValueError, KeyError, TypeError) as exc:
                raise DatasetError(f"Cannot read nuScenes metadata table: {name}") from exc
        self.scene_rows = table("scene")
        self.samples = table("sample")
        self.data = table("sample_data")
        self.calibration = table("calibrated_sensor")
        self.sensors = table("sensor")
        self.poses = table("ego_pose")
        self.channels = {}
        self.by_scene = {}
        self.by_frame = {}
        try:
            for item in self.data.values():
                if not item["is_key_frame"]:
                    continue
                cal = self.calibration.get(item["calibrated_sensor_token"], {})
                channel = self.sensors.get(cal.get("sensor_token"), {}).get("channel")
                if channel != "LIDAR_TOP" and channel not in CHANNELS:
                    continue
                key = (item["sample_token"], channel)
                if key in self.channels:
                    raise DatasetError("Duplicate sample/channel keyframe")
                self.channels[key] = item
            for sid, scene in self.scene_rows.items():
                frames, seen = [], set()
                token = scene["first_sample_token"]
                while token:
                    if token in seen or self.samples[token]["scene_token"] != sid:
                        raise DatasetError("Invalid sample chain")
                    seen.add(token)
                    lidar = self.channels[(token, "LIDAR_TOP")]
                    frame = FrameSummary(id=token, scene_id=sid, frame_index=len(frames),
                                         timestamp_us=self._timestamp(lidar))
                    if frames and frame.timestamp_us <= frames[-1].timestamp_us:
                        raise DatasetError("LiDAR timestamps must increase within a scene")
                    frames.append(frame)
                    self.by_frame[token] = frame
                    token = self.samples[token]["next"]
                if (not frames or len(frames) != scene["nbr_samples"] or
                        frames[-1].id != scene.get("last_sample_token", frames[-1].id)):
                    raise DatasetError("Scene sample chain/count mismatch")
                self.by_scene[sid] = frames
        except (KeyError, TypeError, ValueError) as exc:
            raise DatasetError("Invalid nuScenes scene or LiDAR metadata") from exc

    def _path(self, filename: str) -> Path:
        if not filename or Path(filename).is_absolute():
            raise DatasetError("Expected a dataset-relative asset path")
        path = (self.root / filename).resolve()
        if not path.is_relative_to(self.root):
            raise DatasetError("Dataset path escapes root")
        return path

    def _pose(self, row):
        return Pose(translation=row["translation"], rotation_wxyz=row["rotation"])

    def _timestamp(self, sample_data):
        stamp = sample_data["timestamp"]
        if type(stamp) is not int or stamp < 0:
            raise DatasetError("Expected a nonnegative integer timestamp in microseconds")
        return stamp

    def _ego_pose(self, sample_data):
        row = self.poses[sample_data["ego_pose_token"]]
        if row["timestamp"] != self._timestamp(sample_data):
            raise DatasetError("Ego pose timestamp does not match its sensor sample")
        return self._pose(row)

    def asset_path(self, frame_id: str, channel: str) -> Path:
        """Validated server-side path; metadata import stores only the relative path."""
        return self._path(self.channels[(frame_id, channel)]["filename"])

    def scenes(self):
        return [Scene(id=sid, name=row["name"], frame_count=len(self.by_scene[sid]))
                for sid, row in self.scene_rows.items()]

    def frames(self, scene_id):
        return self.by_scene[scene_id]

    def frame(self, frame_id):
        summary = self.by_frame[frame_id]
        lidar = self.channels[(frame_id, "LIDAR_TOP")]
        try:
            ego = self._ego_pose(lidar)
            sensor = self._pose(self.calibration[lidar["calibrated_sensor_token"]])
        except (KeyError, ValueError, TypeError) as exc:
            raise DatasetError("Missing or invalid LiDAR pose/calibration") from exc
        cameras = []
        for channel in CHANNELS:
            row = self.channels.get((frame_id, channel))
            if row is None:
                cameras.append(CameraSample(channel=channel, warning="Missing camera sample"))
                continue
            try:
                cal = self.calibration[row["calibrated_sensor_token"]]
                path = self.asset_path(frame_id, channel)
                width, height = row["width"], row["height"]
                k = np.asarray(cal["camera_intrinsic"], dtype=float)
                if (type(width) is not int or type(height) is not int or min(width, height) <= 0
                        or k.shape != (3, 3) or not np.isfinite(k).all()
                        or min(k[0, 0], k[1, 1]) <= 0
                        or not np.allclose(k[2], [0, 0, 1], rtol=0, atol=1e-9)):
                    raise DatasetError("Invalid image dimensions or camera intrinsics")
                available = path.is_file()
                cameras.append(CameraSample(channel=channel, sample_data_id=row["token"],
                    timestamp_us=self._timestamp(row), width=width, height=height,
                    intrinsics=k.tolist(), ego_from_camera=self._pose(cal),
                    global_from_ego=self._ego_pose(row),
                    image_url=f"/api/v1/frames/{frame_id}/cameras/{channel}/image" if available else None,
                    available=available, warning=None if available else "Missing image file"))
            except (KeyError, ValueError, DatasetError, TypeError):
                cameras.append(CameraSample(channel=channel, warning="Invalid camera metadata"))
        return FrameDetail(**summary.model_dump(), lidar_sample_data_id=lidar["token"],
            global_from_ego=ego, ego_from_lidar=sensor,
            pointcloud_url=f"/api/v1/frames/{frame_id}/pointcloud", cameras=cameras)

    def pointcloud(self, frame_id):
        self.by_frame[frame_id]
        try:
            path = self.asset_path(frame_id, "LIDAR_TOP")
            raw = path.read_bytes()
        except OSError as exc:
            raise DatasetError("LiDAR file missing or unreadable") from exc
        if not raw or len(raw) % 20:
            raise DatasetError("Invalid nuScenes LiDAR byte length")
        values = np.frombuffer(raw, dtype="<f4").reshape(-1, 5)
        if not np.isfinite(values[:, :4]).all():
            raise DatasetError("Non-finite LiDAR points")
        return np.ascontiguousarray(values[:, :4], dtype="<f4").tobytes()

    def camera_image(self, frame_id, channel):
        camera = next((c for c in self.frame(frame_id).cameras if c.channel == channel), None)
        if camera is None or not camera.available:
            raise KeyError(channel)
        return self.asset_path(frame_id, channel)
