"""Application service: all-track frame view plus bounded T05 propagation.

Writes and reads are intentionally behind an ``AnnotationStore``.  T02 owns the
transactional PostgreSQL adapter; tests and the isolated operator fixture use
``InMemoryAnnotationStore``.  When no store is configured every annotation
route stays fail-closed (501) instead of returning demo Preview data.
"""
from __future__ import annotations

from functools import lru_cache
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

import numpy as np

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import transform_matrix
from app.domain.propagation.engine import Label, TrackState, frame_refs, recompute_track
from app.domain.propagation.preview import is_eligible, latest_keyframe_index
from app.infrastructure.repositories.base import AnnotationStore
from app.schemas.annotation import Cuboid as SchemaCuboid
from app.schemas.annotation import FrameAnnotation, Preview, PropagationChange, PropagationResult
from app.services.errors import ConflictError, NotFoundError, PendingError


@lru_cache
def get_annotation_store() -> AnnotationStore | None:
    """T02 supplies the repository; no DB write is enabled in the starter."""
    return None


def _schema_cuboid(cuboid: Cuboid) -> SchemaCuboid:
    return SchemaCuboid(center=cuboid.center, size_lwh=cuboid.size_lwh,
                        orientation_wxyz=cuboid.orientation_wxyz)


def _label_id(track_id: str, label: Label) -> UUID:
    # Seeded fixtures may omit label_id; fall back to the deterministic id so
    # existing rows keep a stable identity until the store assigns one.
    if label.label_id:
        return UUID(label.label_id)
    return uuid5(NAMESPACE_URL, f"egoflow:annotation:{track_id}:{label.frame_id}")


def _same_cuboid(left: Cuboid, right: Cuboid) -> bool:
    from scipy.spatial.transform import Rotation

    if not np.allclose(left.center, right.center, atol=1e-9, rtol=0):
        return False
    if not np.allclose(left.size_lwh, right.size_lwh, atol=1e-9, rtol=0):
        return False
    return abs((Rotation.from_quat([*left.orientation_wxyz[1:], left.orientation_wxyz[0]]).inv()
                * Rotation.from_quat([*right.orientation_wxyz[1:], right.orientation_wxyz[0]])).magnitude()) <= 1e-9


def _pose(frame, name: str) -> np.ndarray:
    pose = getattr(frame, name)
    return transform_matrix(tuple(pose.translation), tuple(pose.rotation_wxyz))


class AnnotationService:
    def __init__(self, dataset, store: AnnotationStore | None):
        self.dataset = dataset
        self.store = store

    # ---------------------------------------------------------------- reads
    def frame_annotations(self, workspace_id: UUID, frame_id: str):
        if self.store is None:
            raise PendingError("T02/T04")
        frame = self.dataset.frame(frame_id)
        tracks = self.store.tracks_for_scene(str(workspace_id), frame.scene_id)
        result = []
        for track in tracks:
            if not is_eligible(track.start_frame, track.end_frame, frame.frame_index):
                continue
            if frame.frame_index in track.keyframes:
                result.append(self._frame_annotation(track, track.keyframes[frame.frame_index]))
                continue
            if frame.frame_index in track.generated:
                result.append(self._frame_annotation(track, track.generated[frame.frame_index]))
                continue
            source_index = latest_keyframe_index(list(track.keyframes), frame.frame_index)
            if source_index is None:
                continue
            source = track.keyframes[source_index]
            result.append(Preview(
                track_id=UUID(track.track_id),
                target_frame_id=frame.id,
                source_frame_id=source.frame_id,
                cuboid=_schema_cuboid(source.cuboid),
            ))
        return result

    def get_track(self, track_id: UUID) -> TrackState:
        track = self.store.get_track(str(track_id)) if self.store is not None else None
        if track is None:
            raise NotFoundError("Track not found")
        return track

    # --------------------------------------------------------------- writes
    def confirm_keyframe(self, track_id: UUID, frame_id: str, cuboid: Cuboid,
                         expected_revision: int) -> PropagationResult:
        track = self.get_track(track_id)
        self._check_revision(track, expected_revision)
        frame = self._frame_for_track(track, frame_id)
        index = frame.frame_index
        if track.end_frame is not None and index > track.end_frame:
            raise ConflictError("KEYFRAME_AFTER_END",
                                "Keyframe is after end_frame; resolve the range conflict first",
                                end_frame=track.end_frame)
        old = track
        existing = track.keyframes.get(index)
        changed_keyframe = existing is None or not _same_cuboid(existing.cuboid, cuboid)
        if existing is None:
            generated = track.generated.get(index)
            anchor = Label(index, frame.id, frame.timestamp_us, cuboid, "keyframe",
                           revision=(generated.revision + 1 if generated else 1),
                           label_id=(generated.label_id if generated and generated.label_id
                                     else str(uuid4())))
        elif changed_keyframe:
            anchor = Label(index, frame.id, frame.timestamp_us, cuboid, "keyframe",
                           revision=existing.revision + 1, review_status="pending",
                           label_id=existing.label_id or str(_label_id(track_id, existing)))
        else:
            anchor = existing

        keyframes = dict(track.keyframes)
        keyframes[index] = anchor
        start = min(track.start_frame, index)
        temp = TrackState(track.track_id, track.workspace_id, track.scene_id, start,
                          track.end_frame, track.revision, keyframes, track.generated)
        computed = self._recompute(temp)
        if not changed_keyframe and not (computed.changed or computed.retracted
                                         or computed.replaced) and start == track.start_frame:
            return PropagationResult(track_id=UUID(track.track_id), frame_id=frame.id,
                                     track_revision=track.revision, action="unchanged")

        obsolete = set(computed.qc_obsolete)
        if changed_keyframe:
            obsolete.add(index)
        track = TrackState(track.track_id, track.workspace_id, track.scene_id, start,
                           track.end_frame, track.revision + 1, keyframes, computed.generated)
        qc_count = self.store.obsolete_warnings(track.track_id, obsolete)
        self.store.save_track(track)
        changed = [self._change(track.track_id, computed, i) for i in computed.changed]
        if changed_keyframe:
            changed.append(PropagationChange(
                track_id=UUID(track.track_id), frame_id=anchor.frame_id, frame_index=index,
                source="keyframe", revision=anchor.revision,
                action="created" if existing is None else "updated"))
        return PropagationResult(
            track_id=UUID(track.track_id), frame_id=frame.id,
            track_revision=track.revision,
            action="created" if existing is None else "updated" if changed_keyframe else "unchanged",
            changed=sorted(changed, key=lambda c: c.frame_index),
            retracted=[self._frame_id(old, i) for i in computed.retracted],
            qc_obsoleted=qc_count)

    def remove_keyframe(self, track_id: UUID, frame_id: str,
                        expected_revision: int) -> PropagationResult:
        track = self.get_track(track_id)
        self._check_revision(track, expected_revision)
        frame = self._frame_for_track(track, frame_id)
        index = frame.frame_index
        if index not in track.keyframes:
            raise NotFoundError("Keyframe not found")
        if len(track.keyframes) == 1:
            raise ConflictError("LAST_KEYFRAME", "Cannot remove the last keyframe; delete the track")
        old = track
        keyframes = dict(track.keyframes)
        del keyframes[index]
        start = min(keyframes)
        temp = TrackState(track.track_id, track.workspace_id, track.scene_id, start,
                          track.end_frame, track.revision, keyframes, track.generated)
        computed = self._recompute(temp)
        track = TrackState(track.track_id, track.workspace_id, track.scene_id, start,
                           track.end_frame, track.revision + 1, keyframes, computed.generated)
        obsolete = set(computed.qc_obsolete) | {index}
        qc_count = self.store.obsolete_warnings(track.track_id, obsolete)
        self.store.save_track(track)
        return PropagationResult(
            track_id=UUID(track.track_id), frame_id=frame.id,
            track_revision=track.revision, action="deleted",
            changed=[self._change(track.track_id, computed, i) for i in computed.changed],
            retracted=[self._frame_id(old, i) for i in computed.retracted],
            qc_obsoleted=qc_count)

    def update_end_frame(self, track_id: UUID, end_frame: int | None,
                         expected_revision: int) -> PropagationResult:
        track = self.get_track(track_id)
        self._check_revision(track, expected_revision)
        refs = frame_refs(self.dataset, track.scene_id)
        scene_last = max(refs)
        if end_frame is not None and not 0 <= end_frame <= scene_last:
            raise ConflictError("END_FRAME_RANGE", "end_frame is outside the scene",
                                scene_last=scene_last)
        if end_frame is not None and end_frame < track.start_frame:
            raise ConflictError("END_BEFORE_START", "end_frame precedes start_frame",
                                start_frame=track.start_frame)
        conflicts = ([i for i in track.keyframe_indices if i > end_frame]
                     if end_frame is not None else [])
        if conflicts:
            raise ConflictError("KEYFRAME_AFTER_END",
                                "Confirmed keyframes exist after end_frame; resolve them first",
                                keyframes=[self._frame_id(track, i) for i in conflicts])
        if track.end_frame == end_frame:
            return PropagationResult(track_id=UUID(track.track_id),
                                     track_revision=track.revision, action="unchanged")
        old = track
        temp = TrackState(track.track_id, track.workspace_id, track.scene_id,
                          track.start_frame, end_frame, track.revision,
                          track.keyframes, track.generated)
        computed = self._recompute(temp)
        track = TrackState(track.track_id, track.workspace_id, track.scene_id,
                           track.start_frame, end_frame, track.revision + 1,
                           track.keyframes, computed.generated)
        qc_count = self.store.obsolete_warnings(track.track_id, computed.qc_obsolete)
        self.store.save_track(track)
        return PropagationResult(
            track_id=UUID(track.track_id), track_revision=track.revision,
            action="updated",
            changed=[self._change(track.track_id, computed, i) for i in computed.changed],
            retracted=[self._frame_id(old, i) for i in computed.retracted],
            qc_obsoleted=qc_count)

    # --------------------------------------------------------------- helpers
    def _recompute(self, track: TrackState):
        refs = frame_refs(self.dataset, track.scene_id)
        return recompute_track(track, refs, max(refs))

    def _frame_for_track(self, track: TrackState, frame_id: str):
        frame = self.dataset.frame(frame_id)
        if frame.scene_id != track.scene_id:
            raise ConflictError("CROSS_SCENE", "Frame belongs to another scene")
        return frame

    @staticmethod
    def _check_revision(track: TrackState, expected: int) -> None:
        if expected != track.revision:
            raise ConflictError("STALE_REVISION", "Track revision is stale",
                                current_revision=track.revision)

    @staticmethod
    def _frame_id(track: TrackState, index: int) -> str:
        for label in (*track.keyframes.values(), *track.generated.values()):
            if label.frame_index == index:
                return label.frame_id
        return str(index)

    @staticmethod
    def _frame_annotation(track: TrackState, label: Label) -> FrameAnnotation:
        return FrameAnnotation(
            id=_label_id(track.track_id, label),
            track_id=UUID(track.track_id), frame_id=label.frame_id, source=label.source,
            cuboid=_schema_cuboid(label.cuboid), review_status=label.review_status,
            revision=label.revision,
            source_frame_id=label.frame_id if label.source == "keyframe" else None)

    @staticmethod
    def _change(track_id: str, computed, index: int) -> PropagationChange:
        label = computed.generated[index]
        return PropagationChange(
            track_id=UUID(track_id), frame_id=label.frame_id, frame_index=index,
            source=label.source, revision=label.revision,
            action="created" if label.revision == 1 else "updated")
