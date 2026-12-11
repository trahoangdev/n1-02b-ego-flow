# Kiến trúc EgoFlow — v1.1 (Supabase)

Trạng thái: đề xuất kỹ thuật đã cập nhật theo yêu cầu chuyển DB sang Supabase; chưa phải quyết định đã kiểm chứng trên repository sản phẩm. Proposal v0.6 là nguồn yêu cầu; thư viện, schema và runtime dưới đây là quyết định thiết kế starter.

## 1. Stack và lý do

| Layer | Stack | Trách nhiệm |
|---|---|---|
| Frontend | React 19, TypeScript 5.8, Vite 6, Tailwind 4 | SPA, UI annotation, không SSR |
| 3D | Three.js, R3F 9, Drei 10 | WebGL, point cloud, camera, editor |
| Camera | Canvas 2D + TS geometry (planned) | Overlay 8 đỉnh/12 cạnh, clip/pan/zoom |
| State | Zustand + TanStack Query | Draft/selection vs server cache |
| Backend | Python 3.12 + FastAPI + Pydantic | REST, validation, workflow |
| Geometry | NumPy 1.26, SciPy | SE(3), SLERP, extrapolation, QC |
| Dataset | nuScenes metadata adapter + optional devkit | Sample frames; devkit reference/evaluation |
| DB | Supabase PostgreSQL, SQLAlchemy 2, Psycopg 3, Alembic | Persistence, integrity, transactions |
| Storage | Dataset local read-only | LiDAR/RGB, không đưa blobs vào DB |
| Test | pytest, Vitest, Playwright | Unit, integration, acceptance |
| Delivery | Docker Compose, Nginx, GitHub Actions | Hai app containers; cloud DB riêng |

Python 3.12 tương thích với devkit; NumPy <2 theo ràng buộc devkit. R3F 9 ghép React 19. Không tuyên bố đây là phiên bản mới nhất. Khoảng phiên bản trong manifests cần lock sau lần cài thành công. shadcn/ui là tùy chọn UI primitives, chưa cài trong starter.

## 2. Container và module

```mermaid
flowchart TB
  Browser[React workspace / WebGL / Canvas] <-->|REST JSON + binary| API[FastAPI routers]
  API --> Services[Application services / unit of work]
  Services --> Domain[Pure domain geometry / propagation / QC]
  Services --> Repo[SQLAlchemy repositories]
  Services --> Loader[Dataset adapter]
  Repo --> DB[(Supabase Postgres private schema)]
  Loader --> FS[(Local nuScenes read-only)]
  Browser --> UI[Zustand UI + Query cache]
  Eval[Offline benchmark evaluator] --> GT[(nuScenes reference labels)]
  Eval --> Results[(Export + metrics)]
```

Monorepo, client-server, modular monolith phân lớp thực dụng. Không gọi trực tiếp domain từ router để thực hiện write workflow. Domain không import I/O hay ORM. Geometry ở Python là reference; frontend TS phục vụ feedback nhanh. Mọi phép biến đổi dùng contracts/fixtures chung.

## 3. Frontend

`features/` gồm dataset, viewer, camera, cuboid, tracks, timeline, annotations, qc, export, benchmark; `stores/` quản lý scene/frame/selection/draft, `shared/geometry/` chứa toán render, `shared/api/` tập trung network. Viewer LiDAR Z-up; có 3 góc nhìn trực giao bổ sung và 6 RGB. R3F `BufferGeometry`, typed arrays, không JSON từng điểm. Tránh tạo geometry/texture lại mỗi render; dispose khi rời frame. Query key phải có scene/frame/workspace cần thiết; abort request cũ, không dùng placeholder frame cũ khi nhảy. Preview chỉ được lấy từ server frame result; lựa chọn track không chi phối danh sách render. Tại frame change, draft chưa xác nhận phải discard hoặc yêu cầu quyết định, không tự lưu.

## 4. Backend

- API: validate shape, route, status, auth sau này; trả JSON/binary.
- Services: chọn dataset, enforce scope, track lifecycle, orchestration preview/propagation/QC, export/logging.
- Domain: entity cuboid, geometry, planner, interpolation, extrapolation, point-count (pure). Các hàm reference có test nhưng không thay thế use case.
- Infrastructure: PostgreSQL metadata/session/repositories, nuScenes adapter, file storage. SQLAlchemy Core metadata trong starter; repositories có thể dùng Core/ORM nhưng không duplicate schema.

### Set Keyframe (thiết kế mục tiêu)

```mermaid
sequenceDiagram
  participant U as Annotator
  participant F as Frontend
  participant A as FastAPI service
  participant D as Supabase
  U->>F: Set Keyframe (explicit)
  F->>A: PUT keyframe + expected_track_revision
  A->>A: Validate scope, geometry and lifecycle
  A->>D: Load/lock track, verify revision
  A->>A: Recompute affected segments using confirmed anchors
  A->>D: Commit anchor + generated delta + revision + obsolete QC
  A-->>F: Updated track revision / annotations / QC state
  Note over A,D: QC may compute after commit; discard stale results
  F->>F: Invalidate affected cache; keep selected track
```

Không giữ transaction trong lúc đọc nhiều LiDAR files. T05 có thể tính candidate trước transaction rồi kiểm tra revision/lock khi commit, hoặc tính hình học ngắn trong transaction. Atomic: anchor, labels/retractions, track revision, invalidation QC. QC run sau commit đồng bộ trong request cho workload nhỏ hoặc job có trạng thái nếu đo thấy chậm; khi ghi QC kiểm tra annotation ID/revision. Không trả trạng thái QC hoàn tất nếu chưa chạy. Dùng optimistic version + `SELECT ... FOR UPDATE`; nếu revision đổi trả 409, client reload, không last-write-wins.

## 5. Deployment / NFR

Browser -> same-origin Nginx -> FastAPI -> Supabase TLS. Local file volume read-only, exports riêng. Dev dùng Vite proxy. Dữ liệu dataset không lưu DB; DB chỉ metadata/annotation/QC/log. Số kết nối pool nhỏ, không nhúng credentials vào browser. Starter chưa Auth, chỉ local/team-controlled, không triển khai public. Nếu public: bổ sung identity, authorization từng workspace/scene, TLS gateway, audit/rate limit. Performance metrics phải đo trước khi tăng cache/worker/queue. Cloud DB latency là yếu tố benchmark.

## 6. Links và source

- Proposal §3, §6, §7: [source](proposal-v0.6.md).
- [Supabase connection](https://supabase.com/docs/guides/database/connecting-to-postgres).
- [R3F installation](https://r3f.docs.pmnd.rs/getting-started/installation).
- [nuScenes devkit installation](https://github.com/nutonomy/nuscenes-devkit/blob/master/docs/installation.md), [requirements](https://github.com/nutonomy/nuscenes-devkit/blob/master/setup/requirements/requirements_base.txt).
