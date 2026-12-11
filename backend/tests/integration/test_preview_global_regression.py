"""Regression test: Preview must return GLOBAL coordinates.

Original bug (PR #2 review P0): Preview.cuboid was mapped to target-LiDAR
frame but labelled coordinate_system='global', causing double-compensation
when the client applied global->LiDAR again.

This test uses a non-identity target pose (translation + rotation +
calibration) so global and LiDAR coordinates differ significantly.
After the fix, Preview must equal the anchor's global cuboid exactly.
"""
import numpy as np
from uuid import UUID
from fastapi.testclient import TestClient
from scipy.spatial.transform import Rotation

from app.domain.entities.cuboid import Cuboid as DomainCuboid
from app.domain.geometry.transforms import to_wxyz, transform_matrix, inverse_transform
from app.domain.propagation.engine import Label, TrackState
from app.main import create_app
from app.services.annotation_service import get_annotation_store
from app.services.dataset_service import get_dataset
from app.infrastructure.repositories.memory import InMemoryAnnotationStore
from app.schemas.dataset import FrameDetail, FrameSummary, Pose, CameraSample

WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
TRACK = "cccccccc-0000-4000-8000-000000000099"
SCENE = "test-scene"

# Anchor: global center (20, 0, 0), yaw 30 degrees
ANCHOR_CENTER = (20.0, 3.0, 1.0)
ANCHOR_YAW = np.radians(30)
ANCHOR_Q = to_wxyz(Rotation.from_euler("z", ANCHOR_YAW))
ANCHOR = DomainCuboid(ANCHOR_CENTER, (4.0, 2.0, 1.5), ANCHOR_Q)

class RotatedDataset:
    """Scene with 2 frames: F0 identity-ish, F1 with strong ego motion + calibration."""
    scene_id = SCENE

    def scenes(self):
        from app.schemas.dataset import Scene
        return [Scene(id=SCENE, name="rot test", frame_count=2)]

    def frames(self, scene_id):
        return [FrameSummary(id="f0", scene_id=SCENE, frame_index=0, timestamp_us=0),
                FrameSummary(id="f1", scene_id=SCENE, frame_index=1, timestamp_us=500_000)]

    def frame(self, frame_id):
        if frame_id == "f0":
            return FrameDetail(id="f0", scene_id=SCENE, frame_index=0, timestamp_us=0,
                               lidar_sample_data_id="lidar-f0",
                               global_from_ego=Pose(translation=(0,0,0), rotation_wxyz=(1,0,0,0)),
                               ego_from_lidar=Pose(translation=(0,0,1.5), rotation_wxyz=(1,0,0,0)),
                               pointcloud_url="/api/v1/frames/f0/pointcloud", cameras=[])
        # F1: ego moved (5,2,0) rotated 90deg about Z; lidar offset (1,0,1.5) rotated 45deg
        f1_ego = Pose(translation=(5,2,0), rotation_wxyz=to_wxyz(Rotation.from_euler("z", np.pi/2)))
        f1_cal = Pose(translation=(1,0,1.5), rotation_wxyz=to_wxyz(Rotation.from_euler("z", np.pi/4)))
        return FrameDetail(id="f1", scene_id=SCENE, frame_index=1, timestamp_us=500_000,
                           lidar_sample_data_id="lidar-f1",
                           global_from_ego=f1_ego, ego_from_lidar=f1_cal,
                           pointcloud_url="/api/v1/frames/f1/pointcloud", cameras=[])

    def pointcloud(self, frame_id): return b""
    def camera_image(self, frame_id, channel): raise KeyError(channel)


def _client_and_store():
    dataset = RotatedDataset()
    anchor_label = Label(0, "f0", 0, ANCHOR, "keyframe")
    track = TrackState(TRACK, WS, SCENE, 0, None, 1, {0: anchor_label}, {})
    store = InMemoryAnnotationStore([track])
    app = create_app()
    app.dependency_overrides[get_dataset] = lambda: dataset
    app.dependency_overrides[get_annotation_store] = lambda: store
    return TestClient(app, raise_server_exceptions=False), store, dataset


def test_preview_returns_global_not_lidar():
    c, store, dataset = _client_and_store()
    r = c.get(f"/api/v1/workspaces/{WS}/frames/f1/annotations")
    assert r.status_code == 200, r.text
    data = r.json()
    preview = next(i for i in data if i["source"] == "preview")
    center = np.array(preview["cuboid"]["center"])
    q = np.array(preview["cuboid"]["orientation_wxyz"])
    cs = preview["cuboid"]["coordinate_system"]

    # EXP1: must be labelled global (schema only allows global)
    assert cs == "global"

    # EXP2: center must equal anchor GLOBAL center (20,3,1) exactly.
    # The old bug returned lidar-frame: inv(G_from_L(F1)) @ (20,3,1) != (20,3,1)
    np.testing.assert_allclose(center, ANCHOR_CENTER, atol=1e-9)

    # EXP3: orientation must equal anchor global orientation (yaw 30deg).
    # Old bug: R = inv(G_from_L) @ R_anchor != R_anchor
    got = Rotation.from_quat([q[1], q[2], q[3], q[0]])
    want = Rotation.from_quat([ANCHOR_Q[1], ANCHOR_Q[2], ANCHOR_Q[3], ANCHOR_Q[0]])
    assert abs((got.inv() * want).magnitude()) < 1e-9

    # EXP4 (discriminating power): compute what the OLD bug would return and
    # assert it differs from global by a lot (non-identity translation+rotation).
    f1 = dataset.frame("f1")
    def mat(p): return transform_matrix(tuple(p.translation), tuple(p.rotation_wxyz))
    g_from_l = mat(f1.global_from_ego) @ mat(f1.ego_from_lidar)
    lidar_center = inverse_transform(g_from_l)[:3,:3] @ np.array(ANCHOR_CENTER) + inverse_transform(g_from_l)[:3,3]
    dist = float(np.linalg.norm(lidar_center - np.array(ANCHOR_CENTER)))
    print(f"old-bug LiDAR center would be {lidar_center}, distance from global = {dist:.3f} m")
    assert dist > 5.0, "test setup must discriminate global vs LiDAR strongly"

    # EXP5: confirm-at-preview-pose round trip.
    # User sees Preview at F1; presses Set Keyframe sending the SAME global
    # cuboid. After confirm, GET must return keyframe with identical center/q
    # (identity preserved, no double-transform drift).
    payload = {"cuboid": {"coordinate_system": "global",
                          "center": list(center), "size_lwh": list(preview["cuboid"]["size_lwh"]),
                          "orientation_wxyz": list(q)},
               "expected_track_revision": 1}
    put = c.put(f"/api/v1/tracks/{TRACK}/keyframes/f1", json=payload)
    assert put.status_code == 200, put.text
    data2 = c.get(f"/api/v1/workspaces/{WS}/frames/f1/annotations").json()
    kf = next(i for i in data2 if i["source"] == "keyframe")
    np.testing.assert_allclose(kf["cuboid"]["center"], ANCHOR_CENTER, atol=1e-9)
    got2 = np.array(kf["cuboid"]["orientation_wxyz"])
    rot2 = Rotation.from_quat([got2[1], got2[2], got2[3], got2[0]])
    assert abs((rot2.inv() * want).magnitude()) < 1e-9
    print("PASS: Preview is global; confirm+reload preserves physical pose")
