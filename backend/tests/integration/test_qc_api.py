"""Integration tests for T06a QC Warnings API (FastAPI + optional disposable PostgreSQL)."""

import os
from dataclasses import replace
from uuid import uuid4

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.v1.qc import get_qc_db
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import global_from_lidar, transform_cuboid, transform_matrix
from app.domain.quality.qc_rules import QCThresholds
from app.infrastructure.database.connection import postgres_url
from app.infrastructure.database.models.schema import (
    annotations,
    frames,
    qc_warnings,
    scenes,
    tracks,
    workspaces,
)
from app.infrastructure.datasets.demo_loader import DemoDataset
from app.main import create_app
from app.schemas.qc import QcWarningOut, WarningUpdate
from app.services import qc_service
from app.services.qc_service import AnnotationForQC, QCConflictError, QCNotFoundError


class _AliasedDemoDataset(DemoDataset):
    """Maps a unique temporary frame_id to DemoDataset F0 for isolated DB tests."""

    def __init__(self, alias_frame_id: str, alias_scene_id: str):
        self._alias_frame_id = alias_frame_id
        self._alias_scene_id = alias_scene_id

    def frame(self, frame_id: str):
        if frame_id == self._alias_frame_id:
            base = super().frame("demo-000")
            return base.model_copy(update={"id": frame_id, "scene_id": self._alias_scene_id})
        return super().frame(frame_id)

    def pointcloud(self, frame_id: str) -> bytes:
        target = "demo-000" if frame_id == self._alias_frame_id else frame_id
        return super().pointcloud(target)


def _client_with_fake_db():
    app = create_app()
    app.dependency_overrides[get_qc_db] = lambda: object()
    return TestClient(app)


def test_qc_api_routes_status_codes(monkeypatch):
    ws_id = uuid4()
    track_id = uuid4()
    ann_id = uuid4()
    warn_id = uuid4()

    sample = QcWarningOut(
        id=warn_id,
        track_id=track_id,
        frame_id="demo-000",
        annotation_id=ann_id,
        annotation_revision=1,
        point_count=2,
        reason="Low LiDAR point density (2 < 10 for car)",
        status="unread",
    )

    def fake_list(db, workspace_id, *, include_obsolete=True):
        if workspace_id != ws_id:
            raise QCNotFoundError("Workspace not found")
        return [sample]

    def fake_update(db, warning_id, payload: WarningUpdate):
        if warning_id != warn_id:
            raise QCNotFoundError("Warning not found")
        if payload.expected_annotation_revision != 1:
            raise QCConflictError("STALE_WARNING", "Revision mismatch")
        return sample.model_copy(update={"status": payload.status})

    monkeypatch.setattr(qc_service, "list_workspace_warnings", fake_list)
    monkeypatch.setattr(qc_service, "update_warning_status", fake_update)

    c = _client_with_fake_db()

    # 200 GET warnings
    res = c.get(f"/api/v1/workspaces/{ws_id}/warnings")
    assert res.status_code == 200
    body = res.json()
    assert len(body) == 1 and body[0]["id"] == str(warn_id) and body[0]["status"] == "unread"

    # 404 unknown workspace
    res_404 = c.get(f"/api/v1/workspaces/{uuid4()}/warnings")
    assert res_404.status_code == 404 and res_404.json()["detail"]["code"] == "NOT_FOUND"

    # 200 PATCH acknowledge
    res_ack = c.patch(
        f"/api/v1/warnings/{warn_id}",
        json={"status": "acknowledged", "expected_annotation_revision": 1},
    )
    assert res_ack.status_code == 200 and res_ack.json()["status"] == "acknowledged"

    # 409 PATCH stale revision
    res_409 = c.patch(
        f"/api/v1/warnings/{warn_id}",
        json={"status": "resolved", "expected_annotation_revision": 99},
    )
    assert res_409.status_code == 409 and res_409.json()["detail"]["code"] == "STALE_WARNING"

    # 422 PATCH invalid payload
    res_422 = c.patch(
        f"/api/v1/warnings/{warn_id}",
        json={"status": "obsolete", "expected_annotation_revision": 1},
    )
    assert res_422.status_code == 422

    # OpenAPI schema contains QC routes without 501 placeholder
    paths = c.get("/openapi.json").json()["paths"]
    assert "501" not in paths["/api/v1/workspaces/{workspace_id}/warnings"]["get"]["responses"]
    assert "501" not in paths["/api/v1/warnings/{warning_id}"]["patch"]["responses"]


def test_qc_api_returns_503_when_database_unconfigured(monkeypatch):
    def _raise_unconfigured():
        raise RuntimeError("DATABASE_URL not configured")

    monkeypatch.setattr("app.api.v1.qc.get_session_factory", _raise_unconfigured)
    c = TestClient(create_app())
    res = c.get(f"/api/v1/workspaces/{uuid4()}/warnings")
    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "DATABASE_UNAVAILABLE"


def test_qc_persistence_on_disposable_postgres():
    """Verify real PostgreSQL constraints, FOR UPDATE, obsolete & ON DELETE SET NULL."""
    url = os.getenv("EGOFLOW_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set EGOFLOW_TEST_DATABASE_URL to run live PostgreSQL QC integration test")

    scene_id = f"qc-scene-{uuid4().hex[:12]}"
    frame_id = f"qc-frame-{uuid4().hex[:12]}"
    ws_id = uuid4()
    track_id = uuid4()
    ann_id = uuid4()

    ds = _AliasedDemoDataset(alias_frame_id=frame_id, alias_scene_id=scene_id)
    f0 = ds.frame(frame_id)
    t_gl0 = global_from_lidar(
        transform_matrix(f0.global_from_ego.translation, f0.global_from_ego.rotation_wxyz),
        transform_matrix(f0.ego_from_lidar.translation, f0.ego_from_lidar.rotation_wxyz),
    )
    empty_box = transform_cuboid(t_gl0, Cuboid((-80.0, 80.0, 5.0), (4.5, 1.8, 1.6), (1, 0, 0, 0)))

    engine = sa.create_engine(postgres_url(url), hide_parameters=True)
    try:
        with engine.connect() as conn, conn.begin() as tx:
            conn.execute(
                sa.insert(scenes).values(
                    id=scene_id,
                    name="QC Disposable Scene",
                    dataset_version="demo",
                    frame_count=1,
                )
            )
            conn.execute(
                sa.insert(frames).values(
                    id=frame_id,
                    scene_id=scene_id,
                    frame_index=0,
                    timestamp_us=0,
                    lidar_sample_data_id=f"lidar-{frame_id}",
                    lidar_path="demo/lidar.bin",
                    global_from_ego=f0.global_from_ego.model_dump(mode="json"),
                    ego_from_lidar=f0.ego_from_lidar.model_dump(mode="json"),
                )
            )
            conn.execute(
                sa.insert(workspaces).values(id=ws_id, scene_id=scene_id, name="QC Test WS")
            )
            conn.execute(
                sa.insert(tracks).values(
                    id=track_id,
                    workspace_id=ws_id,
                    scene_id=scene_id,
                    class_id="car",
                    start_frame=0,
                    end_frame=None,
                    revision=1,
                )
            )
            conn.execute(
                sa.insert(annotations).values(
                    id=ann_id,
                    track_id=track_id,
                    scene_id=scene_id,
                    frame_id=frame_id,
                    center=list(empty_box.center),
                    size_lwh=list(empty_box.size_lwh),
                    orientation_wxyz=list(empty_box.orientation_wxyz),
                    source="interpolated",
                    review_status="pending",
                    revision=1,
                )
            )

            created = qc_service.evaluate_and_persist(
                conn,
                ds,
                [
                    AnnotationForQC(
                        id=ann_id,
                        track_id=track_id,
                        scene_id=scene_id,
                        frame_id=frame_id,
                        class_id="car",
                        source="interpolated",
                        revision=1,
                        cuboid=empty_box,
                    )
                ],
                thresholds=QCThresholds(default_min_points=5, class_min_points={"car": 10}),
                commit=False,
            )
            assert len(created) == 1
            warn = created[0]

            item = qc_service.ComputedQCItem(
                ann_id, track_id, scene_id, frame_id, 1, 0, warn.reason
            )
            assert qc_service.persist_computed_qc(conn, [item, item]) == [warn]

            # Review status remains untouched (TR-09)
            rev_status = conn.scalar(
                sa.select(annotations.c.review_status).where(annotations.c.id == ann_id)
            )
            assert rev_status == "pending"

            # Run real HTTP handlers and SQL inside a savepoint of the test transaction.
            def test_session():
                with Session(bind=conn, join_transaction_mode="create_savepoint") as session:
                    yield session

            app = create_app()
            app.dependency_overrides[get_qc_db] = test_session
            with TestClient(app) as client:
                url_path = f"/api/v1/workspaces/{ws_id}/warnings?include_obsolete=false"
                assert client.get(url_path).json() == [warn.model_dump(mode="json")]
                response = client.patch(
                    f"/api/v1/warnings/{warn.id}",
                    json={"status": "acknowledged", "expected_annotation_revision": 1},
                )
                assert response.status_code == 200
                acked = QcWarningOut.model_validate(response.json())
                assert acked == warn.model_copy(update={"status": "acknowledged"})
                assert client.get(url_path).json() == [acked.model_dump(mode="json")]
            assert conn.execute(
                sa.select(annotations.c.source, annotations.c.review_status).where(
                    annotations.c.id == ann_id
                )
            ).one() == ("interpolated", "pending")

            assert qc_service.persist_computed_qc(conn, [item]) == [acked]
            resolved = qc_service.update_warning_status(
                conn,
                warn.id,
                WarningUpdate(status="resolved", expected_annotation_revision=1),
                commit=False,
            )
            refreshed = replace(item, reason="Updated threshold")
            [same] = qc_service.persist_computed_qc(conn, [refreshed, refreshed])
            assert same == resolved.model_copy(update={"reason": refreshed.reason})
            assert qc_service.list_workspace_warnings(conn, ws_id) == [same]

            # Simulate an edit and a delayed result from the previous revision.
            conn.execute(
                sa.update(annotations).where(annotations.c.id == ann_id).values(revision=2)
            )
            assert qc_service.list_workspace_warnings(conn, ws_id, include_obsolete=False) == []
            assert qc_service.invalidate_for_frames(conn, track_id, [frame_id]) == 1
            revised = replace(item, annotation_revision=2)
            [new] = qc_service.persist_computed_qc(conn, [item, revised, revised])
            assert new.id != warn.id and new.status == "unread"
            assert qc_service.persist_computed_qc(conn, [item]) == []
            assert qc_service.list_workspace_warnings(conn, ws_id, include_obsolete=False) == [new]

            # Invalidate + retract annotation -> ON DELETE SET NULL retains obsolete history
            assert qc_service.invalidate_for_frames(conn, track_id, [frame_id]) == 1
            conn.execute(sa.delete(annotations).where(annotations.c.id == ann_id))

            row = (
                conn.execute(sa.select(qc_warnings).where(qc_warnings.c.id == warn.id))
                .mappings()
                .one()
            )
            assert row["annotation_id"] is None
            assert row["status"] == "obsolete"
            assert qc_service.persist_computed_qc(conn, [revised]) == []
            history = qc_service.list_workspace_warnings(conn, ws_id)
            assert len(history) == 2
            assert all(w.status == "obsolete" and w.annotation_id is None for w in history)

            tx.rollback()
    finally:
        engine.dispose()
