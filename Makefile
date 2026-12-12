.PHONY: setup backend frontend test test-backend test-frontend build compose db-check migrate openapi
setup:
	cd backend && uv sync --frozen --extra dev
	cd frontend && npm ci
backend:
	cd backend && uv run uvicorn app.main:app --reload
frontend:
	cd frontend && npm run dev
test: test-backend test-frontend
test-backend:
	cd backend && uv run --extra dev pytest -q
test-frontend:
	cd frontend && npm test
build:
	cd frontend && npm run build
compose:
	docker compose up --build
db-check:
	cd backend && uv run python -m app.infrastructure.database.check
migrate:
	cd backend && uv run alembic upgrade head
openapi:
	cd backend && uv run python ../scripts/export_openapi.py
	cd frontend && npm run generate:api
