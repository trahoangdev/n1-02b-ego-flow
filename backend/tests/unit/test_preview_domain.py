import json
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import (
    global_from_lidar,
    inverse_transform,
    rotation_wxyz,
    to_wxyz,
    transform_matrix,
)
from app.domain.propagation.preview import is_eligible, latest_keyframe_index, preview_cuboid

FIX = json.loads((Path(__file__).resolve().parents[3] / "contracts/fixtures/geometry.json").read_text())


def test_is_eligible_and_latest_keyframe():
    assert is_eligible(0, None, 4) is True
    assert is_eligible(0, 2, 4) is False
    assert is_eligible(3, None, 2) is False
    assert latest_keyframe_index([0, 4], 3) == 0
    assert latest_keyframe_index([0, 4], 5) == 4
    assert latest_keyframe_index([3], 2) is None


def test_preview_ego_motion_fixture():
    f = FIX["ego_translation"]
    def mat(p):
        return transform_matrix(p["translation"], p["rotation_wxyz"])
    dst = global_from_lidar(mat(f["target_global_from_ego"]), mat(f["ego_from_lidar"]))
    box = Cuboid(tuple(f["source_center"]), (4, 2, 2), to_wxyz(Rotation.from_euler("z", 0)))
    # source lidar -> target lidar transform is dst^-1 @ src; preview maps global anchor using target only.
    # For the documented stationary case the global anchor equals the source lidar position.
    result = preview_cuboid(box, dst)
    np.testing.assert_allclose(result.center, f["expected_target_center"], atol=1e-8)


def test_preview_rotates_center_and_orientation_once():
    target_ego = transform_matrix((5, 0, 0), to_wxyz(Rotation.from_euler("z", np.pi / 2)))
    ego_lidar = transform_matrix((1, 0, 0), to_wxyz(Rotation.from_euler("z", np.pi / 2)))
    target_g2l = global_from_lidar(target_ego, ego_lidar)
    box = Cuboid((20, 0, 0), (4, 2, 2), to_wxyz(Rotation.from_euler("z", np.pi / 6)))
    out = preview_cuboid(box, target_g2l)
    np.testing.assert_allclose(
        out.center, inverse_transform(target_g2l)[:3, :3] @ np.array([20, 0, 0])
        + inverse_transform(target_g2l)[:3, 3], atol=1e-8)
    expected = inverse_transform(target_g2l)[:3, :3] @ rotation_wxyz(box.orientation_wxyz).as_matrix()
    np.testing.assert_allclose(rotation_wxyz(out.orientation_wxyz).as_matrix(), expected, atol=1e-8)