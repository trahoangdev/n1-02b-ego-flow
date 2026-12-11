import { expect, it } from 'vitest';
import { projectCuboid } from '../../src/shared/geometry/projection';
import { cameraReferencePath, loadCameraReference } from '../cameraReference';

it.skipIf(!cameraReferencePath)('matches devkit + GEOS for clipped edges on real nuScenes cameras', () => {
  const report = loadCameraReference();
  const frameChannels = new Map<number, Set<string>>();
  let endpoints = 0;
  let hidden = 0;
  let onBorder = 0;
  let maxError = 0;
  for (const { frame_index, camera, entries } of report.cases) {
    if (!frameChannels.has(frame_index)) frameChannels.set(frame_index, new Set());
    frameChannels.get(frame_index)!.add(camera.channel);
    for (const { cuboid, segments } of entries) {
      const candidate = projectCuboid(cuboid, camera, report.near_m);
      const context = 'F' + frame_index + ' ' + camera.channel;
      expect(candidate.length, context).toBe(segments.length);
      if (segments.length === 0) hidden += 1;
      segments.forEach((edge, i) => edge.forEach(([u, v], j) => {
        const [actualU, actualV] = candidate[i][j];
        const error = Math.hypot(actualU - u, actualV - v);
        expect(error, context).toBeLessThanOrEqual(report.tolerance_px);
        maxError = Math.max(maxError, error);
        if (u === 0 || v === 0 || u === camera.width! - 1 || v === camera.height! - 1) onBorder += 1;
        endpoints += 1;
      }));
    }
  }
  expect(frameChannels.size).toBeGreaterThanOrEqual(2);
  for (const channels of frameChannels.values()) expect(channels.size).toBe(6);
  expect(Math.min(endpoints, hidden, onBorder)).toBeGreaterThan(0);
  console.info({ frames: frameChannels.size, cameraSamples: report.cases.length, endpoints, hidden, onBorder, maxError });
});
