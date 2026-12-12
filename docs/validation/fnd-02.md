# FND-02 — kiểm tra Supabase dev ngày 12/12/2026

Base kiểm tra code: `dev` tại `267b660`, cộng FND-01/03 (`efcb2d9`). Cấu hình role dev thực hiện sau khi PR #3/#4 được merge tại `ca628af`, với quyền của chủ dự án. Không đổi migration `0001_initial`; không chạy migration hoặc commit dữ liệu annotation/metadata vào Supabase. Chỉ CREATE ROLE và GRANT/REVOKE được commit để cấu hình quyền.

## Thay đổi

- DB check dùng transaction read-only và trả exit code khác 0 khi thiếu schema/bảng, sai Alembic head hoặc PUBLIC có schema USAGE.
- `--runtime-role` kiểm tra cả quyền hiệu lực trên bảng và thuộc tính role; kết nối được bằng role admin không đồng nghĩa runtime đạt least privilege.
- Script grant từ chối role chưa tồn tại hoặc có thuộc tính elevated, thu hồi quyền trực tiếp dư trước khi cấp đúng policy. Runtime được SELECT `alembic_version` để kiểm tra readiness.
- Test role/grant cần `EGOFLOW_TEST_ROLE_DDL_ALLOWED=1`, chỉ dành cho DB disposable. CI có PostgreSQL 16 riêng, bootstrap và chạy Alembic/test mà không dùng secret Supabase.

## Bằng chứng local và Supabase

Môi trường Python 3.12.14, dependencies từ `uv.lock` bằng `uv sync --frozen --extra dev`.

| Kiểm tra | Kết quả |
|---|---|
| Toàn bộ backend, không cấu hình test DB | 27 passed, 3 skipped |
| Toàn bộ backend với Supabase dev được chủ dự án cho phép test rollback | 29 passed, 1 skipped (role/grant mutation) |
| Schema/readiness read-only | Đủ 9 bảng nghiệp vụ, Alembic `0001_initial`, PUBLIC không có schema USAGE |
| Constraint/transaction | Duplicate track/frame, Preview source, size không hợp lệ, cross-scene FK bị từ chối; lỗi nhiều bước rollback cả track và annotation |
| Dataset metadata import | Replay không tạo bản ghi trùng; lỗi giữa chừng rollback; dữ liệu test không được commit |
| OpenAPI regeneration | Không drift; không thay đổi API nghiệp vụ |

Frontend code và lockfiles không khác FND-01/03: xem [kết quả Node 22, build và E2E](fnd-01-03.md). Kiểm tra SQL offline cũng có trong test foundation. Những kiểm tra này hỗ trợ integrity cho TR-07/TR-10; không thay thế nghiệm thu save/export hoặc track lifecycle end-to-end.

## Hoàn tất cấu hình Supabase dev

Ngày 12/12/2026, chủ dự án cho phép tạo hai role, áp quyền tối thiểu và cập nhật `.env` trên Supabase dev. Đã tạo `egoflow_app` và `egoflow_metadata_import` với LOGIN, NOINHERIT và không SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS/REPLICATION. Cấp CONNECT, áp `scripts/grant_roles.sql` trong một transaction; không thay đổi schema hoặc chạy migration.

`.env` dev đã được cập nhật: `DATABASE_URL` dùng runtime, `MIGRATION_DATABASE_URL` giữ kết nối quản trị trước đó, `METADATA_IMPORT_DATABASE_URL` giữ credential importer để dùng riêng cho tiến trình import. Giữ nguyên host/session-pooler, project suffix, TLS và các cấu hình khác. Mật khẩu sinh ngẫu nhiên, chỉ lưu local trong file bị gitignore. Có bản sao `.env` trước thay đổi cũng bị gitignore. Không ghi credential vào source, PR hoặc evidence.

| Kiểm tra bằng credential mới trên Supabase dev | Kết quả |
|---|---|
| Runtime đăng nhập riêng, schema và Alembic head | PASS, đủ 9 bảng, `0001_initial` |
| Runtime: toàn bộ policy quyền hiệu lực trên 10 bảng gồm Alembic | PASS, không thiếu hoặc dư quyền |
| CLI `database.check --runtime-role` với URL mới | PASS, exit 0, PUBLIC USAGE false |
| Runtime: tạo workspace/track/annotation, sửa và xóa annotation | PASS trong transaction rollback |
| Runtime: duplicate track/frame | Bị từ chối, SQLSTATE 23505 |
| Runtime: ghi metadata, xóa track vật lý, CREATE TABLE | Cả 3 bị từ chối, SQLSTATE 42501 |
| Importer đăng nhập riêng, toàn bộ policy quyền trên 10 bảng | PASS, chỉ SELECT/INSERT trên scene/frame/camera |
| Importer: nhập fixture 1 scene/1 frame/1 camera, chạy lại | Lượt đầu 1/1/1; lượt hai 0/0/0; rollback toàn bộ |
| Importer: đọc track, UPDATE/DELETE metadata, CREATE TABLE | Cả 4 bị từ chối, SQLSTATE 42501 |
| Kết nối quản trị xác minh sau rollback | Không còn dòng test nào trong cả 6 bảng liên quan; không có bảng test DDL |

FND-02 hoàn tất trong phạm vi môi trường dev này: schema, hai role, quyền hiệu lực, transaction rollback và phân tách credential đã được kiểm chứng thực tế. Không suy rộng thành production readiness. Giữ API annotation fail-closed cho tới khi T02 cung cấp repository và transaction thực tế; TR-07/TR-10 end-to-end và toàn bộ MVP vẫn pending.
