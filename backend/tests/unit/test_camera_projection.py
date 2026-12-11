import json
from pathlib import Path

import numpy as np
import pytest

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.projection import camera_from_global, project_cuboid
from app.domain.geometry.transforms import transform_cuboid, transform_matrix

FIX = json.loads((Path(__file__).resolve().parents[3] / "contracts/fixtures/camera_projection.json").read_text())


@pytest.mark.parametrize("case", FIX["cases"], ids=lambda case: case["name"])
def test_shared_camera_fixture(case):
    poses = [FIX["global_from_ego"], FIX["ego_from_camera"]]
    ego, camera = [transform_matrix(p["translation"], p["rotation_wxyz"]) for p in poses]
    local = Cuboid(tuple(case["camera_center"]), tuple(case["size_lwh"]), (1, 0, 0, 0))
    box = transform_cuboid(ego @ camera, local)
    segments = project_cuboid(box, camera_from_global(ego, camera),
                              FIX["intrinsics"], FIX["width"], FIX["height"], FIX["near_m"])
    if "edge_count" in case:
        assert len(segments) == case["edge_count"]
    if segments:
        points = np.concatenate(segments)
        assert np.isfinite(points).all() and (points >= 0).all()
        assert (points <= (FIX["width"] - 1, FIX["height"] - 1)).all()
    if "first_edge" in case:
        np.testing.assert_allclose(segments[0], case["first_edge"], atol=FIX["pixel_tolerance"], rtol=0)
    if case.get("requires_boundary"):
        assert segments and (np.isclose(points, (FIX["width"] - 1, FIX["height"] - 1),
                                        atol=FIX["pixel_tolerance"], rtol=0) | (points == 0)).any()
