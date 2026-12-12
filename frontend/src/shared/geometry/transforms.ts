import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Cuboid } from '../types/annotation';
import type { CameraSample, FrameDetail, Pose, QuatWxyz, Vec3 } from '../types/dataset';
import { fromXyzw, toXyzw } from './quaternion';

export type FramePoseContext = Pick<FrameDetail, 'global_from_ego' | 'ego_from_lidar'>;

export type LocalCuboid = {
  center: Vec3;
  size_lwh: Vec3;
  orientation_wxyz: QuatWxyz;
  yaw_rad: number;
};

export type LocalPoint = {
  x: number;
  y: number;
  z: number;
  inside: boolean;
};

const UNIT_TOLERANCE = 1e-6;

export function isFiniteTuple(values: readonly number[], expectedLength: number): boolean {
  return values.length === expectedLength && values.every(Number.isFinite);
}

export function isValidQuatWxyz(q: QuatWxyz): boolean {
  if (!isFiniteTuple(q, 4)) return false;
  return Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) <= UNIT_TOLERANCE;
}

export function normalizeQuatWxyz(q: QuatWxyz): QuatWxyz {
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(norm) || norm <= 1e-12) {
    throw new Error('Cannot normalize degenerate quaternion');
  }
  return [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
}

export function quatToThree(q: QuatWxyz): Quaternion {
  const unit = normalizeQuatWxyz(q);
  return new Quaternion(...toXyzw(unit));
}

export function threeToQuat(q: Quaternion): QuatWxyz {
  const normalized = q.clone().normalize();
  return fromXyzw([normalized.x, normalized.y, normalized.z, normalized.w]);
}

export function wrapAngleRad(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function yawToQuatWxyz(yawRad: number): QuatWxyz {
  if (!Number.isFinite(yawRad)) throw new Error('Expected finite yaw angle in radians');
  const half = yawRad / 2;
  return normalizeQuatWxyz([Math.cos(half), 0, 0, Math.sin(half)]);
}

/**
 * Extracts heading (yaw around +Z) from the transformed +X forward axis of the cuboid
 * without discarding roll/pitch stored in the quaternion itself.
 */
export function quatWxyzToYaw(q: QuatWxyz): number {
  const forward = new Vector3(1, 0, 0).applyQuaternion(quatToThree(q));
  if (Math.hypot(forward.x, forward.y) <= 1e-12) {
    const [w, x, y, z] = normalizeQuatWxyz(q);
    return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  }
  return Math.atan2(forward.y, forward.x);
}

/**
 * Applies a world/LiDAR +Z yaw rotation delta while preserving any existing sensor roll/pitch tilt.
 */
export function applyYawDeltaWxyz(orientationWxyz: QuatWxyz, deltaYawRad: number): QuatWxyz {
  const delta = quatToThree(yawToQuatWxyz(deltaYawRad));
  const current = quatToThree(orientationWxyz);
  return threeToQuat(delta.multiply(current));
}

/**
 * Sets a target heading around +Z in the current frame while preserving existing roll/pitch tilt.
 */
export function setFrameYawPreservingTilt(orientationWxyz: QuatWxyz, nextYawRad: number): QuatWxyz {
  const currentYaw = quatWxyzToYaw(orientationWxyz);
  return applyYawDeltaWxyz(orientationWxyz, wrapAngleRad(nextYawRad - currentYaw));
}

export function poseToMatrix4(pose: Pose): Matrix4 {
  if (!isFiniteTuple(pose.translation, 3) || !isValidQuatWxyz(pose.rotation_wxyz)) {
    throw new Error('Invalid SE(3) pose');
  }
  const matrix = new Matrix4();
  matrix.compose(
    new Vector3(...pose.translation),
    quatToThree(pose.rotation_wxyz),
    new Vector3(1, 1, 1),
  );
  return matrix;
}

/**
 * Exact rigid SE(3) inverse: [R^T, -R^T t; 0, 1] matching Python inverse_transform.
 */
export function invertRigidMatrix4(matrix: Matrix4): Matrix4 {
  const e = matrix.elements;
  const r00 = e[0], r10 = e[1], r20 = e[2];
  const r01 = e[4], r11 = e[5], r21 = e[6];
  const r02 = e[8], r12 = e[9], r22 = e[10];
  const tx = e[12], ty = e[13], tz = e[14];

  const invTx = -(r00 * tx + r10 * ty + r20 * tz);
  const invTy = -(r01 * tx + r11 * ty + r21 * tz);
  const invTz = -(r02 * tx + r12 * ty + r22 * tz);

  const out = new Matrix4();
  out.set(
    r00, r10, r20, invTx,
    r01, r11, r21, invTy,
    r02, r12, r22, invTz,
    0, 0, 0, 1,
  );
  return out;
}

export function globalFromLidarMatrix(frame: FramePoseContext): Matrix4 {
  return poseToMatrix4(frame.global_from_ego).multiply(poseToMatrix4(frame.ego_from_lidar));
}

export function lidarFromGlobalMatrix(frame: FramePoseContext): Matrix4 {
  return invertRigidMatrix4(globalFromLidarMatrix(frame));
}

export function transformCuboidPose(
  matrix: Matrix4,
  center: Vec3,
  sizeLwh: Vec3,
  orientationWxyz: QuatWxyz,
): LocalCuboid {
  if (!isFiniteTuple(center, 3) || !isFiniteTuple(sizeLwh, 3) || sizeLwh.some((v) => v <= 0)) {
    throw new Error('Invalid cuboid center or positive LWH dimensions');
  }
  const nextCenterVec = new Vector3(...center).applyMatrix4(matrix);
  const frameRot = new Quaternion().setFromRotationMatrix(matrix);
  const nextQuat = frameRot.multiply(quatToThree(orientationWxyz)).normalize();
  const nextWxyz = threeToQuat(nextQuat);
  const nextCenter: Vec3 = [nextCenterVec.x, nextCenterVec.y, nextCenterVec.z];
  return {
    center: nextCenter,
    size_lwh: [sizeLwh[0], sizeLwh[1], sizeLwh[2]],
    orientation_wxyz: nextWxyz,
    yaw_rad: quatWxyzToYaw(nextWxyz),
  };
}

export function globalCuboidToLidar(cuboid: Cuboid, frame: FramePoseContext): LocalCuboid {
  const lFromG = lidarFromGlobalMatrix(frame);
  return transformCuboidPose(lFromG, cuboid.center, cuboid.size_lwh, cuboid.orientation_wxyz);
}

export function lidarCuboidToGlobal(
  local: Pick<LocalCuboid, 'center' | 'size_lwh' | 'orientation_wxyz'>,
  frame: FramePoseContext,
): Cuboid {
  const gFromL = globalFromLidarMatrix(frame);
  const transformed = transformCuboidPose(gFromL, local.center, local.size_lwh, local.orientation_wxyz);
  return {
    coordinate_system: 'global',
    center: transformed.center,
    size_lwh: transformed.size_lwh,
    orientation_wxyz: transformed.orientation_wxyz,
  };
}

export function rotationAngleDifferenceRad(a: QuatWxyz, b: QuatWxyz): number {
  const qa = quatToThree(a);
  const qb = quatToThree(b);
  const dot = Math.min(1, Math.abs(qa.dot(qb)));
  return 2 * Math.acos(dot);
}

/**
 * Projects LiDAR XYZ buffer into the cuboid's object-local frame (+X forward, +Y left, +Z up)
 * within an expanded ROI around the box, and counts points strictly inside (including boundary epsilon).
 */
export function extractCuboidLocalPoints(
  positions: Float32Array,
  localCuboid: Pick<LocalCuboid, 'center' | 'size_lwh' | 'orientation_wxyz'>,
  marginMeters = 2.5,
  epsilonMeters = 1e-6,
): { points: LocalPoint[]; insideCount: number } {
  const [cx, cy, cz] = localCuboid.center;
  const [hx, hy, hz] = [
    localCuboid.size_lwh[0] / 2,
    localCuboid.size_lwh[1] / 2,
    localCuboid.size_lwh[2] / 2,
  ];
  const rx = hx + marginMeters;
  const ry = hy + marginMeters;
  const rz = hz + marginMeters;
  const maxRadiusSq = rx * rx + ry * ry + rz * rz;

  const invRot = quatToThree(localCuboid.orientation_wxyz).invert();
  const qx = invRot.x, qy = invRot.y, qz = invRot.z, qw = invRot.w;

  const points: LocalPoint[] = [];
  let insideCount = 0;

  for (let i = 0; i + 2 < positions.length; i += 3) {
    const dx = positions[i] - cx;
    const dy = positions[i + 1] - cy;
    const dz = positions[i + 2] - cz;
    if (dx * dx + dy * dy + dz * dz > maxRadiusSq) continue;

    // Fast quaternion-vector product: v' = q * v * q^-1
    const ix = qw * dx + qy * dz - qz * dy;
    const iy = qw * dy + qz * dx - qx * dz;
    const iz = qw * dz + qx * dy - qy * dx;
    const iw = -qx * dx - qy * dy - qz * dz;

    const lx = ix * qw + iw * -qx + iy * -qz - iz * -qy;
    const ly = iy * qw + iw * -qy + iz * -qx - ix * -qz;
    const lz = iz * qw + iw * -qz + ix * -qy - iy * -qx;

    if (Math.abs(lx) > rx || Math.abs(ly) > ry || Math.abs(lz) > rz) continue;

    const inside =
      Math.abs(lx) <= hx + epsilonMeters &&
      Math.abs(ly) <= hy + epsilonMeters &&
      Math.abs(lz) <= hz + epsilonMeters;
    if (inside) insideCount += 1;
    points.push({ x: lx, y: ly, z: lz, inside });
  }

  return { points, insideCount };
}

/**
 * Snaps a cuboid's bottom face (-H/2) onto the local ground plane Z while keeping X, Y, L, W, H, orientation.
 */
export function snapLocalCuboidToGround(
  localCuboid: LocalCuboid,
  groundZ: number,
  frame: FramePoseContext,
): Cuboid {
  const nextZ = groundZ + localCuboid.size_lwh[2] / 2;
  return lidarCuboidToGlobal(
    {
      center: [localCuboid.center[0], localCuboid.center[1], nextZ],
      size_lwh: localCuboid.size_lwh,
      orientation_wxyz: localCuboid.orientation_wxyz,
    },
    frame,
  );
}

/**
 * Fits a cuboid tightly (with small safety padding) around the LiDAR points currently inside it,
 * keeping its current orientation. Returns null if fewer than 3 points lie inside the cuboid.
 * Pure local geometric refinement on the client draft (never auto-saves or performs tracking).
 */
export function fitLocalCuboidToEnclosedPoints(
  positions: Float32Array,
  localCuboid: LocalCuboid,
  frame: FramePoseContext,
  paddingMeters = 0.08,
): Cuboid | null {
  const { points } = extractCuboidLocalPoints(positions, localCuboid, 0);
  const inside = points.filter((p) => p.inside);
  if (inside.length < 3) return null;

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const p of inside) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const localOffset = new Vector3(
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  ).applyQuaternion(quatToThree(localCuboid.orientation_wxyz));

  const nextCenter: Vec3 = [
    localCuboid.center[0] + localOffset.x,
    localCuboid.center[1] + localOffset.y,
    localCuboid.center[2] + localOffset.z,
  ];
  const nextSize: Vec3 = [
    Math.max(0.25, maxX - minX + paddingMeters * 2),
    Math.max(0.25, maxY - minY + paddingMeters * 2),
    Math.max(0.25, maxZ - minZ + paddingMeters * 2),
  ];

  return lidarCuboidToGlobal(
    {
      center: nextCenter,
      size_lwh: nextSize,
      orientation_wxyz: localCuboid.orientation_wxyz,
    },
    frame,
  );
}

export type CameraFrustum3D = {
  channel: string;
  originLidar: Vec3;
  cornersLidar: [Vec3, Vec3, Vec3, Vec3];
};

/**
 * Computes 3D camera FOV frustum pyramids in the current LiDAR frame from each camera's
 * own calibrated pose (G_from_E(tC) @ E_from_C(tC)) and intrinsics K (CVAT 3D camera frustum helper).
 */
export function buildCameraFrustumsInLidar(
  frame: FrameDetail,
  frustumDepthMeters = 12,
): CameraFrustum3D[] {
  let lFromG: Matrix4;
  try {
    lFromG = lidarFromGlobalMatrix(frame);
  } catch {
    return [];
  }

  const out: CameraFrustum3D[] = [];
  for (const cam of frame.cameras) {
    if (
      !cam.ego_from_camera ||
      !cam.global_from_ego ||
      !cam.intrinsics ||
      !cam.width ||
      !cam.height ||
      cam.width <= 0 ||
      cam.height <= 0
    ) {
      continue;
    }
    const k = cam.intrinsics;
    const fx = k[0][0], fy = k[1][1], cx = k[0][2], cy = k[1][2];
    if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx <= 0 || fy <= 0) continue;

    try {
      const gFromC = poseToMatrix4(cam.global_from_ego).multiply(
        poseToMatrix4(cam.ego_from_camera),
      );
      const lFromC = lFromG.clone().multiply(gFromC);

      const origin = new Vector3(0, 0, 0).applyMatrix4(lFromC);
      const imageCorners: [number, number][] = [
        [0, 0],
        [cam.width - 1, 0],
        [cam.width - 1, cam.height - 1],
        [0, cam.height - 1],
      ];
      const corners = imageCorners.map(([u, v]): Vec3 => {
        const xCam = ((u - cx) / fx) * frustumDepthMeters;
        const yCam = ((v - cy) / fy) * frustumDepthMeters;
        const p = new Vector3(xCam, yCam, frustumDepthMeters).applyMatrix4(lFromC);
        return [p.x, p.y, p.z];
      }) as [Vec3, Vec3, Vec3, Vec3];

      out.push({
        channel: cam.channel,
        originLidar: [origin.x, origin.y, origin.z],
        cornersLidar: corners,
      });
    } catch {
      // Skip camera with invalid pose quaternion
    }
  }
  return out;
}
