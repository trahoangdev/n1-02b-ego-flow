"""Reference camera projection and clipping in native image pixels."""
import numpy as np

from .transforms import inverse_transform, rotation_wxyz, transform_points

CORNERS = np.asarray([
    (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
    (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
])
EDGES = (
    (0, 1), (1, 2), (2, 3), (3, 0), (4, 5), (5, 6), (6, 7), (7, 4),
    (0, 4), (1, 5), (2, 6), (3, 7),
)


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


def cuboid_corners(box):
    return rotation_wxyz(box.orientation_wxyz).apply(CORNERS * (np.asarray(box.size_lwh) / 2)) + box.center


def _clip_pixels(a, b, width, height):
    low, high = 0.0, 1.0
    delta = b - a
    for position, step, limit in zip(a, delta, (width - 1, height - 1), strict=True):
        if step == 0:
            if not 0 <= position <= limit:
                return None
            continue
        t0, t1 = sorted((-position / step, (limit - position) / step))
        low, high = max(low, t0), min(high, t1)
        if low > high:
            return None
    return np.clip([a + low * delta, a + high * delta], 0, (width - 1, height - 1))


def project_cuboid(box, camera_from_global_matrix, intrinsics, width, height, near_m=1e-3):
    """Return the visible edge segments. Clip in 3D before dividing by depth."""
    k = np.asarray(intrinsics, dtype=float)
    if (width <= 0 or height <= 0 or not np.isfinite(near_m) or near_m <= 0
            or k.shape != (3, 3) or not np.isfinite(k).all()
            or min(k[0, 0], k[1, 1]) <= 0 or not np.allclose(k[2], [0, 0, 1], rtol=0, atol=1e-9)):
        raise ValueError("Invalid camera dimensions, near plane or intrinsics")

    corners = transform_points(camera_from_global_matrix, cuboid_corners(box))
    segments = []
    for i, j in EDGES:
        a, b = corners[i].copy(), corners[j].copy()
        if a[2] < near_m and b[2] < near_m:
            continue
        if a[2] < near_m:
            a += (b - a) * ((near_m - a[2]) / (b[2] - a[2]))
            a[2] = near_m
        elif b[2] < near_m:
            b += (a - b) * ((near_m - b[2]) / (a[2] - b[2]))
            b[2] = near_m
        uv = np.stack([a, b]) @ k.T
        clipped = _clip_pixels(*(uv[:, :2] / uv[:, 2:3]), width, height)
        if clipped is not None:
            segments.append(clipped)
    return segments
