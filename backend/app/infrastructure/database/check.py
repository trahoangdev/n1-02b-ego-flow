import argparse
from pathlib import Path

from alembic.script import ScriptDirectory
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


def readiness_errors(state: dict) -> list[str]:
    """Connection success alone does not establish schema readiness."""
    errors = []
    if not state["schema_exists"]:
        errors.append("schema missing")
    if state["missing_tables"]:
        errors.append("missing tables: " + ", ".join(state["missing_tables"]))
    heads = ScriptDirectory(str(Path(__file__).resolve().parents[3] / "migrations")).get_heads()
    if state["alembic_revision"] not in heads:
        errors.append("Alembic revision does not match the migration head")
    if state["public_has_usage"]:
        errors.append("PUBLIC has schema USAGE")
    return errors


def inspect_runtime_privileges(conn) -> list[str]:
    """Check effective privileges, including privileges inherited from other roles."""
    errors = []
    flags = conn.execute(text(
        "SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication "
        "FROM pg_roles WHERE rolname = current_user"
    )).mappings().one()
    errors.extend(f"runtime role has {flag}" for flag, enabled in flags.items() if enabled)
    if conn.scalar(text("SELECT has_schema_privilege(current_user, :schema, 'CREATE')"),
                   {"schema": SCHEMA}):
        errors.append("runtime role can CREATE in schema")
    allowed = {
        "scenes": {"SELECT"}, "frames": {"SELECT"}, "camera_samples": {"SELECT"},
        "workspaces": {"SELECT", "INSERT", "UPDATE"},
        "tracks": {"SELECT", "INSERT", "UPDATE"},
        "annotations": {"SELECT", "INSERT", "UPDATE", "DELETE"},
        "qc_warnings": {"SELECT", "INSERT", "UPDATE"},
        "benchmark_runs": {"SELECT", "INSERT", "UPDATE"},
        "benchmark_events": {"SELECT", "INSERT"}, "alembic_version": {"SELECT"},
    }
    for table, expected in allowed.items():
        for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
            actual = conn.scalar(text(
                "SELECT has_table_privilege(current_user, :table, :privilege)"
            ), {"table": f"{SCHEMA}.{table}", "privilege": privilege})
            if actual != (privilege in expected):
                errors.append(f"{table}: {'unexpected' if actual else 'missing'} {privilege}")
    return errors


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Read-only EgoFlow database readiness check")
    parser.add_argument("--runtime-role", action="store_true", help="also check least-privilege runtime access")
    args = parser.parse_args(argv)
    try:
        with get_engine().connect() as conn:
            conn.exec_driver_sql("SET TRANSACTION READ ONLY")
            state = inspect_schema_state(conn)
            errors = readiness_errors(state)
            if args.runtime_role and not errors:
                errors.extend(inspect_runtime_privileges(conn))
            conn.rollback()
        print(
            f"PostgreSQL {'NOT READY' if errors else 'ready'} "
            f"(schema={'egoflow' if state['schema_exists'] else 'missing'}, "
            f"tables={len(state['present_tables'])}/{len(state['expected_tables'])}, "
            f"alembic={state['alembic_revision'] or 'none'}, "
            f"public_usage={state['public_has_usage']})"
        )
        for error in errors:
            print(error)
        return 1 if errors else 0
    except Exception:  # noqa: BLE001 -- CLI boundary must not disclose connection secrets.
        print(
            "Database check failed. Check URL, credentials, network and TLS; secrets not printed."
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
