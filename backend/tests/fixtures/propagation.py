"""Isolated T05 operator fixture on the existing demo scene (F0..F12).

Track A: confirmed anchors F2/F5, so interpolation F3-F4 and extrapolation F6-F8.
Track B: neighbouring track with F2/F5; it must never change.
"""
from uuid import UUID

from scipy.spatial.transform import Rotation

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import to_wxyz
from app.domain.propagation.engine import Label, TrackState, frame_refs, recompute_track
from app.infrastructure.datasets.demo_loader import DemoDataset
from app.infrastructure.repositories.memory import InMemoryAnnotationStore

WORKSPACE_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
TRACK_A = UUID("aaaaaaaa-0000-4000-8000-00000000000a")
TRACK_B = UUID("bbbbbbbb-0000-4000-8000-00000000000b")
SCENE_ID = "demo-scene"


def _cuboid(x: float) -> Cuboid:
    return Cuboid((x, 0.0, 0.0), (4.0, 2.0, 2.0), to_wxyz(Rotation.from_euler("z", 0)))


def _label(index: int, x: float) -> Label:
    return Label(index, f"demo-{index:03}", index * 500_000, _cuboid(x), "keyframe")


def _with_generated(track: TrackState, dataset: DemoDataset) -> TrackState:
    refs = frame_refs(dataset, track.scene_id)
    computed = recompute_track(track, refs, max(refs))
    return TrackState(track.track_id, track.workspace_id, track.scene_id,
                      track.start_frame, track.end_frame, track.revision,
                      track.keyframes, computed.generated)


def build_operator_fixture():
    dataset = DemoDataset()
    a = TrackState(str(TRACK_A), str(WORKSPACE_ID), SCENE_ID, 2, None, 1,
                   {2: _label(2, 0.0), 5: _label(5, 3.0)}, {})
    b = TrackState(str(TRACK_B), str(WORKSPACE_ID), SCENE_ID, 2, None, 1,
                   {2: _label(2, 10.0), 5: _label(5, 13.0)}, {})
    store = InMemoryAnnotationStore([_with_generated(a, dataset), _with_generated(b, dataset)])
    # Warnings attached to F6/F7 must become obsolete when those labels change/retract.
    store.seed_warning(str(TRACK_A), 6)
    store.seed_warning(str(TRACK_A), 7)
    store.seed_warning(str(TRACK_A), 8)
    return dataset, store


def corrected_f4():
    return _cuboid(2.5)
