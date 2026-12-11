import { describe, expect, it } from 'vitest';
import fixture from '../../../contracts/fixtures/geometry.json';
import {
  buildCameraFrustumsInLidar,
  extractCuboidLocalPoints,
  fitLocalCuboidToEnclosedPoints,
  globalCuboidToLidar,
  lidarCuboidToGlobal,
  quatWxyzToYaw,
  rotationAngleDifferenceRad,
  setFrameYawPreservingTilt,
  snapLocalCuboidToGround,
  yawToQuatWxyz,
  type FramePoseContext,
} from '../../src/shared/geometry/transforms';
import { computePointCloudColors, decodePointCloud } from '../../src/shared/geometry/pointcloud';
import type { FrameDetail, Pose, QuatWxyz, Vec3 } from '../../src/shared/types/dataset';

describe('SE(3) Global <-> LiDAR transforms against shared fixture', () => {
  it('matches analytic ego translation fixture (stationary global object shifts -5m in target LiDAR)', () => {
    const f = fixture.ego_translation;
    const sourceFrame: FramePoseContext = {
      global_from_ego: f.source_global_from_ego as Pose,
      ego_from_lidar: f.ego_from_lidar as Pose,
    };
    const targetFrame: FramePoseContext = {
      global_from_ego: f.target_global_from_ego as Pose,
      ego_from_lidar: f.ego_from_lidar as Pose,
    };

    const globalBox = lidarCuboidToGlobal(
      {
        center: f.source_center as Vec3,
        size_lwh: [4, 2, 2],
        orientation_wxyz: [1, 0, 0, 0],
      },
      sourceFrame,
    );
    const targetLocal = globalCuboidToLidar(globalBox, targetFrame);

    targetLocal.center.forEach((actual, idx) => {
      expect(Math.abs(actual - f.expected_target_center[idx])).toBeLessThan(1e-8);
    });
    expect(rotationAngleDifferenceRad(targetLocal.orientation_wxyz, [1, 0, 0, 0])).toBeLessThan(
      1e-8,
    );
  });

  it('round-trips ego rotation + nonzero sensor extrinsic calibration accurately', () => {
    const yaw90 = yawToQuatWxyz(Math.PI / 2);
    const frame: FramePoseContext = {
      global_from_ego: { translation: [10, 0, 0], rotation_wxyz: yaw90 },
      ego_from_lidar: { translation: [1, 0, 0], rotation_wxyz: yaw90 },
    };

    const localInput = {
      center: [2, 0, 0] as Vec3,
      size_lwh: [4.5, 1.8, 1.6] as Vec3,
      orientation_wxyz: [1, 0, 0, 0] as QuatWxyz,
    };

    // Mirrors backend test_ego_rotation_and_calibration_roundtrip: expected global center (8, 1, 0), yaw pi
    const globalBox = lidarCuboidToGlobal(localInput, frame);
    expect(Math.abs(globalBox.center[0] - 8)).toBeLessThan(1e-8);
    expect(Math.abs(globalBox.center[1] - 1)).toBeLessThan(1e-8);
    expect(Math.abs(globalBox.center[2] - 0)).toBeLessThan(1e-8);
    expect(rotationAngleDifferenceRad(globalBox.orientation_wxyz, yawToQuatWxyz(Math.PI))).toBeLessThan(
      1e-8,
    );

    const roundTrip = globalCuboidToLidar(globalBox, frame);
    roundTrip.center.forEach((v, i) => expect(Math.abs(v - localInput.center[i])).toBeLessThan(1e-8));
    expect(
      rotationAngleDifferenceRad(roundTrip.orientation_wxyz, localInput.orientation_wxyz),
    ).toBeLessThan(1e-8);
  });

  it('treats q and -q as identical rotations and preserves sensor tilt when updating yaw', () => {
    const q = yawToQuatWxyz(0.7);
    const negQ: QuatWxyz = [-q[0], -q[1], -q[2], -q[3]];
    expect(rotationAngleDifferenceRad(q, negQ)).toBeLessThan(1e-8);

    // Small roll tilt + yaw update keeps non-zero roll component instead of zeroing x/y
    const tilted: QuatWxyz = [0.9961947, 0.0871557, 0, 0];
    const rotated = setFrameYawPreservingTilt(tilted, Math.PI / 3);
    expect(Math.abs(quatWxyzToYaw(rotated) - Math.PI / 3)).toBeLessThan(1e-6);
    expect(Math.hypot(rotated[1], rotated[2])).toBeGreaterThan(0.05);
  });

  it('counts points inside rotated cuboid identically to Python point_in_box reference', () => {
    // Mirrors backend test_point_in_rotated_box: box (4,2,2) at origin with yaw = pi/2
    const pts = new Float32Array([0, 0, 0, 0, 1.9, 0, 1.1, 0, 0, 0, 2.0, 0]);
    const result = extractCuboidLocalPoints(
      pts,
      {
        center: [0, 0, 0],
        size_lwh: [4, 2, 2],
        orientation_wxyz: yawToQuatWxyz(Math.PI / 2),
      },
      1.0,
    );
    expect(result.insideCount).toBe(3);
  });

  it('supports CVAT point colormaps, ground snap, enclosed-point fitting, and 3D camera frustums', () => {
    // 2 XYZI points (32 bytes)
    const buf = new ArrayBuffer(32);
    const view = new DataView(buf);
    [
      10, 0, -1.4, 0.2,
      11, 0.4, 0.1, 0.9,
    ].forEach((val, idx) => view.setFloat32(idx * 4, val, true));
    const cloud = decodePointCloud(buf);
    expect(cloud.count).toBe(2);
    expect(cloud.intensities[1]).toBeCloseTo(0.9, 5);
    expect(computePointCloudColors(cloud.positions, cloud.intensities, 'height', -1.5)).toHaveLength(6);
    expect(computePointCloudColors(cloud.positions, cloud.intensities, 'intensity', -1.5)).toHaveLength(6);

    const frame: FrameDetail = {
      id: 'demo-000',
      scene_id: 'demo-scene',
      frame_index: 0,
      timestamp_us: 1000,
      lidar_sample_data_id: 'l0',
      global_from_ego: { translation: [0, 0, 0], rotation_wxyz: [1, 0, 0, 0] },
      ego_from_lidar: { translation: [0, 0, 1.5], rotation_wxyz: [1, 0, 0, 0] },
      pointcloud_url: '/api/v1/frames/demo-000/pointcloud',
      cameras: [
        {
          channel: 'CAM_FRONT',
          sample_data_id: 'c0',
          timestamp_us: 1200,
          width: 640,
          height: 480,
          intrinsics: [
            [400, 0, 320],
            [0, 400, 240],
            [0, 0, 1],
          ],
          ego_from_camera: { translation: [1.5, 0, 1.4], rotation_wxyz: [1, 0, 0, 0] },
          global_from_ego: { translation: [0, 0, 0], rotation_wxyz: [1, 0, 0, 0] },
          image_url: '/api/v1/frames/demo-000/cameras/CAM_FRONT/image',
          available: true,
          warning: null,
        },
      ],
    };

    const snapped = snapLocalCuboidToGround(
      { center: [10, 0, 2.0], size_lwh: [4, 2, 1.6], orientation_wxyz: [1, 0, 0, 0], yaw_rad: 0 },
      -1.5,
      frame,
    );
    const snappedLocal = globalCuboidToLidar(snapped, frame);
    expect(snappedLocal.center[2]).toBeCloseTo(-1.5 + 0.8, 6);

    const cluster = new Float32Array([
      9, -0.5, -1.2,
      10, 0.0, -0.5,
      11, 0.5, 0.2,
      30, 15, 0, // outside point ignored
    ]);
    const fitted = fitLocalCuboidToEnclosedPoints(
      cluster,
      { center: [10, 0, -0.5], size_lwh: [6, 3, 3], orientation_wxyz: [1, 0, 0, 0], yaw_rad: 0 },
      frame,
      0.1,
    );
    expect(fitted).not.toBeNull();
    const fittedLocal = globalCuboidToLidar(fitted!, frame);
    expect(fittedLocal.size_lwh[0]).toBeCloseTo(2.2, 5);
    expect(fittedLocal.size_lwh[1]).toBeCloseTo(1.2, 5);

    const frustums = buildCameraFrustumsInLidar(frame, 10);
    expect(frustums).toHaveLength(1);
    expect(frustums[0].channel).toBe('CAM_FRONT');
    expect(frustums[0].cornersLidar).toHaveLength(4);
  });
});
