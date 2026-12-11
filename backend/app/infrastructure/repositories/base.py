"""Repository boundary for T05 propagation.

T02 owns the transactional PostgreSQL implementation.  T05 only depends on this
small protocol so the bounded propagation service can be tested without a DB.
"""
from collections.abc import Iterable
from typing import Protocol

from app.domain.propagation.engine import TrackState


class AnnotationStore(Protocol):
    def tracks_for_scene(self, workspace_id: str, scene_id: str) -> list[TrackState]: ...

    def get_track(self, track_id: str) -> TrackState | None: ...

    def save_track(self, track: TrackState) -> None: ...

    def obsolete_warnings(self, track_id: str, frame_indices: Iterable[int]) -> int:
        """Mark warnings tied to changed/retracted annotation revisions obsolete."""
        ...
