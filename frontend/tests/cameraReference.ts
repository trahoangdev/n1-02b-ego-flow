import { readFileSync } from 'node:fs';
import type { Segment } from '../src/shared/geometry/projection';
import type { Cuboid } from '../src/shared/types/annotation';
import type { CameraSample } from '../src/shared/types/dataset';

export type CameraReference = {
  scene: string;
  tolerance_px: number;
  near_m: number;
  cases: {
    frame_index: number;
    frame_id: string;
    camera: CameraSample;
    entries: { cuboid: Cuboid; segments: Segment[] }[];
  }[];
};

export const cameraReferencePath = process.env.EGOFLOW_NUSCENES_PROJECTION_CASES;

export function loadCameraReference(): CameraReference {
  if (!cameraReferencePath) throw new Error('Set EGOFLOW_NUSCENES_PROJECTION_CASES to the offline report');
  return JSON.parse(readFileSync(cameraReferencePath, 'utf8'));
}
