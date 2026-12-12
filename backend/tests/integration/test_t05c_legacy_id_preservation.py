"""Regression test for T05c: confirm keyframe preserves label_id for legacy records."""
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.annotation_service import get_annotation_store
from app.services.dataset_service import get_dataset
from tests.fixtures.propagation import TRACK_A, TRACK_B, WORKSPACE_ID, build_operator_fixture

API = "/api/v1"


def test_confirm_legacy_keyframe_preserves_id():
    """Verify that editing a keyframe with label_id=None preserves the deterministic id."""
    dataset, store = build_operator_fixture()
    app = create_app()
    app.dependency_overrides[get_dataset] = lambda: dataset
    app.dependency_overrides[get_annotation_store] = lambda: store
    client = TestClient(app)

    # 1. Read F2 (keyframe in fixture with label_id=None)
    resp = client.get(f"{API}/workspaces/{WORKSPACE_ID}/frames/demo-002/annotations")
    assert resp.status_code == 200
    f2_before = next(a for a in resp.json() if a["track_id"] == str(TRACK_A))
    id_before = f2_before["id"]
    assert id_before is not None

    # 2. Edit F2 with a new center
    cuboid = {"center": [0.5, 0.0, 0.0], "size_lwh": [4.0, 2.0, 2.0],
              "orientation_wxyz": [1.0, 0.0, 0.0, 0.0]}
    edited = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-002",
                        json={"cuboid": cuboid, "expected_track_revision": 1})
    assert edited.status_code == 200
    assert edited.json()["action"] == "updated"

    # 3. Read F2 again and verify the ID is preserved
    resp = client.get(f"{API}/workspaces/{WORKSPACE_ID}/frames/demo-002/annotations")
    assert resp.status_code == 200
    f2_after = next(a for a in resp.json() if a["track_id"] == str(TRACK_A))
    id_after = f2_after["id"]

    assert id_after == id_before, f"ID changed from {id_before} to {id_after}"
    assert f2_after["cuboid"]["center"] == [0.5, 0.0, 0.0]
    assert f2_after["revision"] == 2

    # 4. Control check: track B unchanged
    tb_after = next(a for a in resp.json() if a["track_id"] == str(TRACK_B))
    assert tb_after["cuboid"]["center"] == [10.0, 0.0, 0.0]
