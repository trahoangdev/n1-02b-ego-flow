from fastapi.testclient import TestClient

from app.infrastructure.datasets.demo_loader import DemoDataset
from app.main import create_app
from app.services.dataset_service import get_dataset


def client():
    app = create_app()
    app.dependency_overrides[get_dataset] = DemoDataset
    return TestClient(app)


def test_preview_three_tracks_one_frame():
    c = client()
    wid = "11111111-1111-4111-8111-111111111111"
    data = c.get(f"/api/v1/workspaces/{wid}/frames/demo-004/annotations").json()
    assert len(data) == 2
    sources = {item["track_id"]: item["source"] for item in data}
    assert sources["11111111-1111-4111-8111-111111111111"] == "keyframe"
    assert sources["22222222-2222-4222-8222-222222222222"] == "preview"
    # ended track is excluded
    assert "33333333-3333-4333-8333-333333333333" not in sources
    preview = next(item for item in data if item["source"] == "preview")
    assert preview["source_frame_id"] == "demo-000"
    assert preview["target_frame_id"] == "demo-004"
    # demo-004: ego x = 4 * 0.8 = 3.2, LiDAR is 1.5 m above ego origin.
    # global x=20 minus 3.2 -> 16.8; z=0 minus 1.5 -> -1.5; no rotation.
    assert preview["cuboid"]["center"] == [16.8, 0.0, -1.5]
    assert preview["cuboid"]["orientation_wxyz"] == [1.0, 0.0, 0.0, 0.0]


def test_repeated_preview_leaves_confirmed_annotations_intact():
    c = client()
    wid = "11111111-1111-4111-8111-111111111111"
    first = c.get(f"/api/v1/workspaces/{wid}/frames/demo-004/annotations").json()
    second = c.get(f"/api/v1/workspaces/{wid}/frames/demo-004/annotations").json()
    assert first == second
    existing = next(item for item in first if item["source"] == "keyframe")
    assert existing["id"] == "11111111-1111-4111-8111-111111111111"
    assert existing["revision"] == second[0]["revision"]