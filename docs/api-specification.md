# REST API — /api/v1

OpenAPI snapshot: `contracts/openapi.json`; Swagger `/docs`. Current health and dataset routes are functional code; annotation routes reserve URL/request contract and return HTTP 501. No auth/permissions implemented yet; local read-only only.

| Method | Route | Status in starter |
|---|---|---|
| GET | /health | 200 liveness, reports mode and annotation disabled; not DB readiness |
| GET | /scenes | list scenes |
| GET | /scenes/{scene_id}/frames | ordered frames |
| GET | /frames/{frame_id} | LiDAR + camera metadata |
| GET | /frames/{frame_id}/pointcloud | binary XYZI |
| GET | /frames/{frame_id}/cameras | camera list |
| GET | /frames/{frame_id}/cameras/{channel}/image | JPEG if available |
| GET | /workspaces/{workspace_id}/tracks | 501 T02 |
| POST | /tracks | 501 T02, create track+first anchor atomically |
| GET | /tracks/{track_id}/keyframes | 501 T02 |
| PUT | /tracks/{track_id}/keyframes/{frame_id} | T05 bounded recompute + T02 store; 501 when no store is injected |
| DELETE | /tracks/{track_id}/keyframes/{frame_id}?expected_track_revision=... | T05 bounded recompute + T02 store; 501 when no store is injected |
| PATCH | /tracks/{track_id} | T05 end-frame reduction + T02 store; 501 when no store is injected |
| DELETE | /tracks/{track_id}?expected_track_revision=... | 501 explicit track deletion |
| GET | /workspaces/{workspace_id}/frames/{frame_id}/annotations | T04 all-track annotations + transient Preview; read-only demo fallback |
| GET | /workspaces/{workspace_id}/warnings | 501 T06 |
| PATCH | /warnings/{warning_id} | 501 T06 |
| POST | /workspaces/{workspace_id}/export | 501 T07 |
| POST | /benchmark/events | 501 T07 |

### Design notes for next slices

- Workspace CRUD/seed/import, review command, export format and benchmark run start/end APIs must be specified T02/T07. Do not claim save works until integration test against DB. Scope mutation by resolved workspace; reject cross-scene frame and deleted track. Auth when enabled must check workspace ACL server-side.
- HTTP 422 for invalid schema; 404 unknown resource; 409 revision/range conflict; 503 missing dataset/DB temporarily unavailable. Planned error envelope `{detail:{code,message}}` for business errors; actual FastAPI validation shape may differ. 501 body `{detail:{code:"NOT_IMPLEMENTED",task:"T02"}}`. No success-looking mock data from pending endpoints.
- Keyframe update: expected revision and whole geometry, recompute affected delta within one service, response track revision + changed/retracted frame IDs + QC state (design TBD). Repeat same confirm with stale revision -> 409; client reload, don't silently overwrite.
- All scene/frame keys in requests refer to dataset metadata, not arbitrary paths. Binary route returns `X-Point-Count` + `X-Point-Layout`. Image route only known channels. No reference-label endpoint.
- `GET frame annotations` has no selected_track filter; return every eligible track, including Preview; client applies visibility/highlight. Keep Preview separate from official annotation response.
- T05 write responses return `track_revision`, `changed`, `retracted` and `qc_obsoleted`. Stale revisions and unresolved anchor/end-frame conflicts return 409 `{detail:{code,message,...}}`. Writes depend on the `AnnotationStore` protocol; Phong's T02 PostgreSQL adapter/transaction replaces the isolated in-memory adapter without changing propagation code.
