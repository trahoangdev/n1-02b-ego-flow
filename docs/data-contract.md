# Data contract — v1

See `contracts/coordinate-conventions.md` for normative axes, time, quaternion, sizes; `contracts/openapi.json` is generated from current routes, not a claim all routes implemented.

## Identity

`scene_id`: nuScenes scene token; `frame_id`: sample token; `frame_index`: dense zero-based scene order; `lidar_sample_data_id`: LIDAR_TOP sample_data token. One workspace belongs to a scene and isolates annotation runs. Track UUID unique globally, stable within workspace/scene. Human display label may be added; never use class+index as identity. `end_frame` is index, inclusive nullable. Demo IDs only for fixture, not benchmark.

## Frame API

`GET /api/v1/frames/{frame_id}` returns FrameDetail: id, scene_id, frame_index, timestamp_us (LiDAR), lidar_sample_data_id, global_from_ego, ego_from_lidar, pointcloud_url, cameras. Pose = `{translation:[x,y,z], rotation_wxyz:[w,x,y,z]}`. Six camera entries sorted logical front left/front/front right/back left/back/back right. Each camera has channel, sample_data_id, timestamp_us, width, height, intrinsics 3x3 row arrays, ego_from_camera, global_from_ego, image_url, available, warning. Missing camera entry remains present with available=false, null fields and warning; no fake RGB or calibration. A valid image path stays on server, browser sees API URL. Loader does not expose raw filenames or reference labels. Starter mode supports sample keyframes only; dense sweeps not in initial contract.

## Point cloud wire format

`application/octet-stream`, little-endian Float32, contiguous `[x,y,z,intensity]` (16 bytes/point, local LiDAR frame). `X-Point-Count`, `X-Point-Layout: float32-le:x,y,z,intensity`. nuScenes raw has 5 float32 values per point, adapter strips ring index; do not accidentally reshape raw into Nx4 without dropping column. Validate byte length and finite coordinates. Keep binary typed array, not JSON. Images JPEG, server-owned paths. Unknown ID => 404; missing/corrupt dataset metadata => 503. API does not promise actual pose when missing.

## Cuboid and annotation write

```json
{
  "cuboid": {
    "coordinate_system": "global",
    "center": [120.5, 43.2, 1.1],
    "size_lwh": [4.5, 1.8, 1.6],
    "orientation_wxyz": [1.0, 0.0, 0.0, 0.0]
  },
  "expected_track_revision": 3
}
```

Pydantic validates finite geometry, positive size, unit quaternion. Backend checks track/frame/workspace scope, range, conflict and timestamp. Server owns source, revision, identity; frontend may not submit `source=keyframe` through generic CRUD. `PUT keyframe` is explicit confirm command. Persist annotations in global; FrameAnnotation response target includes id, track_id, frame_id, source (keyframe/interpolated/extrapolated), cuboid, review_status, annotation revision. Preview response separate type source=preview, target_frame_id, source_frame_id, track_id, cuboid; no persisted annotation_id/review/revision. TS type sketch follows this nested cuboid design; settle and generate final response types in T02. Do not use placeholders as final API contract.

## QC warnings (T06a / TR-09)

- `GET /api/v1/workspaces/{workspace_id}/warnings` returns `id`, `track_id`, `frame_id`, `annotation_id` (nullable after withdrawal), `annotation_revision`, `point_count`, `reason` and `status`. Use `?include_obsolete=false` for the current list. A missing annotation, revision mismatch or deleted track appears as obsolete even if invalidation was missed.
- `PATCH /api/v1/warnings/{warning_id}` accepts `status` (`acknowledged` or `resolved`) and `expected_annotation_revision`. Stale or obsolete warnings and invalid transitions return 409. Only the server marks warnings obsolete. These actions preserve keyframes and review status.

### T02/T05 integration points (pending mutation handlers)

1. In the label transaction, validate workspace and track, lock the track and write the delta. Call `qc_service.invalidate_for_frames(db, track_id, affected_frame_ids)` for changed or retracted frames only, or `invalidate_for_track(db, track_id)` for soft deletion. Use frame IDs, not indices. Roll back together on error.
2. After commit, pass the changed official labels as `AnnotationForQC` with committed annotation revisions, class IDs and global cuboids to `compute_qc_for_annotations(dataset, candidates)`. Exclude withdrawals. Preview is ignored. Run LiDAR I/O outside the transaction.
3. In a new transaction call `persist_computed_qc(db, results)` and commit. It drops stale results, merges identical duplicates and rejects conflicting results for the same annotation revision. A continuing warning keeps its ID and status. A passing check retires it. A new failing revision starts unread. The return value includes reused warnings. Do not report QC as complete on failure.

## Event contract (planned)

Events include run_id, event_type, optional frame_id/track_id and duration_ms, and a server timestamp. Event types/acceptance and export versioned by T07. No PII or ground truth in events.

## Contract evolution

Changes: update Pydantic response/request schemas, `make openapi`, TS generated types, fixtures, docs, migration if required. Golden fixture cross-language geometry tests. Do not rely on OpenAPI 501 placeholder response schemas for final UI. Version breaking changes explicitly and record ADR. Backend authoritative; never duplicate business rules in TS.
