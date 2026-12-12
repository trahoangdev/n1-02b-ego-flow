# FND-02 — kiểm tra Supabase dev ngày 12/12/2026

Base tích hợp: `dev` tại `267b660`, cộng FND-01/03 (`efcb2d9`). Không đổi migration `0001_initial`; không chạy migration hoặc commit dữ liệu vào Supabase.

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

## Phần deployment còn lại

URL hiện có trên máy kết nối bằng role có quyền quản trị. Kiểm tra read-only cho thấy hai role `egoflow_app` và `egoflow_metadata_import` chưa tồn tại; runtime chưa đạt least privilege. Chưa tạo role, đặt password, áp grant hoặc đổi `.env` thật trong lượt kiểm tra này. Administrator phải provision hai LOGIN role không elevated, áp script grant trong một transaction, cập nhật runtime URL an toàn rồi chạy `--runtime-role` trước khi đóng gate FND-02 về môi trường.

CI kiểm tra policy trên database tạm có thể xác nhận code grant/rollback; không được diễn giải kết quả CI thành bằng chứng đã cấu hình đúng role trên Supabase dev. Giữ API annotation fail-closed cho tới khi T02 cung cấp repository và transaction thực tế.
