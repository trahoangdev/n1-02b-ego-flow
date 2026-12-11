"""Column-vector convention: T_A_from_B maps B -> A."""
import numpy as np
from scipy.spatial.transform import Rotation
from app.domain.entities.cuboid import Cuboid


def rotation_wxyz(q):
    q = np.asarray(q, dtype=float)
    if q.shape != (4,) or not np.isfinite(q).all() or not np.isclose(np.linalg.norm(q), 1, atol=1e-6, rtol=0):
        raise ValueError("Expected a finite unit quaternion wxyz")
    return Rotation.from_quat(q[[1, 2, 3, 0]])


def to_wxyz(rotation):
    q = rotation.as_quat()
    return tuple(float(x) for x in q[[3, 0, 1, 2]])


def transform_matrix(translation, rotation):
    t = np.asarray(translation, dtype=float)
    if t.shape != (3,) or not np.isfinite(t).all():
        raise ValueError("Invalid translation")
    result = np.eye(4)
    result[:3, :3] = rotation_wxyz(rotation).as_matrix()
    result[:3, 3] = t
    return result


def inverse_transform(t):
    r, p = t[:3, :3], t[:3, 3]
    result = np.eye(4)
    result[:3, :3] = r.T
    result[:3, 3] = -r.T @ p
    return result


def transform_points(t, points):
    return np.asarray(points, dtype=float) @ t[:3, :3].T + t[:3, 3]


def transform_cuboid(t, box: Cuboid):
    center = transform_points(t, box.center)
    orientation = Rotation.from_matrix(t[:3, :3]) * rotation_wxyz(box.orientation_wxyz)
    return Cuboid(tuple(center), box.size_lwh, to_wxyz(orientation))


def global_from_lidar(global_from_ego, ego_from_lidar):
    return global_from_ego @ ego_from_lidar


def lidar_target_from_source(global_from_source, global_from_target):
    return inverse_transform(global_from_target) @ global_from_source
