import numpy as np
import pytest
from run import Cuboid, predict, score, to_wxyz
from scipy.spatial.transform import Rotation


def box(x, yaw=0):
    return Cuboid(
        (x, 0, 0), (4, 2, 2), to_wxyz(Rotation.from_euler("z", yaw, degrees=True))
    )


def test_pose_compensation():
    poses = np.repeat(np.eye(4)[None], 3, axis=0)
    poses[1, 0, 3] = 4
    predictions = [
        predict({0: box(0), 2: box(0)}, np.arange(3), poses, m)[1] for m in "ABCD"
    ]
    assert score(predictions[0], box(0))["iou"] == 0
    assert all(score(b, box(0))["iou"] == 1 for b in predictions[1:])


def test_hermite_uses_confirmed_neighbors():
    t = np.arange(5) * 500000
    keys = {0: box(0), 2: box(2), 4: box(2)}
    p = predict(keys, t, None, "D")
    assert set(p) == {1, 3}
    assert p[1].center[0] == pytest.approx(1.125)
    assert p[3].center[0] > 2  # overshoot is possible when stopping


@pytest.mark.parametrize("method", list("ABCD"))
def test_timestamps_and_wrap(method):
    t = np.array([0, 250000, 1000000])
    poses = [np.eye(4)] * 3
    keys = {0: box(0, 179), 2: box(4, -179)}
    b = predict(keys, t, poses, method)[1]
    assert score(b, box(1, 179.5))["iou"] == pytest.approx(1)
    with pytest.raises(ValueError):
        predict(keys, t[::-1], poses, method)
