# Preview validation on nuScenes `scene-0103` (local, read-only)

- **Code tested:** `be66e4d9a02254b71793903017a46aa66c503c5f` (PR #2 head at the time of the run).
- **Evidence:** this directory only. It is an evidence-only commit on the PR branch; it
  contains no product code change and is separate from the commit under test.
- **Dataset:** nuScenes `v1.0-mini`, scene `scene-0103`, `LIDAR_TOP` keyframes.
- **Path exercised:** the real FastAPI route
  `GET /api/v1/workspaces/{workspace_id}/frames/{frame_id}/annotations`
  through `fastapi.testclient.TestClient`, with the real `NuScenesDataset` and an
  injected in-memory annotation store. This runs the actual service and the
  domain `preview_cuboid`; it is not a direct domain-function call.
- **Prediction input:** only the track's first annotation. Every later frame's
  ground truth was read after the API response and used for scoring and overlays
  only.

## What was validated

- One parked car, instance `3620feb00d744241a94855f3a8913a78` (`vehicle.car`),
  35 annotations on frames 4–38.
- Anchor: frame 4, token `747aa46b9a4641fe90db05d97db2acea`; predicted for frames
  9, 14, 20, 24, 30 and 38.
- Ego displacement from the anchor grows from 22.07 m (F9) to 96.88 m (F38), with
  5.2–6.3° of ego yaw change, so the check covers mapping an anchor across
  meaningful ego motion.

### Size convention

Raw nuScenes `sample_annotation.size` is `[width, length, height]`; EgoFlow
`Cuboid.size_lwh` is `[length, width, height]`. The experiment converts exactly
once at the raw-data boundary, for the anchor, the later ground truth used for
scoring, the point-in-box tests and the overlays.

For this car, `[1.889, 4.760, 1.531]` (WLH) becomes `[4.760, 1.889, 1.531]`
(LWH). A regression check builds the footprint from the box's own orientation
and asserts that it extends **4.760 m along the box local X axis** (length,
heading) and **1.889 m along local Y** (width). Its negative control feeds the
uncorrected ordering through the same code and gets 1.889 m along local X, so
the check fails if Preview and ground truth were both wrong in the same way.

### Results

The reference is an independent numpy wxyz-quaternion/matrix implementation over
the raw `ego_pose` + `calibrated_sensor` rows; it does not import EgoFlow
transforms or the nuScenes devkit.

| target frame | frame token | ego displacement (m) | ego yaw change (°) | same-anchor transform difference (m) | center error vs later GT (m) | orientation error vs later GT (°) |
|---:|---|---:|---:|---:|---:|---:|
| 9 | `a98fba72bde9433fb882032d18aedb2e` | 22.07 | 5.31 | 2.27e-13 | 0.552 | 0.00 |
| 14 | `f753d3f87e5b40af87ff2cbf7c8e7082` | 37.74 | 5.19 | 2.27e-13 | 0.701 | 0.00 |
| 20 | `5b03af7a953245b5a3b23191ed4da62a` | 43.64 | 5.29 | 2.27e-13 | 0.650 | 1.00 |
| 24 | `0af0feb5b1394b928dd13d648de898f5` | 49.96 | 5.17 | 1.14e-13 | 0.722 | 1.00 |
| 30 | `38a28a3aaf2647f2a8c0e90e31267bf8` | 66.06 | 6.26 | 2.54e-13 | 0.709 | 1.00 |
| 38 | `f40544fd4f5d42abbcfa948eeaf86850` | 96.88 | 6.34 | 5.86e-14 | 0.716 | 1.00 |

- **Same-anchor transform difference:** maximum below **2.55e-13 m**, i.e. the
  API output matches an independent transform of the same global anchor to
  floating-point noise. Orientation difference 0.00°.
- **Against target-frame ground truth:** mean center error **0.675 m**, maximum
  **0.722 m**; maximum orientation error **1.00°** (mean 0.67°).
- The error against later ground truth is dominated by a vertical component
  (`dz ≈ −0.63 m`, horizontal 0.08–0.32 m). The cause is **not established** by
  this experiment.
- **This experiment did not measure 3D IoU.** It reports center and orientation
  errors plus a visual check only.

### Limitations

- One parked object; no moving object, no heavy rotation, no occlusion case.
- The in-memory annotation store is a test double: the GET route reads a
  persisted track that the production stack cannot persist yet (T02 PostgreSQL
  repository is not implemented). Without a store, the route falls back to demo
  Preview data.
- The check is local and read-only; no frontend/UI evidence.

## Overlays

Birds-eye views of each frame's real `LIDAR_TOP` point cloud, cropped ±8 m around
the Preview center, 5 m grid. **Green** = Preview footprint and heading,
**magenta** = target-frame ground truth transformed by the independent
reference, **orange** = LiDAR returns inside the ground-truth cuboid.

### F14 — frame `f753d3f87e5b40af87ff2cbf7c8e7082` (ego 37.74 m from anchor)

![F14 Preview vs ground truth](overlay_scene0103_f14.png)

Far from the ego: the car is only sparsely sampled, and the two footprints nearly
coincide.

### F20 — frame `5b03af7a953245b5a3b23191ed4da62a` (ego 43.64 m from anchor)

![F20 Preview vs ground truth](overlay_scene0103_f20.png)

The orange car cluster becomes visible inside the overlapping boxes.

### F24 — frame `0af0feb5b1394b928dd13d648de898f5` (ego 49.96 m from anchor)

![F24 Preview vs ground truth](overlay_scene0103_f24.png)

Densest sampling of the three: the orange return cluster fills the predicted
footprint, spanning the full 4.760 m length along the heading.
