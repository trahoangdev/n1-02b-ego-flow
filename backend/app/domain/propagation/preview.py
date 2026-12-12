"""Read-only all-track Preview helpers.

Preview is transient: it never persists, participates in QC/export, or becomes an
anchor for propagation.  The helpers here only select a source keyframe and map
its global cuboid into the target LiDAR frame.
"""
from __future__ import annotations

import numpy as np

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import inverse_transform, transform_cuboid


def is_eligible(start_frame: int, end_frame: int | None, target_frame: int) -> bool:
    """A track is eligible when the target frame is inside its lifetime."""
    return target_frame >= start_frame and (end_frame is None or target_frame <= end_frame)


def latest_keyframe_index(keyframes: list[int], target_frame: int) -> int | None:
    """Latest confirmed keyframe at or before the target frame."""
    candidates = [k for k in keyframes if k <= target_frame]
    return max(candidates) if candidates else None


def preview_cuboid(anchor: Cuboid, target_global_from_lidar: np.ndarray) -> Cuboid:
    """Map a global anchor cuboid into the target LiDAR frame exactly once."""
    return transform_cuboid(inverse_transform(target_global_from_lidar), anchor)