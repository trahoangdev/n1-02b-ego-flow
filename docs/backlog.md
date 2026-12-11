# Backlog / task allocation

Source: Proposal §6.6. Không gán người hoặc deadline khi chưa có thông tin. Owner TBD. Starter là nền móng, không phải trạng thái hoàn thành của task. Chọn issue theo dependency; thống nhất interface trước khi song song.

| ID | Scope & owner | Dependency | Starter / remaining | Acceptance |
|---|---|---|---|---|
| T01 | Dataset loader (TBD) | — | Demo/read-only adapter; real nuScenes, devkit reference, DB metadata import, validation còn thiếu | CAM-01, transform fixtures |
| T02 | Track model/service (TBD) | T01 identity | Schema, migration, request types; repositories, workspace creation, lifecycle, transaction/reload pending | TR-01,02,06,07,08,10,13 |
| T03 | Viewer/editor/workspace (TBD) | T01,T02 | Perspective, navigation, camera slots; orthos, gizmo, track list, timeline sources, editor/draft, image zoom pending | TR-01,07,09,11, CAM-03 |
| T04 | Ego compensation & Preview (TBD) | T01–T03 | Reference transforms and source selection; all-track server Preview + UI + confirm pending | TR-01,02,11,12,13 |
| T04P | 3D-to-2D projection (TBD) | T01,T03,T04 conventions | Point projection reference, RGB slots; 8 vertices/12 edges clipping, client overlay, select and zoom pending | CAM-01..05 |
| T05 | Interpolation/extrapolation (TBD) | T02,T04 | Pure reference geometry & frame planner; affected-segment delta, revisions, retraction, transactions pending | TR-02..06,08,12,13 |
| T06 | QC + notifications (TBD) | T02,T03,T05 | Point count reference; thresholds, revision-aware persistence, jump and statuses pending | TR-09, CAM-05 |
| T07 | Save/export/benchmark logging (TBD) | T02–T06,T04P | API reservations and schema; review/completeness/export, run/event logging pending | TR-07,09,10 |
| T08 | Integration & benchmark (TBD) | T01–T07,T04P | Unit tests only; all acceptance, real CVAT parity, dataset reference, actual benchmark pending | TR-01..13, CAM-01..05 |

## Suggested first issues

- FND-01: resolve dependency lockfiles, CI builds on Python 3.12/Node 22; verify demo on all teammates' machines.
- FND-02: create Supabase dev schema and role, offline review, migrate + connect, verify constraint/rollback tests in disposable DB.
- FND-03: jointly confirm canonical global, sample frame selection, quaternion/LWH, API response schema and JSON fixtures.
- T01a: import 1 nuScenes mini scene, verify 6 RGB IDs/poses/timestamps, devkit round-trip. T01b: idempotent metadata import.
- T02a: workspace + track create + first keyframe; T02b: update/delete/range/version/reload; test transaction.
- T03a: actual 3D cuboid and shared draft + orthos; T03b: persistent track sidebar, navigation, timeline. T04/T04P geometry can develop in parallel against fixtures.

## Milestones and gates (no estimated dates)

M0 foundation: installs, demo, contracts, Supabase dev migration. M1 vertical slice: create one confirmed cuboid, jump, correct preview for all tracks, add second anchor, persist/reload. M2 geometry + UI: all propagation, RGB clipping/projection, simultaneous orthos/editor. M3 QC, export, event logs, all acceptance. M4 benchmark after CVAT feature parity + quality threshold freeze. Smart Jump not included. Record blockers, owner and acceptance IDs in issues; never mark Done solely from scaffold.
