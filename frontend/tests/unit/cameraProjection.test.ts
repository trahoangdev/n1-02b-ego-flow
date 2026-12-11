import { describe, expect, it } from 'vitest';
import fixture from '../../../contracts/fixtures/camera_projection.json';
import { projectCuboid } from '../../src/shared/geometry/projection';
import type { Cuboid } from '../../src/shared/types/annotation';
import type { CameraSample } from '../../src/shared/types/dataset';

const camera = {
  ...fixture, sample_data_id: 'camera', channel: 'CAM_FRONT', timestamp_us: 1200,
  image_url: '/image', available: true, warning: null,
} as unknown as CameraSample;

describe('camera projection with shared Python/TypeScript fixture', () => {
  it.each(fixture.cases)('$name', (c) => {
    // Two +90 degree rotations around Z put the camera at [10,1,0], yaw 180.
    const [x, y, z] = c.camera_center;
    const box: Cuboid = { coordinate_system: 'global', center: [10 - x, 1 - y, z],
      size_lwh: c.size_lwh as Cuboid['size_lwh'], orientation_wxyz: [0, 0, 0, 1] };
    const segments = projectCuboid(box, camera, fixture.near_m);
    if (c.edge_count !== undefined) expect(segments).toHaveLength(c.edge_count);
    const endpoints = segments.flat();
    expect(endpoints.every(([u, v]) => u >= 0 && u < fixture.width && v >= 0 && v < fixture.height)).toBe(true);
    if (c.first_edge) c.first_edge.forEach((point, i) => point.forEach((expected, j) =>
      expect(Math.abs(segments[0][i][j] - expected)).toBeLessThan(fixture.pixel_tolerance)));
    if (c.requires_boundary) expect(endpoints.some(([u, v]) =>
      u === 0 || v === 0 || u === fixture.width - 1 || v === fixture.height - 1)).toBe(true);
  });
  it('skips an image with missing calibration', () => {
    const box: Cuboid = { coordinate_system: 'global', center: [10, 0, 10],
      size_lwh: [4, 2, 2], orientation_wxyz: [0, 0, 0, 1] };
    expect(projectCuboid(box, { ...camera, global_from_ego: null })).toEqual([]);
  });
});
