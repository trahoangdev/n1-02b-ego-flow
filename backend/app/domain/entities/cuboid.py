from dataclasses import dataclass
import numpy as np


@dataclass(frozen=True)
class Cuboid:
    """Geometry only. Center and orientation must use the same declared frame."""
    center: tuple[float, float, float]
    size_lwh: tuple[float, float, float]
    orientation_wxyz: tuple[float, float, float, float]

    def __post_init__(self):
        c, s, q = map(lambda v: np.asarray(v, dtype=float),
                      (self.center, self.size_lwh, self.orientation_wxyz))
        if c.shape != (3,) or s.shape != (3,) or q.shape != (4,):
            raise ValueError("Invalid cuboid shape")
        if not all(np.isfinite(v).all() for v in (c, s, q)) or np.any(s <= 0):
            raise ValueError("Invalid cuboid values")
        if not np.isclose(np.linalg.norm(q), 1, atol=1e-6, rtol=0):
            raise ValueError("Expected unit quaternion wxyz")
