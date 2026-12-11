"""Reference projection of points, NOT the full cuboid edge clipper (T04P)."""
import numpy as np
from .transforms import inverse_transform, transform_points


def camera_from_global(global_from_ego, ego_from_camera):
    return inverse_transform(global_from_ego @ ego_from_camera)


def project_points(global_points, camera_from_global_matrix, intrinsics, near_m=1e-3):
    if near_m <= 0:
        raise ValueError("Positive near plane required")
    camera = transform_points(camera_from_global_matrix, global_points)
    valid = np.isfinite(camera).all(axis=1) & (camera[:, 2] >= near_m)
    pixel = np.full((len(camera), 2), np.nan)
    homogeneous = camera[valid] @ np.asarray(intrinsics, dtype=float).T
    pixel[valid] = homogeneous[:, :2] / homogeneous[:, 2:3]
    return pixel, valid
