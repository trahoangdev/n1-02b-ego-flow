"""Read-only Preview service for a requested scene frame."""
from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import numpy as np

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import global_from_lidar, transform_matrix
from app.domain.propagation.preview import is_eligible, latest_keyframe_index, preview_cuboid
from app.schemas.annotation import Cuboid as SchemaCuboid
from app.schemas.annotation import FrameAnnotation, Preview
from app.schemas.dataset import FrameDetail, FrameSummary


@dataclass(frozen=True)
class DemoTrack:
    track_id: str
    class_id: str
    start_frame: int
    end_frame: int | None
    keyframe_index: int
    keyframe_center: tuple[float, float, float]
    existing_index: int | None = None


_DEMO_TRACKS = (
    DemoTrack("11111111-1111-4111-8111-111111111111", "car", 0, None, 0, (20.0, 0.0, 0.0), 4),
    DemoTrack("22222222-2222-4222-8222-222222222222", "car", 0, None, 0, (20.0, 0.0, 0.0), None),
    DemoTrack("33333333-3333-4333-8333-333333333333", "car", 0, 2, 0, (20.0, 0.0, 0.0), None),
)


def _frame_by_index(frames: list[FrameSummary], index: int) -> FrameSummary:
    for frame in frames:
        if frame.frame_index == index:
            return frame
    raise KeyError(index)


def _pose_matrix(pose) -> np.ndarray:
    return transform_matrix(tuple(pose.translation), tuple(pose.rotation_wxyz))


def _global_from_lidar(frame: FrameDetail) -> np.ndarray:
    return global_from_lidar(_pose_matrix(frame.global_from_ego), _pose_matrix(frame.ego_from_lidar))


def _schema_cuboid(cuboid: Cuboid) -> SchemaCuboid:
    return SchemaCuboid(center=cuboid.center, size_lwh=cuboid.size_lwh,
                        orientation_wxyz=cuboid.orientation_wxyz)


def _keyframe_cuboid(track: DemoTrack) -> Cuboid:
    return Cuboid(track.keyframe_center, (4.0, 2.0, 2.0), (1.0, 0.0, 0.0, 0.0))


class PreviewService:
    def __init__(self, dataset):
        self.dataset = dataset

    def frame_annotations(self, workspace_id, frame_id: str):
        frame = self.dataset.frame(frame_id)
        frames = self.dataset.frames(frame.scene_id)
        target_g2l = _global_from_lidar(frame)
        result = []
        for track in _DEMO_TRACKS:
            if not is_eligible(track.start_frame, track.end_frame, frame.frame_index):
                continue
            if track.existing_index is not None and track.existing_index == frame.frame_index:
                source_frame = _frame_by_index(frames, track.existing_index)
                result.append(FrameAnnotation(
                    id=UUID(track.track_id),
                    track_id=UUID(track.track_id),
                    frame_id=frame.id,
                    source="keyframe",
                    cuboid=_schema_cuboid(_keyframe_cuboid(track)),
                    source_frame_id=source_frame.id,
                ))
                continue
            keyframes = [track.keyframe_index]
            source_index = latest_keyframe_index(keyframes, frame.frame_index)
            if source_index is None:
                continue
            source_frame = _frame_by_index(frames, source_index)
            anchor = _keyframe_cuboid(track)
            lidar_cuboid = preview_cuboid(anchor, target_g2l)
            result.append(Preview(
                track_id=UUID(track.track_id),
                target_frame_id=frame.id,
                source_frame_id=source_frame.id,
                cuboid=_schema_cuboid(lidar_cuboid),
            ))
        return result