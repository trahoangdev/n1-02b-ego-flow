from uuid import UUID

from fastapi.testclient import TestClient
from scipy.spatial.transform import Rotation

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import to_wxyz
from app.domain.propagation.engine import Label, TrackState
from app.infrastructure.datasets.demo_loader import DemoDataset
from app.infrastructure.repositories.memory import InMemoryAnnotationStore
from app.main import create_app
from app.services.annotation_service import get_annotation_store
from app.services.dataset_service import get_dataset

WORKSPACE_ID = "11111111-1111-4111-8111-111111111111"


def _cuboid(center=(20.0, 0.0, 0.0)):
    return Cuboid(center, (4.0, 2.0, 2.0), to_wxyz(Rotation.from_euler("z", 0)))


def _track(track_id, start, end, index, existing=None):
    keyframes = {0: Label(0, "demo-000", 0, _cuboid(), "keyframe")}
    return TrackState(track_id, WORKSPACE_ID, "demo-scene", start, end, 1,
                      keyframes, existing or {})


def client():
    app = create_app()
    store = InMemoryAnnotationStore([
        _track("11111111-1111-4111-8111-111111111111", 0, None, 0,
               {4: Label(4, "demo-004", 2_000_000, _cuboid(), "keyframe")}),
        _track("22222222-2222-4222-8222-222222222222", 0, None, 0),
        _track("33333333-3333-4333-8333-333333333333", 0, 2, 0),
    ])
    # The existing F4 keyframe of track 1 lives in generated in the fixture
    # above for brevity; move it to keyframes where it belongs.
    t1 = store.get_track("11111111-1111-4111-8111-111111111111")
    store.save_track(TrackState(t1.track_id, t1.workspace_id, t1.scene_id,
                                 t1.start_frame, t1.end_frame, t1.revision,
                                 {**t1.keyframes, **t1.generated}, {}))
    app.dependency_overrides[get_dataset] = lambda: DemoDataset()
    app.dependency_overrides[get_annotation_store] = lambda: store
    return TestClient(app)


def test_preview_three_tracks_one_frame():
    c = client()
    data = c.get(f"/api/v1/workspaces/{WORKSPACE_ID}/frames/demo-004/annotations").json()
    assert len(data) == 2
    sources = {item["track_id"]: item["source"] for item in data}
    assert sources["11111111-1111-4111-8111-111111111111"] == "keyframe"
    assert sources["22222222-2222-4222-8222-222222222222"] == "preview"
    # ended track is excluded
    assert "33333333-3333-4333-8333-333333333333" not in sources
    preview = next(item for item in data if item["source"] == "preview")
    assert preview["source_frame_id"] == "demo-000"
    assert preview["target_frame_id"] == "demo-004"
    # Preview returns the anchor in its stored global frame: center (20,0,0).
    # The client maps global -> target LiDAR/camera exactly once for display.
    assert preview["cuboid"]["coordinate_system"] == "global"
    assert preview["cuboid"]["center"] == [20.0, 0.0, 0.0]
    assert preview["cuboid"]["orientation_wxyz"] == [1.0, 0.0, 0.0, 0.0]


def test_repeated_preview_leaves_confirmed_annotations_intact():
    c = client()
    first = c.get(f"/api/v1/workspaces/{WORKSPACE_ID}/frames/demo-004/annotations").json()
    second = c.get(f"/api/v1/workspaces/{WORKSPACE_ID}/frames/demo-004/annotations").json()
    assert first == second
    existing = next(item for item in first if item["source"] == "keyframe")
    assert existing["revision"] == 1


def test_frame_annotations_fail_closed_without_store():
    app = create_app()
    app.dependency_overrides[get_dataset] = lambda: DemoDataset()
    c = TestClient(app, raise_server_exceptions=False)
    r = c.get(f"/api/v1/workspaces/{WORKSPACE_ID}/frames/demo-004/annotations")
    assert r.status_code == 501
    assert r.json()["detail"]["code"] == "NOT_IMPLEMENTED"
