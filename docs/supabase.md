# Supabase setup — backend-only

Supabase is managed PostgreSQL, not the API server. React communicates only with FastAPI. Do not upload raw nuScenes blobs to database or use Data API to bypass the annotation workflow.

## 1. Configure project

Create a dedicated development Supabase project (separate from production/shared benchmark data). In Dashboard → Connect choose the real string:

- Direct connection port 5432 if network supports IPv6 (or project IPv4 option); preferred for migrations.
- Session pooler port 5432 for persistent backend on IPv4-only network, as appropriate. Use exact username and host from Connect, never guess pooler host. For migration from IPv4 use session mode if direct unavailable; verify migration compatibility. Avoid transaction mode 6543 in this starter (prepared statements/session semantics).
- Convert scheme to `postgresql+psycopg://` if needed (connection helper does it). URL-encode password. `sslmode=require` default; for production use certificate verification `verify-full` with correct trusted CA/hostname and test it. Runtime pool size=2, max_overflow=1 per process; review project limits before adding workers.

Copy root `.env.example` to `.env` (ignored). Set `DATABASE_URL` for runtime and `MIGRATION_DATABASE_URL` for the separate migration role. Store the importer connection in `METADATA_IMPORT_DATABASE_URL`; use that value as `DATABASE_URL` only in the import process, without changing the application's runtime URL. The importer key is not selected automatically by the application or import script. Never paste real credentials in README/issue/chat, use VITE_ variables, or put service-role key in frontend. No Supabase SDK needed for SQLAlchemy connection. Keep DATASET_MODE=demo if testing without real data.

## 2. Bootstrap schema and migrate (explicit)

Review `scripts/bootstrap_schema.sql`, execute once via SQL Editor or trusted admin client on **dev** project. It creates private schema `egoflow`, revokes default PUBLIC schema privileges. Do not add it to Data API exposed schemas. Disable Data API if unused; do not assume RLS applies to elevated direct connections. Ensure migration user owns/has appropriate schema permissions and can manage `egoflow.alembic_version`. No automatic migration on app start.

From backend using Python env:

```bash
uv run python -m app.infrastructure.database.check
uv run alembic upgrade head --sql > migration-review.sql
# Review generated SQL and target database before applying:
uv run alembic upgrade head
uv run alembic current
```

The connection check uses a read-only transaction to verify the schema, nine tables, Alembic head and absence of PUBLIC schema usage. It exits nonzero when the database is incomplete or inaccessible. Use `uv run --frozen python -m app.infrastructure.database.check --runtime-role` with the runtime URL to also check effective table permissions and reject elevated role attributes or schema CREATE access. A successful admin connection is not a least-privilege runtime check. Offline SQL mode requires URL but does not connect; can use placeholder URL for CI. Delete `migration-review.sql` after review or keep outside git. Never run downgrade/drop on shared or production without explicit approval and backup.

## 3. Runtime least privilege (administrator task)

Provision both `egoflow_app` and `egoflow_metadata_import` as dedicated LOGIN roles with strong secrets and no SUPERUSER, CREATEDB, CREATEROLE, BYPASSRLS or REPLICATION. Keep passwords outside source control. Grant after migration; the script does not create roles or passwords. Run `scripts/grant_roles.sql` as the migration owner in one transaction (for psql, `-1 -v ON_ERROR_STOP=1`). It fails if either role is missing or has elevated attributes, revokes prior direct grants before applying the policy, and revokes `PUBLIC`/`anon`/`authenticated` access to `egoflow`. Inherited privileges must also be reviewed; verify the resulting runtime URL with `--runtime-role`.

```sql
GRANT USAGE ON SCHEMA egoflow TO egoflow_app;
GRANT SELECT ON egoflow.alembic_version TO egoflow_app;
GRANT SELECT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples TO egoflow_app;
GRANT SELECT, INSERT, UPDATE ON egoflow.workspaces, egoflow.tracks TO egoflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON egoflow.annotations TO egoflow_app;
GRANT SELECT, INSERT, UPDATE ON egoflow.qc_warnings, egoflow.benchmark_runs TO egoflow_app;
GRANT SELECT, INSERT ON egoflow.benchmark_events TO egoflow_app;
```

Metadata import uses a separate provisioned LOGIN role. Grant it access as the migration owner after Alembic finishes, and use that role's connection string as `DATABASE_URL` in the import process.

```sql
GRANT USAGE ON SCHEMA egoflow TO egoflow_metadata_import;
GRANT SELECT, INSERT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples
    TO egoflow_metadata_import;
```

To verify constraints and transaction rollback on an explicitly authorized dev database without leaving test rows behind:

```bash
cd backend
EGOFLOW_TEST_DATABASE_URL="<connection-string>" uv run pytest -q tests/integration/test_database_foundation.py
```

Role/grant mutation tests require an additional `EGOFLOW_TEST_ROLE_DDL_ALLOWED=1` and are intended only for a disposable database; ordinary dev rollback tests skip them. They create NOLOGIN roles, seed excessive grants, apply the grant script twice, verify the exact effective runtime/import permissions, and roll everything back. The GitHub Actions `database` job bootstraps a fresh PostgreSQL 16 service, applies Alembic, and runs these tests with both opt-ins. It never uses Supabase secrets or touches the team's database.

Keep privileges explicit per role. Revisit grants on every new migration. Runtime direct DB connection does not automatically carry user Auth JWT; if adding Supabase Auth, verify token server-side and enforce workspace membership on every request. Starter annotation routes fail closed; local read-only dataset API has no auth, do not public deploy. Auth/Storage/Realtime/Edge Functions not required for MVP. Rotating credentials: update secret environment, restart pool, verify connectivity; never log URL or query sensitive params.

## 4. Troubleshooting

Connection failed: confirm exact Connect string, password encoding, network IPv4/IPv6, correct session pooler username, port and TLS. Migration failed at alembic_version: bootstrap private schema and owner first. To seed scene/frame/camera records after migration, use the authorized import role and the [metadata import command](camera-validation.md#chép-metadata-vào-postgresql). The dataset API continues to read files. DB readiness is not the health route. Team must assign migration owner and separate workspaces for annotators.

Reference: [Supabase connection docs](https://supabase.com/docs/guides/database/connecting-to-postgres), [pooling limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits).
