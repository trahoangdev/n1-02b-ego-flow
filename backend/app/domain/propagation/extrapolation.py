"""Reference constant velocity and shortest-arc angular velocity in global frame.
Caller must use plan_segments to bound frame range; this function cannot extend a track.
"""
import numpy as np
from scipy.spatial.transform import Rotation
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import rotation_wxyz, to_wxyz


def extrapolate(left: Cuboid, right: Cuboid, t0_us: int, t1_us: int, t_us: int) -> Cuboid:
    if not t0_us < t1_us < t_us:
        raise ValueError("Extrapolation requires increasing timestamps after the last anchor")
    ratio = (t_us - t1_us) / (t1_us - t0_us)
    center = np.asarray(right.center) + ratio * (np.asarray(right.center) - np.asarray(left.center))
    r0, r1 = rotation_wxyz(left.orientation_wxyz), rotation_wxyz(right.orientation_wxyz)
    relative = r1 * r0.inv()
    predicted = Rotation.from_rotvec(relative.as_rotvec() * ratio) * r1
    return Cuboid(tuple(center), right.size_lwh, to_wxyz(predicted))
