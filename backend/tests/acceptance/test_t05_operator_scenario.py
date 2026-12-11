"""T05 operator scenario, exercised through the real FastAPI routes."""
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.annotation_service import get_annotation_store
from app.services.dataset_service import get_dataset
from tests.fixtures.propagation import TRACK_A, TRACK_B, WORKSPACE_ID, build_operator_fixture

API = "/api/v1"
CUBOID = {"center": [2.5, 0.0, 0.0], "size_lwh": [4.0, 2.0, 2.0],
          "orientation_wxyz": [1.0, 0.0, 0.0, 0.0]}


def _client(dataset, store):
    app = create_app()
    app.dependency_overrides[get_dataset] = lambda: dataset
    app.dependency_overrides[get_annotation_store] = lambda: store
    return TestClient(app)


def _items(client, frame_id):
    response = client.get(f"{API}/workspaces/{WORKSPACE_ID}/frames/{frame_id}/annotations")
    assert response.status_code == 200, response.text
    return response.json()


def _item(client, frame_id, track_id):
    return next((i for i in _items(client, frame_id) if i["track_id"] == str(track_id)), None)


def _show(label, client):
    print(f"\n{label}")
    for index in (2, 3, 4, 5, 6, 7, 8):
        item = _item(client, f"demo-{index:03}", TRACK_A)
        if item is None:
            print(f"  F{index} track=A source=none revision=-")
        else:
            print(f"  F{index} track=A source={item['source']} revision={item.get('revision')} "
                  f"center={item['cuboid']['center']}")


def test_operator_scenario():
    dataset, store = build_operator_fixture()
    client = _client(dataset, store)

    # Before: F2/F5 anchors produce interpolation at F3-F4 and extrapolation F6-F8.
    assert _item(client, "demo-003", TRACK_A)["source"] == "interpolated"
    assert _item(client, "demo-004", TRACK_A)["source"] == "interpolated"
    assert _item(client, "demo-006", TRACK_A)["source"] == "extrapolated"
    assert _item(client, "demo-008", TRACK_A)["source"] == "extrapolated"
    before = _item(client, "demo-006", TRACK_A)
    assert before["revision"] == 1
    neighbour_before = _item(client, "demo-004", TRACK_B)
    _show("BEFORE confirm", client)

    # Correct F4 and confirm it as a keyframe.
    response = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-004",
                          json={"cuboid": CUBOID, "expected_track_revision": 1})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["track_revision"] == 2
    assert {c["frame_index"] for c in result["changed"]} >= {3, 4, 6}
    assert result["retracted"] == ["demo-007", "demo-008"]
    assert result["qc_obsoleted"] == 3
    assert store.active_warnings(str(TRACK_A)) == set()

    # F3 now uses F2/F4; F6 is recomputed from F4/F5; F7-F8 are withdrawn.
    f3 = _item(client, "demo-003", TRACK_A)
    f4 = _item(client, "demo-004", TRACK_A)
    f6 = _item(client, "demo-006", TRACK_A)
    f7 = _item(client, "demo-007", TRACK_A)
    f8 = _item(client, "demo-008", TRACK_A)
    assert f3["source"] == "interpolated" and f3["cuboid"]["center"][0] == 1.25
    assert f4["source"] == "keyframe" and f4["cuboid"]["center"][0] == 2.5
    assert f6["source"] == "extrapolated" and f6["cuboid"]["center"][0] == 3.5
    assert f6["revision"] == 2
    assert f7["source"] == "preview" and f7["source_frame_id"] == "demo-005"
    assert f8["source"] == "preview" and f8["source_frame_id"] == "demo-005"
    _show("AFTER confirm F4", client)

    # Confirmed anchors and the neighbour track are preserved.
    assert _item(client, "demo-002", TRACK_A)["revision"] == 1
    assert _item(client, "demo-005", TRACK_A)["revision"] == 1
    assert _item(client, "demo-004", TRACK_B) == neighbour_before

    # Repeated processing with the current revision is idempotent.
    repeat = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-004",
                        json={"cuboid": CUBOID, "expected_track_revision": 2})
    assert repeat.status_code == 200
    assert repeat.json()["action"] == "unchanged"
    assert repeat.json()["track_revision"] == 2

    # Stale revision is rejected without writing.
    stale = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-004",
                       json={"cuboid": CUBOID, "expected_track_revision": 1})
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "STALE_REVISION"
    assert _item(client, "demo-004", TRACK_A)["source"] == "keyframe"

    # Removing F4 restores F2/F5 interpolation and F6-F8 extrapolation.
    removed = client.delete(f"{API}/tracks/{TRACK_A}/keyframes/demo-004",
                            params={"expected_track_revision": 2})
    assert removed.status_code == 200, removed.text
    assert removed.json()["track_revision"] == 3
    assert _item(client, "demo-004", TRACK_A)["source"] == "interpolated"
    assert _item(client, "demo-008", TRACK_A)["source"] == "extrapolated"
    _show("AFTER remove F4", client)

    # Explicit end-frame reduction retracts generated labels outside the new range.
    shortened = client.patch(f"{API}/tracks/{TRACK_A}",
                             json={"end_frame": 6, "expected_track_revision": 3})
    assert shortened.status_code == 200, shortened.text
    assert shortened.json()["track_revision"] == 4
    assert shortened.json()["retracted"] == ["demo-007", "demo-008"]
    assert _item(client, "demo-007", TRACK_A) is None
    assert _item(client, "demo-008", TRACK_A) is None

    # A confirmed keyframe after the new end is a conflict, not an auto-delete.
    conflict = client.patch(f"{API}/tracks/{TRACK_B}",
                            json={"end_frame": 4, "expected_track_revision": 1})
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "KEYFRAME_AFTER_END"
    assert _item(client, "demo-005", TRACK_B)["source"] == "keyframe"

    # Down to one anchor: all generated labels are retracted, last anchor is protected.
    one = client.delete(f"{API}/tracks/{TRACK_A}/keyframes/demo-005",
                        params={"expected_track_revision": 4})
    assert one.status_code == 200, one.text
    assert one.json()["track_revision"] == 5
    assert {c["frame_index"] for c in one.json()["changed"]} == set()
    assert set(one.json()["retracted"]) == {"demo-003", "demo-004", "demo-006"}
    assert _item(client, "demo-003", TRACK_A)["source"] == "preview"
    last = client.delete(f"{API}/tracks/{TRACK_A}/keyframes/demo-002",
                         params={"expected_track_revision": 5})
    assert last.status_code == 409
    assert last.json()["detail"]["code"] == "LAST_KEYFRAME"
    _show("AFTER remove F5 (one anchor)", client)


def test_edit_existing_keyframe_and_remove_first_anchor():
    dataset, store = build_operator_fixture()
    client = _client(dataset, store)

    edited = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-002",
                        json={"cuboid": {"center": [0.5, 0.0, 0.0], "size_lwh": [4.0, 2.0, 2.0],
                                        "orientation_wxyz": [1.0, 0.0, 0.0, 0.0]},
                              "expected_track_revision": 1})
    assert edited.status_code == 200, edited.text
    assert edited.json()["action"] == "updated"
    assert edited.json()["track_revision"] == 2
    f2 = _item(client, "demo-002", TRACK_A)
    assert f2["source"] == "keyframe" and f2["revision"] == 2
    assert _item(client, "demo-005", TRACK_A)["revision"] == 1

    repeat = client.put(f"{API}/tracks/{TRACK_A}/keyframes/demo-002",
                        json={"cuboid": {"center": [0.5, 0.0, 0.0], "size_lwh": [4.0, 2.0, 2.0],
                                        "orientation_wxyz": [1.0, 0.0, 0.0, 0.0]},
                              "expected_track_revision": 2})
    assert repeat.status_code == 200 and repeat.json()["action"] == "unchanged"

    # Removing the first anchor advances start_frame and retracts labels before it.
    removed = client.delete(f"{API}/tracks/{TRACK_A}/keyframes/demo-002",
                            params={"expected_track_revision": 2})
    assert removed.status_code == 200, removed.text
    assert removed.json()["track_revision"] == 3
    assert set(removed.json()["retracted"]) == {
        "demo-003", "demo-004", "demo-006", "demo-007", "demo-008"}
    assert _item(client, "demo-003", TRACK_A) is None
    assert _item(client, "demo-006", TRACK_A)["source"] == "preview"
