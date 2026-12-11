from sqlalchemy import text
from .connection import get_engine
from .models.schema import SCHEMA, metadata


def inspect_schema_state(conn) -> dict:
    """Inspect private schema readiness and Alembic revision using SELECT-only queries."""
    conn.execute(text("SELECT 1"))
    schema_exists = bool(
        conn.scalar(
            text("SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = :schema)"),
            {"schema": SCHEMA},
        )
    )
    expected_tables = sorted(table.name for table in metadata.tables.values())
    if not schema_exists:
        return {
            "schema_exists": False,
            "expected_tables": expected_tables,
            "present_tables": [],
            "missing_tables": expected_tables,
            "alembic_revision": None,
            "public_has_usage": False,
        }

    existing_rows = conn.scalars(
        text("SELECT table_name FROM information_schema.tables WHERE table_schema = :schema"),
        {"schema": SCHEMA},
    ).all()
    existing_set = set(existing_rows)
    present_tables = sorted(name for name in expected_tables if name in existing_set)
    missing_tables = sorted(name for name in expected_tables if name not in existing_set)

    alembic_revision = None
    if "alembic_version" in existing_set:
        alembic_revision = conn.scalar(text(f"SELECT version_num FROM {SCHEMA}.alembic_version LIMIT 1"))

    public_has_usage = bool(
        conn.scalar(
            text("SELECT has_schema_privilege('public', :schema, 'USAGE')"),
            {"schema": SCHEMA},
        )
    )
    return {
        "schema_exists": True,
        "expected_tables": expected_tables,
        "present_tables": present_tables,
        "missing_tables": missing_tables,
        "alembic_revision": alembic_revision,
        "public_has_usage": public_has_usage,
    }


if __name__ == "__main__":
    try:
        with get_engine().connect() as conn:
            state = inspect_schema_state(conn)
        print(
            "PostgreSQL connection OK "
            f"(schema={'egoflow' if state['schema_exists'] else 'missing'}, "
            f"tables={len(state['present_tables'])}/{len(state['expected_tables'])}, "
            f"alembic={state['alembic_revision'] or 'none'}, "
            f"public_usage={state['public_has_usage']})"
        )
    except Exception:
        raise SystemExit(
            "Database check failed. Check URL, credentials, network and TLS; secrets not printed."
        ) from None
