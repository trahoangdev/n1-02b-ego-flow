import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, delete, insert, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from app.infrastructure.database.check import (
    inspect_runtime_privileges,
    inspect_schema_state,
    readiness_errors,
)
from app.infrastructure.database.connection import postgres_url
from app.infrastructure.database.models.schema import (
    SCHEMA,
    annotations,
    frames,
    metadata,
    qc_warnings,
    scenes,
    tracks,
    workspaces,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = Path(__file__).resolve().parents[3]
EXPECTED_TABLES = (
    "annotations",
    "benchmark_events",
    "benchmark_runs",
    "camera_samples",
    "frames",
    "qc_warnings",
    "scenes",
    "tracks",
    "workspaces",
)
IDENTITY_POSE = {"translation": [0.0, 0.0, 0.0], "rotation_wxyz": [1.0, 0.0, 0.0, 0.0]}


def _annotation_row(track_id: uuid.UUID, scene_id: str, frame_id: str, **overrides) -> dict:
    row = {
        "id": uuid.uuid4(),
        "track_id": track_id,
        "scene_id": scene_id,
        "frame_id": frame_id,
        "center": [1.0, 2.0, 0.5],
        "size_lwh": [4.2, 1.9, 1.6],
        "orientation_wxyz": [1.0, 0.0, 0.0, 0.0],
        "source": "keyframe",
        "review_status": "pending",
        "revision": 1,
    }
    row.update(overrides)
    return row


def test_schema_metadata_declares_nine_tables_and_constraints():
    declared_tables = sorted(table.name for table in metadata.tables.values())
    assert declared_tables == list(EXPECTED_TABLES)
    assert all(table.schema == SCHEMA for table in metadata.tables.values())

    unique_constraints = {c.name: tuple(c.columns.keys()) for c in annotations.constraints if hasattr(c, "columns")}
    assert unique_constraints["uq_annotations_track_frame"] == ("track_id", "frame_id")

    check_names = {c.name for c in annotations.constraints if c.name}
    assert "ck_annotations_source" in check_names
    assert "ck_annotations_geometry_shape" in check_names

    annotation_fk = next(iter(qc_warnings.c.annotation_id.foreign_keys))
    assert annotation_fk.ondelete == "SET NULL"


@pytest.mark.parametrize(("change", "message"), [
    ({"schema_exists": False}, "schema missing"),
    ({"missing_tables": ["annotations"]}, "missing tables: annotations"),
    ({"alembic_revision": "outdated"}, "Alembic revision does not match the migration head"),
    ({"public_has_usage": True}, "PUBLIC has schema USAGE"),
])
def test_readiness_rejects_incomplete_or_public_schema(change, message):
    state = {
        "schema_exists": True, "missing_tables": [],
        "alembic_revision": "0001_initial", "public_has_usage": False,
    }
    assert readiness_errors(state) == []
    state.update(change)
    assert message in readiness_errors(state)


def test_offline_migration_upgrade_and_downgrade_sql():
    env = dict(os.environ)
    env["DATABASE_URL"] = "postgresql://example:example@localhost:5432/postgres"
    env["MIGRATION_DATABASE_URL"] = ""

    up = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head", "--sql"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert up.returncode == 0, up.stderr
    for table_name in EXPECTED_TABLES:
        assert f"CREATE TABLE {SCHEMA}.{table_name}" in up.stdout
    assert "uq_annotations_track_frame" in up.stdout
    for index_name in (
        "ix_tracks_workspace",
        "ix_annotations_frame",
        "ix_benchmark_events_run",
        "ix_qc_track_status",
    ):
        assert index_name in up.stdout

    down = subprocess.run(
        [sys.executable, "-m", "alembic", "downgrade", "0001_initial:base", "--sql"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert down.returncode == 0, down.stderr
    for table_name in EXPECTED_TABLES:
        assert f"DROP TABLE {SCHEMA}.{table_name}" in down.stdout
    assert (
        down.stdout.index(f"DROP TABLE {SCHEMA}.annotations")
        < down.stdout.index(f"DROP TABLE {SCHEMA}.tracks")
        < down.stdout.index(f"DROP TABLE {SCHEMA}.scenes")
    )


def test_live_schema_constraints_and_transaction_rollback():
    url = os.getenv("EGOFLOW_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires an explicitly configured disposable or dev PostgreSQL database")

    engine = create_engine(postgres_url(url), hide_parameters=True)
    try:
        with engine.connect() as conn:
            tx = conn.begin()
            try:
                state = inspect_schema_state(conn)
                assert state["schema_exists"] is True
                assert state["missing_tables"] == []
                assert len(state["present_tables"]) == 9
                assert state["alembic_revision"] == "0001_initial"
                assert state["public_has_usage"] is False

                scene_id = "fnd02-scene"
                other_scene_id = "fnd02-other-scene"
                f0_id = "fnd02-f0"
                f1_id = "fnd02-f1"
                other_f0_id = "fnd02-other-f0"
                ws_id = uuid.uuid4()
                track_id = uuid.uuid4()

                conn.execute(
                    insert(scenes),
                    [
                        {"id": scene_id, "name": "FND02 Test", "dataset_version": "v1.0-mini", "frame_count": 2},
                        {"id": other_scene_id, "name": "FND02 Other", "dataset_version": "v1.0-mini", "frame_count": 1},
                    ],
                )
                conn.execute(
                    insert(frames),
                    [
                        {
                            "id": f0_id,
                            "scene_id": scene_id,
                            "frame_index": 0,
                            "timestamp_us": 1000,
                            "lidar_sample_data_id": "fnd02-l0",
                            "lidar_path": "f0.bin",
                            "global_from_ego": IDENTITY_POSE,
                            "ego_from_lidar": IDENTITY_POSE,
                        },
                        {
                            "id": f1_id,
                            "scene_id": scene_id,
                            "frame_index": 1,
                            "timestamp_us": 2000,
                            "lidar_sample_data_id": "fnd02-l1",
                            "lidar_path": "f1.bin",
                            "global_from_ego": IDENTITY_POSE,
                            "ego_from_lidar": IDENTITY_POSE,
                        },
                        {
                            "id": other_f0_id,
                            "scene_id": other_scene_id,
                            "frame_index": 0,
                            "timestamp_us": 1000,
                            "lidar_sample_data_id": "fnd02-ol0",
                            "lidar_path": "other_f0.bin",
                            "global_from_ego": IDENTITY_POSE,
                            "ego_from_lidar": IDENTITY_POSE,
                        },
                    ],
                )
                conn.execute(insert(workspaces), {"id": ws_id, "scene_id": scene_id, "name": "fnd02-ws"})
                conn.execute(
                    insert(tracks),
                    {
                        "id": track_id,
                        "workspace_id": ws_id,
                        "scene_id": scene_id,
                        "class_id": "car",
                        "start_frame": 0,
                        "end_frame": None,
                        "revision": 1,
                    },
                )
                first_ann_id = uuid.uuid4()
                conn.execute(insert(annotations), _annotation_row(track_id, scene_id, f0_id, id=first_ann_id))

                # 1. Duplicate (track_id, frame_id) must fail without losing the original keyframe.
                with pytest.raises(IntegrityError), conn.begin_nested():
                    conn.execute(insert(annotations), _annotation_row(track_id, scene_id, f0_id))
                assert conn.scalar(select(annotations.c.id).where(annotations.c.id == first_ann_id)) == first_ann_id

                # 2. 'preview' is forbidden by DB source check constraint.
                with pytest.raises(IntegrityError), conn.begin_nested():
                    conn.execute(insert(annotations), _annotation_row(track_id, scene_id, f1_id, source="preview"))

                # 3. Non-positive cuboid dimensions are rejected.
                with pytest.raises(IntegrityError), conn.begin_nested():
                    conn.execute(
                        insert(annotations),
                        _annotation_row(track_id, scene_id, f1_id, size_lwh=[0.0, 2.0, 1.5]),
                    )

                # 4. Cross-scene frame attachment is rejected by composite FK.
                with pytest.raises(IntegrityError), conn.begin_nested():
                    conn.execute(insert(annotations), _annotation_row(track_id, scene_id, other_f0_id))

                # 5. Multi-step atomic write rolls back completely on failure.
                second_track_id = uuid.uuid4()
                second_ann_id = uuid.uuid4()
                with pytest.raises(IntegrityError), conn.begin_nested():
                    conn.execute(
                        insert(tracks),
                        {
                            "id": second_track_id,
                            "workspace_id": ws_id,
                            "scene_id": scene_id,
                            "class_id": "pedestrian",
                            "start_frame": 0,
                            "end_frame": None,
                            "revision": 1,
                        },
                    )
                    conn.execute(
                        insert(annotations),
                        _annotation_row(second_track_id, scene_id, f0_id, id=second_ann_id),
                    )
                    # Trigger duplicate (track_id, frame_id) inside same atomic block.
                    conn.execute(insert(annotations), _annotation_row(second_track_id, scene_id, f0_id))

                assert conn.scalar(select(tracks.c.id).where(tracks.c.id == second_track_id)) is None
                assert conn.scalar(select(annotations.c.id).where(annotations.c.id == second_ann_id)) is None
            finally:
                if tx.is_active:
                    tx.rollback()

        with engine.connect() as verify_conn:
            assert verify_conn.scalar(select(scenes.c.id).where(scenes.c.id == "fnd02-scene")) is None
    finally:
        engine.dispose()


def test_live_least_privilege_roles_and_grant_script():
    url = os.getenv("EGOFLOW_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires an explicitly configured disposable or dev PostgreSQL database")
    if os.getenv("EGOFLOW_TEST_ROLE_DDL_ALLOWED") != "1":
        pytest.skip("Role/grant mutation tests require explicit disposable-database opt-in")

    grant_sql = (ROOT_DIR / "scripts/grant_roles.sql").read_text(encoding="utf-8")
    engine = create_engine(postgres_url(url), hide_parameters=True)
    try:
        with engine.connect() as conn:
            tx = conn.begin()
            try:
                can_create = conn.scalar(
                    text("SELECT rolcreaterole OR rolsuper FROM pg_roles WHERE rolname = current_user")
                )
                if not can_create:
                    pytest.fail("Role DDL tests were requested but the DB role cannot create roles")

                missing_roles = conn.scalar(text(
                    "SELECT count(*) < 2 FROM pg_roles "
                    "WHERE rolname IN ('egoflow_app', 'egoflow_metadata_import')"
                ))
                if missing_roles:
                    with pytest.raises(DBAPIError, match="Required role .* is missing"), conn.begin_nested():
                        conn.execute(text(grant_sql))

                for role_name in ("egoflow_app", "egoflow_metadata_import"):
                    exists = conn.scalar(
                        text("SELECT 1 FROM pg_roles WHERE rolname = :role_name"),
                        {"role_name": role_name},
                    )
                    if not exists:
                        conn.exec_driver_sql(f"CREATE ROLE {role_name} NOLOGIN")
                    conn.exec_driver_sql(f"GRANT {role_name} TO CURRENT_USER")

                # A previous over-grant must be removed, including on the Alembic table.
                conn.exec_driver_sql("GRANT ALL ON ALL TABLES IN SCHEMA egoflow TO egoflow_app")
                conn.exec_driver_sql("GRANT CREATE ON SCHEMA egoflow TO egoflow_app")
                conn.exec_driver_sql("GRANT ALL ON ALL TABLES IN SCHEMA egoflow TO egoflow_metadata_import")
                conn.execute(text(grant_sql))
                conn.execute(text(grant_sql))  # Reapplying must preserve the exact policy.

                scene_id = "fnd02-acl-scene"
                frame_id = "fnd02-acl-f0"
                conn.execute(
                    insert(scenes),
                    {"id": scene_id, "name": "FND02 ACL", "dataset_version": "v1.0-mini", "frame_count": 1},
                )
                conn.execute(
                    insert(frames),
                    {
                        "id": frame_id,
                        "scene_id": scene_id,
                        "frame_index": 0,
                        "timestamp_us": 1000,
                        "lidar_sample_data_id": "fnd02-acl-l0",
                        "lidar_path": "acl_f0.bin",
                        "global_from_ego": IDENTITY_POSE,
                        "ego_from_lidar": IDENTITY_POSE,
                    },
                )

                conn.exec_driver_sql("SET LOCAL ROLE egoflow_app")
                assert readiness_errors(inspect_schema_state(conn)) == []
                assert inspect_runtime_privileges(conn) == []
                assert conn.scalar(select(scenes.c.id).where(scenes.c.id == scene_id)) == scene_id

                ws_id = uuid.uuid4()
                track_id = uuid.uuid4()
                ann_id = uuid.uuid4()
                conn.execute(insert(workspaces), {"id": ws_id, "scene_id": scene_id, "name": "acl-ws"})
                conn.execute(
                    insert(tracks),
                    {
                        "id": track_id,
                        "workspace_id": ws_id,
                        "scene_id": scene_id,
                        "class_id": "car",
                        "start_frame": 0,
                        "end_frame": None,
                        "revision": 1,
                    },
                )
                conn.execute(insert(annotations), _annotation_row(track_id, scene_id, frame_id, id=ann_id))
                conn.execute(delete(annotations).where(annotations.c.id == ann_id))

                with pytest.raises(ProgrammingError), conn.begin_nested():
                    conn.execute(
                        insert(scenes),
                        {"id": "fnd02-acl-denied", "name": "Denied", "dataset_version": "v1.0-mini", "frame_count": 1},
                    )
                with pytest.raises(ProgrammingError), conn.begin_nested():
                    conn.execute(delete(tracks).where(tracks.c.id == track_id))
                with pytest.raises(ProgrammingError), conn.begin_nested():
                    conn.exec_driver_sql("CREATE TABLE egoflow.fnd02_forbidden (id integer)")

                conn.exec_driver_sql("RESET ROLE")
                conn.exec_driver_sql("SET LOCAL ROLE egoflow_metadata_import")
                assert not conn.scalar(text(
                    "SELECT has_table_privilege(current_user, 'egoflow.annotations', 'SELECT')"
                ))
                assert not conn.scalar(text(
                    "SELECT has_table_privilege(current_user, 'egoflow.scenes', 'UPDATE')"
                ))
                conn.execute(
                    insert(scenes),
                    {"id": "fnd02-acl-scene-2", "name": "FND02 ACL 2", "dataset_version": "v1.0-mini", "frame_count": 0},
                )
                with pytest.raises(ProgrammingError), conn.begin_nested():
                    conn.execute(
                        insert(workspaces),
                        {"id": uuid.uuid4(), "scene_id": scene_id, "name": "denied-ws"},
                    )
                conn.exec_driver_sql("RESET ROLE")
            finally:
                if tx.is_active:
                    tx.rollback()

        with engine.connect() as verify_conn:
            assert verify_conn.scalar(select(scenes.c.id).where(scenes.c.id == "fnd02-acl-scene")) is None
    finally:
        engine.dispose()
