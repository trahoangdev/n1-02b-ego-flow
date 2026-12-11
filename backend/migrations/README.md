# Migrations
Alembic is the sole migration authority. Bootstrap `egoflow` schema before first upgrade (see docs/supabase.md). Do not run metadata.create_all() on application startup. The initial migration freezes the SQL at creation time and must not import evolving application models.
