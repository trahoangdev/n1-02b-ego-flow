import { Quaternion, Vector3 } from 'three';
import type { Cuboid } from '../types/annotation';
import type { CameraSample, Pose, QuatWxyz } from '../types/dataset';
import { toXyzw } from './quaternion';

export type Pixel = [number, number];
export type Segment = [Pixel, Pixel];
const CORNERS = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];
const EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const finite = (a: readonly number[], n: number) => a.length === n && a.every(Number.isFinite);
const validQuaternion = (q: QuatWxyz) => finite(q, 4) && Math.abs(Math.hypot(...q) - 1) <= 1e-6;
const validPose = (p: Pose | null): p is Pose =>
  !!p && finite(p.translation, 3) && validQuaternion(p.rotation_wxyz);
const quat = (q: QuatWxyz) => new Quaternion(...toXyzw(q)).normalize();

export function hasCameraCalibration(camera: CameraSample) {
  const k = camera.intrinsics;
  return camera.width !== null && Number.isInteger(camera.width) && camera.width > 0
    && camera.height !== null && Number.isInteger(camera.height) && camera.height > 0
    && !!k && k.length === 3 && k.every((r) => finite(r, 3))
    && k[0][0] > 0 && k[1][1] > 0
    && Math.abs(k[2][0]) <= 1e-9 && Math.abs(k[2][1]) <= 1e-9 && Math.abs(k[2][2] - 1) <= 1e-9
    && validPose(camera.ego_from_camera) && validPose(camera.global_from_ego);
}

function clipPixels(a: Pixel, b: Pixel, width: number, height: number): Segment | null {
  let low = 0;
  let high = 1;
  const limits = [width - 1, height - 1];
  for (const axis of [0, 1]) {
    const step = b[axis] - a[axis];
    if (step === 0) {
      if (a[axis] < 0 || a[axis] > limits[axis]) return null;
      continue;
    }
    const t0 = -a[axis] / step;
    const t1 = (limits[axis] - a[axis]) / step;
    low = Math.max(low, Math.min(t0, t1));
    high = Math.min(high, Math.max(t0, t1));
    if (low > high) return null;
  }
  const point = (t: number): Pixel => [
    Math.max(0, Math.min(limits[0], a[0] + (b[0] - a[0]) * t)),
    Math.max(0, Math.min(limits[1], a[1] + (b[1] - a[1]) * t)),
  ];
  return [point(low), point(high)];
}

export function projectCuboid(box: Cuboid, camera: CameraSample, nearM = 1e-3): Segment[] {
  if (!hasCameraCalibration(camera) || !Number.isFinite(nearM) || nearM <= 0
    || box.coordinate_system !== 'global' || !finite(box.center, 3)
    || !finite(box.size_lwh, 3) || box.size_lwh.some((n) => n <= 0)
    || !validQuaternion(box.orientation_wxyz)) return [];

  const k = camera.intrinsics!;
  const ego = camera.global_from_ego!;
  const extrinsic = camera.ego_from_camera!;
  const center = new Vector3(...box.center);
  const orientation = quat(box.orientation_wxyz);
  const egoOrigin = new Vector3(...ego.translation);
  const cameraOrigin = new Vector3(...extrinsic.translation);
  const egoInverse = quat(ego.rotation_wxyz).invert();
  const cameraInverse = quat(extrinsic.rotation_wxyz).invert();
  const corners = CORNERS.map(([x, y, z]) => new Vector3(
    x * box.size_lwh[0] / 2, y * box.size_lwh[1] / 2, z * box.size_lwh[2] / 2,
  ).applyQuaternion(orientation).add(center).sub(egoOrigin).applyQuaternion(egoInverse)
    .sub(cameraOrigin).applyQuaternion(cameraInverse));
  const pixel = (v: Vector3): Pixel => {
    const depth = v.x * k[2][0] + v.y * k[2][1] + v.z * k[2][2];
    return [
      (v.x * k[0][0] + v.y * k[0][1] + v.z * k[0][2]) / depth,
      (v.x * k[1][0] + v.y * k[1][1] + v.z * k[1][2]) / depth,
    ];
  };
  const segments: Segment[] = [];
  for (const [i, j] of EDGES) {
    let a = corners[i];
    let b = corners[j];
    if (a.z < nearM && b.z < nearM) continue;
    if (a.z < nearM) a = a.clone().lerp(b, (nearM - a.z) / (b.z - a.z)).setZ(nearM);
    else if (b.z < nearM) b = b.clone().lerp(a, (nearM - b.z) / (a.z - b.z)).setZ(nearM);
    const p = pixel(a);
    const q = pixel(b);
    if (!finite(p, 2) || !finite(q, 2)) continue;
    const clipped = clipPixels(p, q, camera.width!, camera.height!);
    if (clipped) segments.push(clipped);
  }
  return segments;
}
