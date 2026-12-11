import numpy as np
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import rotation_wxyz


def count_points(points, cuboid: Cuboid, epsilon_m: float = 1e-6) -> int:
    """XYZ and cuboid must be in same coordinate frame. Includes boundary points."""
    p = np.asarray(points, dtype=float)
    if p.ndim != 2 or p.shape[1] != 3 or epsilon_m < 0:
        raise ValueError("Expected Nx3 XYZ and non-negative tolerance")
    local = rotation_wxyz(cuboid.orientation_wxyz).inv().apply(p - cuboid.center)
    return int(np.count_nonzero(np.all(np.abs(local) <= np.asarray(cuboid.size_lwh) / 2 + epsilon_m, axis=1)))
