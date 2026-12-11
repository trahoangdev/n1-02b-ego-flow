"""Pure reference implementation: global center/LWH lerp + shortest-path SLERP."""
import numpy as np
from scipy.spatial.transform import Rotation, Slerp
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import rotation_wxyz, to_wxyz


def interpolate(left: Cuboid, right: Cuboid, t0_us: int, t1_us: int, t_us: int) -> Cuboid:
    if not t0_us < t1_us or not t0_us <= t_us <= t1_us:
        raise ValueError("Timestamp must lie between distinct ordered keyframes")
    alpha = (t_us - t0_us) / (t1_us - t0_us)
    center = (1 - alpha) * np.asarray(left.center) + alpha * np.asarray(right.center)
    size = (1 - alpha) * np.asarray(left.size_lwh) + alpha * np.asarray(right.size_lwh)
    rotations = Rotation.from_quat([rotation_wxyz(left.orientation_wxyz).as_quat(),
                                    rotation_wxyz(right.orientation_wxyz).as_quat()])
    orient = Slerp([0, 1], rotations)(alpha)
    return Cuboid(tuple(center), tuple(size), to_wxyz(orient))
