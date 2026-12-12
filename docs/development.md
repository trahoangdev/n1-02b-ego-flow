# Development workflow

## Setup và working agreement

Xem root README. Python 3.12, Node 22, uv/npm. Tạo `.env` local, không commit. Chạy demo trước, sau đó adapter nuScenes, Supabase dev riêng. Không chạy write migration tự động. Lockfiles đã được commit; cài bằng `uv sync --frozen --extra dev` và `npm ci`. CI kiểm tra drift OpenAPI và TS generated types. macOS/Linux/Windows WSL đều có thể dùng lệnh tương đương; Makefile optional. Nếu proxy/Vite/CORS lỗi, kiểm tra API 8000, frontend 5173 và environment; Docker browser 3000.

## Git

Khởi tạo repo do nhóm quản lý; branch `main` bảo vệ, feature branches `feat/T04-ego-preview`, `fix/T01-camera-metadata`, `docs/...`. PR mô tả requirement/acceptance ID, changes, tests, screenshot UI nếu có, migration và rollback. Review ít nhất một teammate; không merge schema/convention breaking change khi chưa thống nhất. Không commit `.env`, dataset, build artifacts hay key. `git init` chỉ khi thư mục mới; nếu đã có repo, tạo branch và copy/review diff, không overwrite codebase cũ. Không tự thêm LICENSE nếu chưa thống nhất quyền sở hữu.

## Testing

- Unit: pure geometry + business planner, no DB/network; fixtures analytic, tolerance in coordinate conventions.
- Integration: temporary dev PostgreSQL/schema/fixture with explicit credentials; test transaction, conflict, FK, update/retract. Không target shared DB; no production secrets in CI.
- UI: Vitest pure utilities/store; Playwright with demo first, then real workspace fixture and WebGL supported browser. E2E base route 5173. CI baseline runs unit/build and offline migration; add E2E/real DB once test infrastructure is configured.
- Run `uv run --extra dev pytest -q`, `npm test`, `npm run build`; `ruff check` optional cleanup before enabling lint gate. Generate OpenAPI/TS on API change. Never call acceptance tests passed when just reference unit passed.

## Definition of Done

Code follows AGENTS and contracts; actual functionality (not placeholders), unit/integration/acceptance tests as applicable, errors handled without data leakage, migration reviewed, docs/contract updated, PR reviewed, no secrets/GT. Explicitly state unverified requirements and blockers. Benchmark only after T08 gate.
