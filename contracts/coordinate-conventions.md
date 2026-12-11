# Coordinate conventions — v1

Normative technical contract (starter decision, compatible with proposal).

- Right-handed coordinate frames. LiDAR/ego: X forward, Y left, Z up. Camera optical: X right, Y down, Z forward. Global fixed map frame (do not rebase persisted data).
- Column-vector SE(3): `T_A_from_B` maps B → A; p_A = R p_B + t. For numpy batches, `p @ R.T + t` is equivalent. Composition right-to-left. Store poses as translation + quaternion; matrix math float64 in reference. Float32 only for render/binary point cloud.
- Center = geometric center (not bottom center); local cuboid axes length along X, width along Y, height along Z. LWH in meters; nuScenes box size is WLH, adapter swaps first two. Orientation rotates object-local axes to declared frame. Canonical global quaternion `[w,x,y,z]`, unit norm tolerance 1e-6; SciPy/Three.js `[x,y,z,w]` only inside adapter. q and -q equivalent; compare orientation via rotation angle, not components. Yaw positive around +Z, radians; avoid Euler wrap and don't discard roll/pitch during transforms.
- `timestamp_us` integer microseconds (LiDAR sample_data or camera sample_data). Delta divided by 1e6 when computing m/s. `frame_index` contiguous, zero-based within scene; extrapolation bound uses indices, kinematics use timestamp. `frame_id` sample token; not index string. Annotation keyframe != nuScenes sample keyframe.

## Transforms

```
G_from_L(tL) = G_from_E(tL) @ E_from_L(tL)
L_target_from_L_source = inv(G_from_L(target)) @ G_from_L(source)
L_target_from_G = inv(G_from_L(target))
G_from_C(tC) = G_from_E(tC) @ E_from_C(tC)
C_from_G(tC) = inv(G_from_C(tC))
C_from_L(tL,tC) = C_from_G(tC) @ G_from_L(tL)
```

Transform both center and orientation: R_box_A = R_A_from_B @ R_box_B; size unchanged by rigid transform. Store annotations global. Preview copies global anchor geometry and only maps to current LiDAR for display; never double-compensate. Example: stationary center x=20 at ego x=0; target ego x=5 -> x_lidar=15 with identical sensor offset/orientation (ignoring calibration in example).

## Projection (T04P)

Construct 8 corners local ± L/2,W/2,H/2 then rotate and translate into global. For each camera use its own tC pose + extrinsic. Clip each of 12 edges in camera space against z >= near_m (starter reference default 1e-3 m), then K multiplication and divide by depth; clip 2D segment to [0,width-1] × [0,height-1]. Never divide points behind camera. If no visible edge, no overlay. Missing/inconsistent metadata => unavailable. Projection reference starter only projects valid points, full segment clipping not yet implemented.

Pixel coordinates refer to original image, top-left origin; apply same resize/letterbox/pan/zoom affine transform to image and overlay. Device pixel ratio affects canvas backing resolution, not geometry. Annotation edit at tL assumes same global pose at tC; report delta time; no claim perfect alignment for fast moving objects.

## Validation

`fixtures/geometry.json` contains synthetic analytic values. Reference tolerances for starter tests: translation 1e-8 m for analytic simple cases, orientation matrix 1e-8, pixel 1e-6 on simple fixture. Real nuScenes/devkit comparison tolerance and benchmark acceptance thresholds TBD before benchmark. Compare q/-q as rotation. Include ego translation/rotation, nonzero sensor extrinsics, round-trip, unequal timestamp, near plane, outside FOV, resize. Use fixture and devkit before closing CAM/TR acceptance.
