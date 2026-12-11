"""Offline CAM-01/02/04 comparison against nuScenes devkit and real camera images."""
import argparse
import csv
import json
import math
from pathlib import Path

import numpy as np
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.projection import (
    camera_from_global,
    cuboid_corners,
    project_cuboid,
    project_points,
)
from app.domain.geometry.transforms import transform_matrix
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset
from nuscenes.nuscenes import NuScenes
from nuscenes.utils.data_classes import LidarPointCloud
from nuscenes.utils.geometry_utils import BoxVisibility, view_points
from PIL import Image, ImageDraw

PIXEL_TOLERANCE = 0.0001
NEAR_M = 0.001
# Map EgoFlow's bottom-ring/top-ring ordering to devkit's front-face/back-face ordering.
DEVKIT_CORNER_ORDER = [6, 2, 3, 7, 5, 1, 0, 4]


def matrix(pose):
    return transform_matrix(pose.translation, pose.rotation_wxyz)


def validate_frame(dataset, devkit, frame, output):
    source = devkit.get("sample", frame.id)["data"]
    assert frame.lidar_sample_data_id == source["LIDAR_TOP"]
    lidar = dataset.asset_path(frame.id, "LIDAR_TOP")
    points = np.frombuffer(dataset.pointcloud(frame.id), dtype="<f4").reshape(-1, 4)
    np.testing.assert_array_equal(points, LidarPointCloud.from_file(str(lidar)).points.T)
    montage = Image.new("RGB", (1260, 2 * 265), "#101923")
    caption = ImageDraw.Draw(montage)
    rows = []
    for i, camera in enumerate(frame.cameras):
        assert camera.available and camera.sample_data_id == source[camera.channel], camera.warning
        record = devkit.get("sample_data", camera.sample_data_id)
        assert camera.timestamp_us == record["timestamp"]
        ego = devkit.get("ego_pose", record["ego_pose_token"])
        assert tuple(ego["translation"]) == camera.global_from_ego.translation
        assert tuple(ego["rotation"]) == camera.global_from_ego.rotation_wxyz
        path, boxes, k = devkit.get_sample_data(camera.sample_data_id, box_vis_level=BoxVisibility.NONE)
        np.testing.assert_array_equal(camera.intrinsics, k)
        view = camera_from_global(matrix(camera.global_from_ego), matrix(camera.ego_from_camera))
        errors = []
        boundary_boxes = visible_boxes = 0
        with Image.open(path) as image:
            assert image.size == (camera.width, camera.height)
            image = image.convert("RGB")
        draw = ImageDraw.Draw(image)
        for reference in boxes:
            canonical = devkit.get_box(reference.token)
            w, length, h = canonical.wlh
            box = Cuboid(tuple(canonical.center), (length, w, h), tuple(canonical.orientation.elements))
            devkit_cam = reference.corners()[:, DEVKIT_CORNER_ORDER]
            positive = devkit_cam[2] >= NEAR_M
            pixels, valid = project_points(cuboid_corners(box), view, k, NEAR_M)
            np.testing.assert_array_equal(valid, positive)
            if positive.any():
                expected = view_points(devkit_cam[:, positive], k, normalize=True)[:2].T
                errors.extend(np.linalg.norm(pixels[valid] - expected, axis=1))
            segments = project_cuboid(box, view, k, camera.width, camera.height, NEAR_M)
            if not segments:
                continue
            visible_boxes += 1
            endpoints = np.concatenate(segments)
            boundary_boxes += int(((endpoints <= 1e-8) |
                                   (endpoints >= (camera.width - 1, camera.height - 1))).any())
            for segment in segments:
                draw.line([tuple(p) for p in segment], fill="#54f2d7", width=4)

        max_error = float(max(errors, default=0))
        assert errors and max_error <= PIXEL_TOLERANCE, (frame.frame_index, camera.channel, max_error)
        skew_ms = (camera.timestamp_us - frame.timestamp_us) / 1000
        x, y = 420 * (i % 3), 265 * (i // 3)
        image.thumbnail((414, 235), Image.Resampling.LANCZOS)
        montage.paste(image, (x + 3, y + 23))
        caption.text((x + 5, y + 6), f"{camera.channel}   dt={skew_ms:+.1f} ms   {visible_boxes} visible",
                     fill="#edf7fc")
        rows.append({
            "frame_index": frame.frame_index, "channel": camera.channel, "skew_ms": skew_ms,
            "lidar_points": len(points), "compared_corners": len(errors),
            "mean_error_px": float(np.mean(errors)), "max_error_px": max_error,
            "visible_boxes": visible_boxes, "boundary_boxes": boundary_boxes,
        })
    montage.save(output / f"frame-{frame.frame_index:02d}-offline.png")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--scene", default="scene-0103")
    parser.add_argument("--frames", type=int, nargs="+", default=[0, 39])
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    dataset = NuScenesDataset(args.root, "v1.0-mini")
    devkit = NuScenes(version=dataset.version, dataroot=str(args.root), verbose=False)
    scene = next(s for s in dataset.scenes() if s.name == args.scene)
    frames = dataset.frames(scene.id)
    if len(set(args.frames)) < 2 or min(args.frames) < 0 or max(args.frames) >= len(frames):
        parser.error("Select at least two distinct frame indices within the scene")
    args.output.mkdir(parents=True, exist_ok=True)
    details = [dataset.frame(frames[index].id) for index in args.frames]
    rows = [row for f in details for row in validate_frame(dataset, devkit, f, args.output)]
    q0, q1 = (details[i].global_from_ego.rotation_wxyz for i in (0, -1))
    rotation = math.degrees(2 * math.acos(min(1.0, abs(float(np.dot(q0, q1))))))
    with (args.output / "pixel-errors.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    report = {
        "scene": args.scene, "frames": args.frames,
        "compared_corners": sum(r["compared_corners"] for r in rows),
        "max_error_px": max(r["max_error_px"] for r in rows), "tolerance_px": PIXEL_TOLERANCE,
        "ego_rotation_degrees": rotation, "boundary_boxes": sum(r["boundary_boxes"] for r in rows),
        "skew_min_ms": min(r["skew_ms"] for r in rows), "skew_max_ms": max(r["skew_ms"] for r in rows),
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
