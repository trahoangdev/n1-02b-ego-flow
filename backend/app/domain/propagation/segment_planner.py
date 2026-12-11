"""Pure per-track frame planning. No persistence or keyframe side effects."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Plan:
    interpolated: tuple[int, ...]
    extrapolated: tuple[int, ...]


def plan_segments(keyframes: list[int], scene_last: int, end_frame: int | None = None) -> Plan:
    keys = sorted(keyframes)
    limit = min(scene_last, end_frame) if end_frame is not None else scene_last
    if scene_last < 0 or (end_frame is not None and not 0 <= end_frame <= scene_last):
        raise ValueError("Invalid scene or end_frame")
    if len(set(keys)) != len(keys) or any(k < 0 or k > limit for k in keys):
        raise ValueError("Duplicate or out-of-range keyframe; resolve conflict first")
    if len(keys) < 2:
        return Plan((), ())
    interpolated = tuple(f for a, b in zip(keys, keys[1:]) for f in range(a + 1, b))
    last, prev = keys[-1], keys[-2]
    return Plan(interpolated, tuple(range(last + 1, min(limit, last + last - prev) + 1)))


def preview_source(keyframes: list[int], target: int, start_frame: int, end_frame: int | None):
    """Return source for a missing annotation only; caller must prefer existing labels."""
    if target < start_frame or (end_frame is not None and target > end_frame):
        return None
    return max((k for k in keyframes if start_frame <= k <= target), default=None)
