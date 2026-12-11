"""Pure bounded propagation for one track.

The engine consumes confirmed keyframe anchors and produces the generated
interpolated/extrapolated labels for the bounded plan.  It never touches a
database, FastAPI, or the dataset loader; the application service supplies
frame ids and timestamps and persists the resulting delta.
"""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field

from uuid import uuid4

import numpy as np

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import rotation_wxyz
from app.domain.propagation.extrapolation import extrapolate
from app.domain.propagation.interpolation import interpolate
from app.domain.propagation.segment_planner import plan_segments


@dataclass(frozen=True)
class Label:
    frame_index: int
    frame_id: str
    timestamp_us: int
    cuboid: Cuboid
    source: str
    revision: int = 1
    review_status: str = "pending"
    label_id: str | None = None


@dataclass(frozen=True)
class TrackState:
    track_id: str
    workspace_id: str
    scene_id: str
    start_frame: int
    end_frame: int | None
    revision: int
    keyframes: Mapping[int, Label] = field(default_factory=dict)
    generated: Mapping[int, Label] = field(default_factory=dict)

    @property
    def keyframe_indices(self) -> tuple[int, ...]:
        return tuple(sorted(self.keyframes))

    @property
    def anchor_count(self) -> int:
        return len(self.keyframes)


@dataclass(frozen=True)
class RecomputeResult:
    generated: dict[int, Label]
    changed: tuple[int, ...]
    retracted: tuple[int, ...]
    replaced: tuple[int, ...]
    unchanged: tuple[int, ...]

    @property
    def qc_obsolete(self) -> tuple[int, ...]:
        return tuple(sorted(set(self.changed) | set(self.retracted) | set(self.replaced)))


def _same_cuboid(left: Cuboid, right: Cuboid, atol: float = 1e-9) -> bool:
    if not np.allclose(left.center, right.center, atol=atol, rtol=0):
        return False
    if not np.allclose(left.size_lwh, right.size_lwh, atol=atol, rtol=0):
        return False
    delta = rotation_wxyz(left.orientation_wxyz).inv() * rotation_wxyz(right.orientation_wxyz)
    return abs(delta.magnitude()) <= atol


def recompute_track(track: TrackState, frames: Mapping[int, tuple[str, int]],
                    scene_last: int) -> RecomputeResult:
    """Recompute all generated labels for *track* within its bounded plan.

    ``frames`` maps frame_index -> (frame_id, timestamp_us).  Frames outside
    the keyframe plan are retracted; keyframes are never modified.
    """
    keys = track.keyframe_indices
    plan = plan_segments(list(keys), scene_last, track.end_frame)
    desired: dict[int, Label] = {}

    for index in plan.interpolated:
        left = max(k for k in keys if k < index)
        right = min(k for k in keys if k > index)
        a, b = track.keyframes[left], track.keyframes[right]
        frame_id, timestamp = frames[index]
        desired[index] = Label(index, frame_id, timestamp,
                               interpolate(a.cuboid, b.cuboid, a.timestamp_us,
                                           b.timestamp_us, timestamp),
                               "interpolated")

    if plan.extrapolated:
        left, right = keys[-2], keys[-1]
        a, b = track.keyframes[left], track.keyframes[right]
        for index in plan.extrapolated:
            frame_id, timestamp = frames[index]
            desired[index] = Label(index, frame_id, timestamp,
                                   extrapolate(a.cuboid, b.cuboid, a.timestamp_us,
                                               b.timestamp_us, timestamp),
                                   "extrapolated")

    generated: dict[int, Label] = {}
    changed: list[int] = []
    replaced: list[int] = []
    unchanged: list[int] = []
    for index, wanted in desired.items():
        existing = track.generated.get(index)
        if (existing is not None and existing.source == wanted.source
                and _same_cuboid(existing.cuboid, wanted.cuboid)):
            generated[index] = existing
            unchanged.append(index)
        else:
            generated[index] = Label(
                index, wanted.frame_id, wanted.timestamp_us, wanted.cuboid,
                wanted.source, revision=(existing.revision + 1 if existing else 1),
                review_status="pending",
                label_id=(existing.label_id if existing and existing.label_id
                          else str(uuid4())),
            )
            changed.append(index)

    retracted: list[int] = []
    for index, existing in track.generated.items():
        if index in desired:
            continue
        if index in track.keyframes:
            replaced.append(index)
        else:
            retracted.append(index)

    return RecomputeResult(generated, tuple(sorted(changed)), tuple(sorted(retracted)),
                           tuple(sorted(replaced)), tuple(sorted(unchanged)))


def frame_refs(dataset, scene_id: str) -> dict[int, tuple[str, int]]:
    """Adapter helper: dataset metadata -> engine frame references."""
    return {f.frame_index: (f.id, f.timestamp_us) for f in dataset.frames(scene_id)}
