# Implementation status — Starter v0.1.0

> Báo cáo starter dưới đây là lịch sử tại thời điểm khởi tạo. Kết quả FND-01/03 sau tích hợp `dev` có T03 nằm tại [foundation validation](validation/fnd-01-03.md); không dùng các số liệu và mô tả frontend starter dưới đây làm trạng thái hiện tại.

> FND-02: xem [Supabase dev validation](validation/fnd-02.md) cho kết quả schema/constraint/rollback thực tế và phần runtime role còn chưa cấu hình. CI database tạm không chứng minh least privilege trên Supabase dev.

This is a repository foundation, not the completed EgoFlow MVP. No real Supabase project or existing repository was supplied. No data or credentials were connected, no migration was applied, no GitHub repository created or push performed. The source proposal is preserved byte-for-byte. The two referenced image files are not available in the supplied Markdown attachment.

## Implemented in starter

| Area | Status / evidence |
|---|---|
| Backend demo API | Tested with FastAPI TestClient; 13 synthetic frames, 5,000 points/frame, six camera slots (no RGB data in demo). |
| nuScenes reader | Tested using constructed metadata fixture, distinct camera pose/timestamp, binary XYZI conversion, missing camera entries; not run on real nuScenes or checked against devkit. |
| Geometry | Pure reference transform, interpolation, extrapolation, bounded frame plan, preview source, rotated point count, point projection. T05 adds a pure per-track propagation engine and an isolated in-memory operator fixture; PostgreSQL persistence remains T02. |
| Database | SQLAlchemy metadata, 9 tables, initial frozen Alembic revision, private schema bootstrap; generated offline SQL successfully, live PostgreSQL constraints/migration/role privileges not tested. |
| Frontend | Source scaffold: read-only perspective workspace, scene/frame navigation, camera panels; no editor, orthos or annotation state yet. TS syntax/transpile checked only. |
| Annotation API | T04 all-track frame view returns existing labels, bounded generated labels and read-only Preview; T05 keyframe add/edit/remove and end-frame reduction run through the API when an `AnnotationStore` is injected. Default demo remains read-only and write routes stay 501 until T02 persistence/transaction is connected. T06/T07 still 501. |
| Docs/contracts | Proposal, AGENTS, architecture, API, DB/Supabase, conventions, acceptance, backlog, benchmark, ADRs, OpenAPI and analytic fixtures. |
| Deployment | Dockerfiles/Compose/Nginx and CI config; not built/executed here. |

## Verification in generation environment

- `python -m pytest -q` in backend: **15 passed**. Tests ran using installed Python 3.13.5 with NumPy 2.3.5, SciPy 1.17.0, FastAPI 0.128.2, SQLAlchemy 2.0.50. Target runtime is Python 3.12 with versions specified in pyproject, including NumPy <2 for devkit. Repeat tests in target env before merge. This is not a validated lockfile or dependency solve.
- `alembic upgrade head --sql` with placeholder URL: success; SQL generated, no DB connection. Bootstrap schema is prerequisite for live run. Migration execution and constraints on real Postgres remain pending.
- OpenAPI snapshot generated; JSON/TOML/YAML syntax parsed; proposal byte identity and all 18 acceptance IDs checked.
- TypeScript transpile/syntax check using globally installed TypeScript: no syntax diagnostics. Not a dependency-aware typecheck or build.
- npm registry DNS unavailable in generation environment. Frontend dependencies, npm lockfile, Python uv lockfile, Vitest, Playwright, Docker build and real dependency resolution were not verified. First developer must install/lock, run full CI, fix incompatibilities if any, and commit lockfiles. No fake lockfiles generated.
- All TR-01..TR-13 and CAM-01..CAM-05 remain **pending end-to-end**. No benchmark results or claimed improvement.

## Next work

Xem [bàn giao Dataset và Camera Projection](camera-validation.md) để theo dõi kết quả riêng của T01a, T01b và T04Pa–c trên nhánh triển khai.

See `backlog.md`: FND-01/02/03, then T01/T02. Review the source proposal, schema, data contract and design assumptions with the group. Full MVP requires actual cuboid editor, orthographic views, all-track Preview, persistence, propagation delta, 6-camera overlay including clipping, QC, export, logging, real dataset integration and CVAT benchmark parity. Do not enable public deployment until auth/ACL and security reviewed.
