# EgoFlow

**Keyframe-based Semi-automatic 3D Cuboid Annotation with Ego-motion Compensation**

G05-T039 · N1-02B · Proposal v0.6 · Architecture v1.1 / Supabase · Starter v0.1.0

EgoFlow hướng đến giảm thời gian và thao tác gán nhãn LiDAR 3D, giữ Track ID nhất quán, dùng ego-pose + keyframe để lan truyền cuboid và QC chủ động. Người gán nhãn chịu trách nhiệm nghiệm thu cuối cùng.

## Hiện có gì?

- Backend FastAPI read-only: health, scene/frame metadata, point cloud binary, camera metadata và ảnh khi có dataset.
- Demo giả lập 13 frame không cần dataset, tài khoản hoặc DB; có sườn giao diện React, điều hướng frame, perspective viewer và sáu ô RGB (demo không có ảnh thật).
- Adapter nuScenes đọc các bảng metadata sample-keyframe, không đọc `sample_annotation.json`. Đã kiểm tra bằng fixture tự tạo, chưa chạy trên nuScenes thật.
- Reference geometry: SE(3), quaternion, interpolation, extrapolation, frame bounds, point-in-box, point projection. Chưa có luồng lưu/lan truyền end-to-end, clipping cạnh, cuboid editor hoàn chỉnh, QC notification hoặc benchmark.
- SQLAlchemy metadata + Alembic migration đầu tiên (9 bảng nghiệp vụ); kết nối Supabase cấu hình sẵn nhưng **chưa migrate hoặc connect DB thật**. Route annotation chưa triển khai trả 501.
- AGENTS, tài liệu thiết kế, acceptance, backlog, Docker Compose và CI.

Xem trạng thái chi tiết tại [Implementation status](docs/implementation-status.md). Không dùng demo để báo cáo kết quả benchmark.

## Yêu cầu

- Python **3.12**; [uv](https://docs.astral.sh/uv/) (hoặc venv/pip).
- Node.js **22**, npm. Docker Compose tùy chọn.
- Trình duyệt desktop có WebGL. Supabase Cloud và nuScenes mini chỉ cần ở giai đoạn tích hợp.

### Chạy local (không cần Supabase)

Từ thư mục gốc, sao chép `.env.example` thành `.env` (`cp .env.example .env` trên macOS/Linux; `Copy-Item .env.example .env` trên PowerShell); giữ `DATASET_MODE=demo` và `DATABASE_URL` rỗng.

Terminal 1:

```bash
cd backend
uv sync --frozen --extra dev
uv run --frozen uvicorn app.main:app --reload
```

Terminal 2:

```bash
cd frontend
npm ci
npm run dev
```

- Workspace: http://localhost:5173
- Swagger: http://127.0.0.1:8000/docs
- Health: http://127.0.0.1:8000/api/v1/health

Hoặc dùng pip trong virtual environment Python 3.12: `cd backend`, `python -m venv .venv`, kích hoạt venv theo OS, `python -m pip install -e '.[dev]'`, `uvicorn app.main:app --reload`.

### Chạy Docker

```bash
# Đảm bảo đã có .env từ .env.example
mkdir -p data/raw data/exports
docker compose up --build
```

Mở http://localhost:3000. Docker không khởi tạo PostgreSQL local, cũng không tự chạy migration. Cổng bind loopback; không public starter (chưa có Auth). Frontend proxy /api qua Nginx; dev proxy qua Vite. Dataset mount read-only.

### Kết nối Supabase (khi cần)

Đọc [Supabase setup](docs/supabase.md) trước. Tạo project dev riêng, dùng Connect → Direct hoặc Session pooler 5432. Điền DATABASE_URL trong `.env` backend, không đưa vào biến VITE_*. Chạy bootstrap schema bằng tài khoản được phép, kiểm tra kết nối, review SQL và chạy migration có chủ đích. Không cần Supabase để chạy demo; schema DB chưa được nối với annotation API.

### Dùng nuScenes mini

Tải hợp lệ từ [nuScenes](https://www.nuscenes.org/download). Giải nén vào `data/raw/nuscenes/` với `samples/`, `sweeps/`, `maps/`, `v1.0-mini/`. Đặt `DATASET_MODE=nuscenes`, `DATASET_ROOT=./data/raw/nuscenes`, `NUSCENES_VERSION=v1.0-mini`, restart backend. Dùng sample keyframes có LiDAR_TOP; chưa hỗ trợ sweep interpolation. `uv sync --extra dev --extra dataset` để cài devkit phục vụ kiểm tra reference. Không commit dữ liệu.

## Kiểm thử và contracts

```bash
cd backend
uv run --extra dev pytest -q
# Sau khi quay về thư mục gốc:
cd ../frontend
npm test
npm run build
```

E2E: chạy backend demo; trong frontend `npx playwright install chromium` và `npm run test:e2e`.

Từ root `make openapi` sinh `contracts/openapi.json` và `frontend/src/shared/api/generated.ts`. Nếu không dùng Make, chạy `uv run --frozen python ../scripts/export_openapi.py` trong backend rồi `npm run generate:api` trong frontend. Commit cả hai file khi API thay đổi. Các response annotation chưa triển khai vẫn là contract dự kiến; không coi generated types là bằng chứng endpoint đã hoạt động.

`backend/uv.lock` và `frontend/package-lock.json` đã được commit (FND-01/03). Dùng Python 3.12, Node 22, `uv sync --frozen --extra dev` và `npm ci` để tái lập dependencies. CI chạy test/build từ lockfile và kiểm tra drift OpenAPI/TS generated types. Chỉ cập nhật lockfile có chủ đích khi đổi dependencies; không sinh lại lock để bỏ qua lỗi cài đặt.

## Cấu trúc

```text
egoflow/
  AGENTS.md                    # quy tắc bắt buộc cho agent & dev
  frontend/                    # feature-based React workspace
  backend/                     # FastAPI, services, domain, infrastructure
  contracts/                   # OpenAPI, coordinate conventions, fixtures
  data/                        # dataset local, cache và exports (gitignored)
  benchmarks/                  # quy trình, cấu hình, evaluator/adapter backlog
  docs/                        # source proposal, thiết kế, backlog, ADR
  scripts/                     # bootstrap Supabase, generate contracts
  infra/                       # deployment notes
  .github/workflows/ci.yml     # CI skeleton
  docker-compose.yml
  .env.example
  Makefile
```

## Tài liệu chính

| Tài liệu | Nội dung |
|---|---|
| [Proposal v0.6](docs/proposal-v0.6.md) | Nguồn yêu cầu của nhóm, giữ nguyên nội dung; hai ảnh tham chiếu chưa được cung cấp |
| [Architecture](docs/architecture.md) | Tech stack, ranh giới, transaction, UI/render |
| [Business rules](docs/business-rules.md) | Track, Preview, keyframe, propagation, QC |
| [Data contract](docs/data-contract.md) | Dữ liệu LiDAR/camera/annotation và API types |
| [Coordinate conventions](contracts/coordinate-conventions.md) | SE(3), quaternion, timestamp, projection |
| [API specification](docs/api-specification.md) | API đã hoạt động vs dự kiến |
| [Database design](docs/database-design.md) | Schema và integrity |
| [Supabase](docs/supabase.md) | Kết nối, quyền, migration, TLS |
| [Backlog](docs/backlog.md) | T01–T08/T04P, dependency, owner TBD |
| [Acceptance](docs/acceptance-tests.md) | TR-01..TR-13, CAM-01..CAM-05 |
| [Benchmark](docs/benchmark.md) | CVAT parity, metrics, ground truth isolation |
| [Development](docs/development.md) | Workflow Git, test, CI, DoD |
| [ADRs](docs/decisions/README.md) | Lựa chọn kiến trúc và đánh đổi |

## Bắt đầu phát triển

1. T01/T02: chốt dataset, data contract, track lifecycle + schema và kiểm thử biến đổi.
2. T03/T04/T04P: vertical slice xem/chỉnh cuboid, Preview và projection sáu camera.
3. T05/T06/T07: propagation per track, QC, save/export và logging.
4. T08: acceptance đầy đủ, kiểm tra parity CVAT, benchmark.

Không có Git history, license hoặc tài khoản đã cấu hình trong gói này. Nhóm chọn license/quyền truy cập repo và commit sau review. Trước khi mở PR, đọc `AGENTS.md`.
