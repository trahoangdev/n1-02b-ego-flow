"""Offline one-track diagnostics. No target annotations passed to predict()."""

import argparse
import itertools
import json
from pathlib import Path

import numpy as np
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.projection import cuboid_corners
from app.domain.geometry.transforms import (
    inverse_transform,
    rotation_wxyz,
    to_wxyz,
    transform_cuboid,
    transform_matrix,
)
from app.domain.propagation.interpolation import interpolate
from app.domain.quality.point_in_box import count_points
from scipy.interpolate import CubicHermiteSpline
from scipy.spatial.transform import Rotation
from shapely.geometry import Polygon


def pose(s):
    return transform_matrix(s["translation"], s["rotation"])


def euler_lerp(a, b, u):
    x, y = [rotation_wxyz(box.orientation_wxyz).as_euler("xyz") for box in (a, b)]
    return to_wxyz(
        Rotation.from_euler("xyz", x + u * ((y - x + np.pi) % (2 * np.pi) - np.pi))
    )


def predict(anchors, t, poses, mode):
    keys = sorted(anchors)
    if len(keys) < 2 or np.any(np.diff(t) <= 0) or mode not in ("A", "B", "C", "D"):
        raise ValueError("Need ordered timestamps, two anchors and a known method")
    local = mode == "A"
    boxes = {
        i: transform_cuboid(inverse_transform(poses[i]), b) if local else b
        for i, b in anchors.items()
    }
    if mode == "D":
        times = (t - t[0]) * 1e-6
        xyz = np.array([boxes[i].center for i in keys])
        velocity = np.gradient(xyz, times[keys], axis=0)
        spline = CubicHermiteSpline(times[keys], xyz, velocity)
    result = {}
    for lft, right in itertools.pairwise(keys):
        a, b = boxes[lft], boxes[right]
        for i in range(lft + 1, right):
            box = interpolate(a, b, t[lft], t[right], t[i])
            if mode in ("A", "B"):
                u = (t[i] - t[lft]) / (t[right] - t[lft])
                box = Cuboid(box.center, box.size_lwh, euler_lerp(a, b, u))
            elif mode == "D":
                box = Cuboid(
                    tuple(spline(times[i])), box.size_lwh, box.orientation_wxyz
                )
            result[i] = transform_cuboid(poses[i], box) if local else box
    return result


def score(a, b):
    x, y = [Polygon(cuboid_corners(box)[:4, :2]) for box in (a, b)]
    rot = rotation_wxyz(a.orientation_wxyz).inv()
    delta = rot.apply(np.subtract(b.center, a.center))
    yaw = (rot * rotation_wxyz(b.orientation_wxyz)).as_euler("xyz", degrees=True)[2]
    return {
        "iou": x.intersection(y).area / x.union(y).area,
        "error": float(np.linalg.norm(delta)),
        "angle": abs(float(yaw)),
    }


def evaluate(root):
    path = root / "scenes/scene-0916"
    frames = json.loads((path / "manifest.json").read_text())["frames"]
    rows = json.loads((root / "benchmark_reference/scene-0916.json").read_text())[
        "annotations"
    ]
    bus = [a for a in rows if a["category"].startswith("vehicle.bus")]
    if (
        len({a["instance_token"] for a in bus}) != 1
        or len(bus) != len(frames)
        or len(frames) != 41
    ):
        raise ValueError("Expected one bus in all 41 frames")
    truth = {}
    for a in bus:
        i = a["frame_index"]
        if i in truth or frames[i]["sample_token"] != a["sample_token"]:
            raise ValueError("Reference frame mismatch")
        truth[i] = Cuboid(
            a["translation_global"],
            np.array(a["size_wlh"])[[1, 0, 2]],
            a["rotation_wxyz_global"],
        )
    scans = [f["sensors"]["LIDAR_TOP"] for f in frames]
    times = np.array([s["timestamp_us"] for s in scans])
    poses = [pose(s["ego_pose"]) @ pose(s["calibrated_sensor"]) for s in scans]
    cloud = []
    for s in scans:
        file = (path / s["filename"]).resolve()
        if not file.is_relative_to(path.resolve()):
            raise ValueError("Scan outside scene")
        cloud.append(np.fromfile(file, dtype="<f4").reshape(-1, 5)[:, :3])

    def points(i, b):
        return count_points(cloud[i], transform_cuboid(inverse_transform(poses[i]), b))

    base = [0, 10, 20, 30, 40]
    output = {}
    for name, keys in [
        ("base", base),
        ("extra", sorted(base + [5, 8])),
        ("regular", list(range(0, 41, 5))),
    ]:
        anchors = {i: truth[i] for i in keys}
        output[name] = {}
        for mode in "ABCD":
            pred = predict(anchors, times, poses, mode)
            counts = [
                points(i, (anchors if i in anchors else pred)[i]) for i in range(41)
            ]
            stats = []
            for i, n in enumerate(counts):
                row = {"points": n}
                if i in pred:
                    lft = max(k for k in keys if k < i)
                    right = min(k for k in keys if k > i)
                    reference = (counts[lft] + counts[right]) / 2
                    row.update(
                        score(truth[i], pred[i]),
                        warning=n < 10 or n < reference * 0.5,
                        reference=reference,
                    )
                stats.append(row)
            output[name][mode] = stats
            print(
                name,
                mode,
                len(pred),
                *[
                    round(np.mean([stats[i][k] for i in pred]), 5)
                    for k in ("iou", "error", "angle")
                ],
                sum(s.get("warning", False) for s in stats),
            )
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(evaluate(args.root), allow_nan=False))
