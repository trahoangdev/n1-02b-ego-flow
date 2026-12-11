# AGENTS.md — EgoFlow

Hướng dẫn bắt buộc cho lập trình viên và AI coding agents làm việc trong repository.
Project: G05-T039 · N1-02B · Proposal v0.6 · Architecture v1.1 (Supabase).

## 1. Đọc trước khi sửa code

- `docs/proposal-v0.6.md`: yêu cầu nguồn, không tự ý chỉnh sửa.
- `docs/business-rules.md`: invariant nghiệp vụ và phạm vi MVP.
- `docs/architecture.md`, `docs/data-contract.md`, `contracts/coordinate-conventions.md`: ranh giới module và giao thức.
- `docs/backlog.md`, `docs/acceptance-tests.md`, `docs/implementation-status.md`: task, điều kiện nghiệm thu, trạng thái thật.
- Khi sửa database: đọc `docs/database-design.md`, `docs/supabase.md`. Khi benchmark: đọc `docs/benchmark.md`.
- Nếu tài liệu thiết kế mâu thuẫn proposal, dừng phần thay đổi gây mâu thuẫn, nêu vấn đề và xin quyết định. Không âm thầm mở rộng phạm vi. `docs/decisions/` ghi nhận các lựa chọn kỹ thuật, không thay thế yêu cầu nghiệp vụ.

## 2. Kiến trúc và ranh giới

- Monorepo: React/TypeScript/Vite/Three.js/R3F/Drei; FastAPI Python 3.12; NumPy/SciPy; Supabase PostgreSQL qua SQLAlchemy 2; Alembic là nguồn migration duy nhất.
- Frontend feature-based. Zustand dành cho UI/draft/selection; TanStack Query giữ server cache; point cloud dùng binary và typed arrays, không đưa vào React state từng điểm.
- Backend API -> application services -> domain; infrastructure cung cấp adapters/repositories. Domain geometry/propagation/QC thuần, không import FastAPI, SQLAlchemy hoặc I/O.
- FastAPI là thẩm quyền duy nhất ghi annotation và áp dụng lifecycle/propagation. Frontend không dùng Supabase Data API để bypass nghiệp vụ.
- Một cuboid dùng chung cho perspective, Top/Front/Side và sáu camera. Tính hình học render ở client; Python là reference; đối chiếu chung fixtures. Không gửi API theo từng lần di chuyển chuột.

## 3. Invariants không được phá

1. Track ID ổn định, duy nhất, không tái sử dụng; track list độc lập với frame. `selected_track_id` giữ khi điều hướng trong cùng scene/workspace.
2. Một `(track_id, frame_id)` có tối đa một annotation hiện hành. Mốc xác nhận chỉ đến từ thao tác explicit Set Keyframe (hoặc tạo track đầu tiên), không từ QC/navigate/draft.
3. Khi xem frame, xét mọi track hợp lệ: ưu tiên nhãn hiện có; nếu thiếu, tạo Preview từ keyframe xác nhận gần nhất tại hoặc trước frame đích. Preview là giả định vật thể đứng yên trong global, không phải tracking; không lưu DB, không export, không chạy QC nhãn, không dùng làm mốc lan truyền.
4. Điều kiện hai mốc xét riêng từng track. Nội suy theo timestamp; ngoại suy giới hạn `min(scene_last, end_frame nếu có, K2 + (K2-K1))`. Không lan truyền từ nhãn dự đoán. Preview được phép ngoài vùng ngoại suy trong phạm vi tồn tại; không tự sinh nhãn frame đã bỏ qua.
5. Sửa/thêm/xóa mốc chỉ tính lại đoạn ảnh hưởng của track đó; không ghi đè mốc xác nhận. Thu hồi nhãn vượt giới hạn. Khi chỉ còn một mốc thu hồi toàn bộ nhãn sinh. Xóa mốc cuối phải được từ chối hoặc yêu cầu Delete Track rõ ràng.
6. `end_frame` inclusive, nullable = chưa biết kết thúc; không suy ra Outside từ ít điểm/thiếu nhãn. Mốc xác nhận sau end mới là xung đột phải giải quyết, không tự xóa. MVP một khoảng tồn tại liên tục.
7. Global là canonical. LWH, mét, radian, timestamp microseconds, quaternion wxyz. Three.js/SciPy xyzw ở adapter. Transform cả center và orientation; không bù ego hai lần.
8. 6 camera vật lý có timestamp/pose/calibration riêng. Cắt 12 cạnh qua near plane/FOV và biên ảnh; không vẽ overlay nếu thiếu dữ liệu. Không tự tạo nhãn 2D độc lập. Hiện rõ giả định vật thể không đổi giữa timestamp LiDAR-camera.
9. QC đếm điểm chỉ là tín hiệu nghi ngờ. Acknowledge, Resolve và Set Keyframe độc lập. Cảnh báo gắn revision; khi annotation sửa/thu hồi, cảnh báo cũ obsolete/cập nhật. Không warning != nhãn chính xác.
10. Export chỉ annotation chính thức và kiểm tra độ đầy đủ/ID/range/review. Ground truth nuScenes chỉ vào benchmark/test reference, không phục vụ annotator hoặc thuật toán ở frame mục tiêu.

## 4. Cách làm việc

- Mỗi PR gắn T01–T08/T04P và acceptance IDs liên quan; một thay đổi có phạm vi nhỏ, không sửa file ngoài task không cần thiết. Không ghi nhận một task Done chỉ vì đã tạo file hoặc fixture.
- Đọc code trước khi thay đổi; tái sử dụng contracts và conventions. Nếu sửa API/schema, cập nhật Pydantic, OpenAPI, TS types, migration, docs và tests trong cùng PR. Không sửa migration đã được áp dụng; tạo revision mới.
- Write use case phải kiểm tra workspace/scene, keyframe range, finite geometry, revision và transaction. Repository không commit riêng. Khi tính QC lâu, chỉ ghi kết quả nếu revision còn đúng; không giữ DB transaction mở qua I/O dài.
- Không thực hiện write DB thật, xóa dữ liệu, import dataset lớn, migration trên shared/prod, push hoặc deploy nếu chưa có quyền và môi trường rõ ràng. Demo mặc định read-only, không cần credential.
- Không hard-code secret, token, đường dẫn máy cá nhân. Không commit `.env`, file dataset, raw ground truth, logs có PII, output benchmark cá nhân hoặc node_modules/.venv.
- Không thêm microservices, Redis/Celery, GPU training, 3D SOT/Smart Jump, Auth/Realtime hoặc dependency lớn trừ khi có quyết định rõ. Chức năng chưa xong trả 501 hoặc UI trạng thái pending, không giả lập thành công.

## 5. Kiểm thử và bàn giao

- Backend: `cd backend && uv run --extra dev pytest -q`.
- Frontend: `cd frontend && npm test && npm run build`; E2E: backend demo đang chạy, `npx playwright install chromium` rồi `npm run test:e2e`.
- API: `make openapi` (hoặc chạy hai lệnh tương ứng trong README); cập nhật snapshot/TS generated types khi schema thay đổi.
- Migration review offline: `cd backend && DATABASE_URL=postgresql://example:example@localhost:5432/postgres uv run alembic upgrade head --sql`. Không dùng URL giả để kết nối thật.
- Acceptance TR-01..TR-13, CAM-01..CAM-05 cần fixture xác định trước rồi nuScenes integration. Benchmark chỉ sau parity và acceptance.
- Trước khi bàn giao: nêu file đã đổi, task/test ID, test đã chạy/kết quả thật, phần chưa test và quyết định kỹ thuật mới. Không bịa metric, không nói đã hoàn thành MVP khi chưa đủ gate.

## 6. Ngôn ngữ

Code, tên file và API dùng English snake_case/PascalCase phù hợp Python/TS. Tài liệu và báo cáo nhóm ưu tiên tiếng Việt, giữ thuật ngữ chuyên ngành. Dùng UTF-8. Không commit dependency lock giả; chạy cài đặt thực rồi commit lockfile được sinh.
