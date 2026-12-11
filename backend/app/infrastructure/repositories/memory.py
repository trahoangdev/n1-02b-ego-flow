"""Isolated in-memory store for T05 fixture/regression evidence.

This is not persistence.  Production writes stay behind Phong's T02 repository
and transaction unit of work; the service depends on AnnotationStore so this
adapter can be replaced without touching propagation logic.
"""
from collections import defaultdict
from collections.abc import Iterable

from app.domain.propagation.engine import TrackState


class InMemoryAnnotationStore:
    def __init__(self, tracks: Iterable[TrackState] = ()):
        self._tracks: dict[str, TrackState] = {t.track_id: t for t in tracks}
        self._warnings: dict[str, set[int]] = defaultdict(set)

    def tracks_for_scene(self, workspace_id: str, scene_id: str) -> list[TrackState]:
        return sorted((t for t in self._tracks.values()
                       if t.scene_id == scene_id and t.workspace_id == workspace_id),
                      key=lambda t: t.track_id)

    def get_track(self, track_id: str) -> TrackState | None:
        return self._tracks.get(track_id)

    def save_track(self, track: TrackState) -> None:
        self._tracks[track.track_id] = track

    def obsolete_warnings(self, track_id: str, frame_indices: Iterable[int]) -> int:
        affected = self._warnings[track_id].intersection(frame_indices)
        self._warnings[track_id].difference_update(affected)
        return len(affected)

    def seed_warning(self, track_id: str, frame_index: int) -> None:
        self._warnings[track_id].add(frame_index)

    def active_warnings(self, track_id: str) -> set[int]:
        return set(self._warnings[track_id])
