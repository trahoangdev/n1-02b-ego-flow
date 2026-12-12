"""Pure domain QC rules and coordinate-aligned point counting.

No FastAPI, SQLAlchemy, or filesystem I/O imports allowed (AGENTS.md §2).
Invariant #9 / TR-09: low LiDAR point count is only a suspect signal,
never auto-rejection or auto-approval.
"""
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import (
    global_from_lidar,
    inverse_transform,
    transform_cuboid,
)
from app.domain.quality.point_in_box import count_points

OFFICIAL_ANNOTATION_SOURCES = frozenset({"keyframe", "interpolated", "extrapolated"})
VALID_WARNING_STATUSES = frozenset({"unread", "acknowledged", "resolved", "obsolete"})
MAX_REASON_LENGTH = 120


@dataclass(frozen=True)
class QCThresholds:
    default_min_points: int = 5
    class_min_points: Mapping[str, int] = field(default_factory=dict)
    epsilon_m: float = 1e-6

    def __post_init__(self):
        if self.default_min_points < 0:
            raise ValueError("default_min_points must be non-negative")
        if self.epsilon_m < 0:
            raise ValueError("epsilon_m must be non-negative")
        for cls_name, limit in self.class_min_points.items():
            if limit < 0:
                raise ValueError(f"Negative threshold for class {cls_name!r}")

    def min_points_for(self, class_id: str) -> int:
        key = class_id.strip().lower()
        for name, limit in self.class_min_points.items():
            if name.strip().lower() == key:
                return int(limit)
        return int(self.default_min_points)


@dataclass(frozen=True)
class QCEvaluation:
    point_count: int
    min_threshold: int
    reason: str | None

    @property
    def has_warning(self) -> bool:
        return self.reason is not None


def is_official_source(source: str) -> bool:
    """Only persisted official annotations are eligible for QC; Preview is excluded."""
    return source in OFFICIAL_ANNOTATION_SOURCES


def decode_xyzi_to_xyz(pointcloud_bytes: bytes) -> np.ndarray:
    """Decode wire-format float32-le XYZI (16 bytes/point) into an (N, 3) float64 array."""
    if len(pointcloud_bytes) % 16 != 0:
        raise ValueError("Expected XYZI float32 buffer with length divisible by 16")
    if not pointcloud_bytes:
        return np.empty((0, 3), dtype=float)
    points = np.frombuffer(pointcloud_bytes, dtype="<f4").reshape(-1, 4)[:, :3]
    if not np.isfinite(points).all():
        raise ValueError("Non-finite LiDAR point coordinates")
    return points.astype(float, copy=False)


def count_lidar_points_in_global_cuboid(
    points_xyz: np.ndarray,
    global_cuboid: Cuboid,
    global_from_ego_matrix: np.ndarray,
    ego_from_lidar_matrix: np.ndarray,
    epsilon_m: float = 1e-6,
) -> int:
    """Transform a global cuboid into the frame's LiDAR coordinate system and count points."""
    lidar_from_global = inverse_transform(
        global_from_lidar(global_from_ego_matrix, ego_from_lidar_matrix)
    )
    lidar_cuboid = transform_cuboid(lidar_from_global, global_cuboid)
    return count_points(points_xyz, lidar_cuboid, epsilon_m=epsilon_m)


def evaluate_point_count(
    point_count: int,
    class_id: str,
    thresholds: QCThresholds,
) -> QCEvaluation:
    """Return a suspect warning reason if point_count < threshold, else None.

    Zero warnings never implies label approval or accuracy (TR-09 / Invariant #9).
    """
    if point_count < 0:
        raise ValueError("point_count must be non-negative")
    min_pts = thresholds.min_points_for(class_id)
    if point_count == 0 and min_pts > 0:
        reason = f"No LiDAR points inside cuboid (threshold >= {min_pts} for {class_id})"
    elif point_count < min_pts:
        reason = f"Low LiDAR point density ({point_count} < {min_pts} for {class_id})"
    else:
        reason = None
    if reason is not None and len(reason) > MAX_REASON_LENGTH:
        reason = reason[: MAX_REASON_LENGTH - 3] + "..."
    return QCEvaluation(point_count=point_count, min_threshold=min_pts, reason=reason)


def validate_warning_status_transition(current_status: str, target_status: str) -> None:
    """Allow unread -> acknowledged -> resolved (and direct unread -> resolved)."""
    if current_status == "obsolete":
        raise ValueError("Cannot update an obsolete warning")
    if target_status not in ("acknowledged", "resolved"):
        raise ValueError(f"Invalid target warning status: {target_status!r}")
    if current_status == "resolved" and target_status == "acknowledged":
        raise ValueError("Cannot revert a resolved warning back to acknowledged")
