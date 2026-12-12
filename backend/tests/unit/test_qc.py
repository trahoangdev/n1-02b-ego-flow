"""Unit and service tests for T06a QC backend (TR-09)."""

from dataclasses import replace
from uuid import uuid4

import numpy as np
import pytest
from scipy.spatial.transform import Rotation

from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import (
    global_from_lidar,
    to_wxyz,
    transform_cuboid,
    transform_matrix,
)
from app.domain.quality.qc_rules import (
    MAX_REASON_LENGTH,
    QCThresholds,
    count_lidar_points_in_global_cuboid,
    decode_xyzi_to_xyz,
    evaluate_point_count,
    is_official_source,
    validate_warning_status_transition,
)
from app.infrastructure.datasets.demo_loader import DemoDataset
from app.schemas.qc import WarningUpdate
from app.services import qc_service
from app.services.qc_service import AnnotationForQC, QCConflictError, QCNotFoundError


def test_count_points_global_cuboid_with_rotated_ego_and_extrinsic():
    yaw90 = to_wxyz(Rotation.from_euler("z", np.pi / 2))
    t_ge = transform_matrix((10.0, -5.0, 0.0), yaw90)
    t_el = transform_matrix((1.0, 0.5, 1.5), yaw90)
    t_gl = global_from_lidar(t_ge, t_el)

    lidar_points = np.array([[2.0, 0.0, 0.0], [2.5, 0.4, 0.1], [40.0, 40.0, 0.0]])
    lidar_box = Cuboid(
        (2.0, 0.0, 0.0),
        (2.0, 2.0, 2.0),
        to_wxyz(Rotation.from_euler("z", np.pi / 4)),
    )
    global_box = transform_cuboid(t_gl, lidar_box)

    assert count_lidar_points_in_global_cuboid(lidar_points, global_box, t_ge, t_el) == 2


def test_configurable_thresholds_and_demo_dataset():
    ds = DemoDataset()
    f0 = ds.frame("demo-000")
    pts0 = decode_xyzi_to_xyz(ds.pointcloud("demo-000"))
    t_ge = transform_matrix(f0.global_from_ego.translation, f0.global_from_ego.rotation_wxyz)
    t_el = transform_matrix(f0.ego_from_lidar.translation, f0.ego_from_lidar.rotation_wxyz)
    t_gl = global_from_lidar(t_ge, t_el)

    populated_global = transform_cuboid(
        t_gl, Cuboid((10.25, -1.1, -0.675), (4.5, 1.8, 1.65), (1.0, 0.0, 0.0, 0.0))
    )
    cnt_pop = count_lidar_points_in_global_cuboid(pts0, populated_global, t_ge, t_el)
    assert cnt_pop >= 500

    empty_global = transform_cuboid(
        t_gl, Cuboid((-100.0, 100.0, 10.0), (4.5, 1.8, 1.6), (1.0, 0.0, 0.0, 0.0))
    )
    cnt_empty = count_lidar_points_in_global_cuboid(pts0, empty_global, t_ge, t_el)
    assert cnt_empty == 0

    th = QCThresholds(default_min_points=5, class_min_points={"car": 10, "pedestrian": 3})
    assert not evaluate_point_count(cnt_pop, "car", th).has_warning
    assert evaluate_point_count(cnt_empty, "car", th).has_warning
    assert evaluate_point_count(9, "Car", th).has_warning
    assert not evaluate_point_count(3, "pedestrian", th).has_warning
    assert evaluate_point_count(4, "other", th).has_warning
    assert not evaluate_point_count(5, "other", th).has_warning

    long_cls = "x" * 150
    long_eval = evaluate_point_count(0, long_cls, th)
    assert long_eval.reason is not None and len(long_eval.reason) <= MAX_REASON_LENGTH


def test_decode_xyzi_and_status_transitions():
    assert decode_xyzi_to_xyz(b"").shape == (0, 3)
    with pytest.raises(ValueError):
        decode_xyzi_to_xyz(b"123")
    with pytest.raises(ValueError):
        decode_xyzi_to_xyz(np.array([np.nan, 0, 0, 1], dtype="<f4").tobytes())

    assert is_official_source("keyframe")
    assert is_official_source("interpolated")
    assert is_official_source("extrapolated")
    assert not is_official_source("preview")

    validate_warning_status_transition("unread", "acknowledged")
    validate_warning_status_transition("unread", "resolved")
    validate_warning_status_transition("acknowledged", "resolved")
    with pytest.raises(ValueError):
        validate_warning_status_transition("obsolete", "acknowledged")
    with pytest.raises(ValueError):
        validate_warning_status_transition("resolved", "acknowledged")


def test_scene_mismatch_never_reads_pointcloud(monkeypatch):
    ds = DemoDataset()
    monkeypatch.setattr(ds, "pointcloud", lambda _: pytest.fail("wrong scene read"))
    candidate = AnnotationForQC(
        uuid4(),
        uuid4(),
        "other",
        "demo-000",
        "car",
        "keyframe",
        1,
        Cuboid((0, 0, 0), (1, 1, 1), (1, 0, 0, 0)),
    )
    with pytest.raises(ValueError, match="different scenes"):
        qc_service.compute_qc_for_annotations(ds, [candidate])


@pytest.mark.parametrize("status", ["acknowledged", "resolved"])
def test_retry_repairs_duplicate_warnings_without_losing_progress(monkeypatch, status):
    item = qc_service.ComputedQCItem(uuid4(), uuid4(), "scene", "f0", 3, 0, "empty")
    kept, duplicate = uuid4(), uuid4()
    state = {
        "track_id": item.track_id,
        "frame_id": "f0",
        "revision": 3,
        "scene_id": "scene",
        "source": "keyframe",
    }
    row = {
        "track_id": item.track_id,
        "frame_id": "f0",
        "annotation_id": item.annotation_id,
        "annotation_revision": 3,
        "point_count": 0,
        "reason": "empty",
    }
    existing = [dict(row, id=duplicate, status="unread"), dict(row, id=kept, status=status)]
    changed = []
    repo = qc_service.qc_repository
    monkeypatch.setattr(repo, "lock_annotation_states", lambda db, ids: {item.annotation_id: state})
    monkeypatch.setattr(repo, "lock_active_warnings", lambda db, targets: existing)
    monkeypatch.setattr(
        repo, "update_warning_status", lambda db, wid, value: changed.append((wid, value))
    )
    [result] = qc_service.persist_computed_qc(None, [item, item])
    assert (result.id, result.status) == (kept, status)
    assert changed == [(duplicate, "obsolete")]


class _FakeDB:
    def __init__(self):
        self.committed = 0

    def commit(self):
        self.committed += 1


def test_qc_service_tr09_lifecycle_rerun_and_for_update(monkeypatch):
    ws_id = uuid4()
    track_id = uuid4()
    ann_empty_id = uuid4()
    ann_preview_id = uuid4()
    ann_good_id = uuid4()

    annotations_store = {
        ann_empty_id: {
            "id": ann_empty_id,
            "track_id": track_id,
            "scene_id": "demo-scene",
            "frame_id": "demo-000",
            "source": "interpolated",
            "revision": 1,
            "review_status": "pending",
        },
        ann_good_id: {
            "id": ann_good_id,
            "track_id": track_id,
            "scene_id": "demo-scene",
            "frame_id": "demo-001",
            "source": "keyframe",
            "revision": 1,
            "review_status": "pending",
        },
    }
    warnings_store: dict = {}
    for_update_calls: list[bool] = []

    monkeypatch.setattr(qc_service.qc_repository, "workspace_exists", lambda db, w: w == ws_id)
    monkeypatch.setattr(
        qc_service.qc_repository,
        "get_annotation_state",
        lambda db, aid: annotations_store.get(aid),
    )

    def fake_lock_active(db, targets):
        return [
            dict(w)
            for w in warnings_store.values()
            if (w["track_id"], w["frame_id"]) in targets and w["status"] != "obsolete"
        ]

    def fake_insert(db, rows):
        out = []
        for row in rows:
            wid = uuid4()
            rec = {"id": wid, "status": "unread", **row}
            warnings_store[wid] = rec
            out.append(dict(rec))
        return out

    def fake_list(db, wid, *, include_obsolete=True):
        return [
            dict(w)
            for w in warnings_store.values()
            if include_obsolete or w["status"] != "obsolete"
        ]

    def fake_get_warning(db, wid, *, for_update=False):
        for_update_calls.append(for_update)
        w = warnings_store.get(wid)
        return dict(w) if w else None

    def fake_update_status(db, wid, new_status):
        warnings_store[wid]["status"] = new_status
        return dict(warnings_store[wid])

    monkeypatch.setattr(
        qc_service.qc_repository,
        "lock_annotation_states",
        lambda db, ids: {i: annotations_store[i] for i in ids if i in annotations_store},
    )
    monkeypatch.setattr(qc_service.qc_repository, "lock_active_warnings", fake_lock_active)
    monkeypatch.setattr(qc_service.qc_repository, "insert_warnings", fake_insert)
    monkeypatch.setattr(qc_service.qc_repository, "list_warnings_by_workspace", fake_list)
    monkeypatch.setattr(qc_service.qc_repository, "get_warning_by_id", fake_get_warning)
    monkeypatch.setattr(qc_service.qc_repository, "update_warning_status", fake_update_status)

    ds = DemoDataset()
    f0 = ds.frame("demo-000")
    t_gl0 = global_from_lidar(
        transform_matrix(f0.global_from_ego.translation, f0.global_from_ego.rotation_wxyz),
        transform_matrix(f0.ego_from_lidar.translation, f0.ego_from_lidar.rotation_wxyz),
    )
    f1 = ds.frame("demo-001")
    t_gl1 = global_from_lidar(
        transform_matrix(f1.global_from_ego.translation, f1.global_from_ego.rotation_wxyz),
        transform_matrix(f1.ego_from_lidar.translation, f1.ego_from_lidar.rotation_wxyz),
    )

    empty_box = transform_cuboid(t_gl0, Cuboid((-80.0, 80.0, 5.0), (4.5, 1.8, 1.6), (1, 0, 0, 0)))
    good_f0 = transform_cuboid(t_gl0, Cuboid((10.25, -1.1, -0.675), (4.5, 1.8, 1.65), (1, 0, 0, 0)))
    good_f1 = transform_cuboid(t_gl1, Cuboid((9.45, -1.1, -0.675), (4.5, 1.8, 1.65), (1, 0, 0, 0)))

    db = _FakeDB()
    th = QCThresholds(default_min_points=5, class_min_points={"car": 10})
    created = qc_service.evaluate_and_persist(
        db,
        ds,
        [
            AnnotationForQC(
                id=ann_preview_id,
                track_id=track_id,
                scene_id="demo-scene",
                frame_id="demo-000",
                class_id="car",
                source="preview",
                revision=1,
                cuboid=empty_box,
            ),
            AnnotationForQC(
                id=ann_empty_id,
                track_id=track_id,
                scene_id="demo-scene",
                frame_id="demo-000",
                class_id="car",
                source="interpolated",
                revision=1,
                cuboid=empty_box,
            ),
            AnnotationForQC(
                id=ann_good_id,
                track_id=track_id,
                scene_id="demo-scene",
                frame_id="demo-001",
                class_id="car",
                source="keyframe",
                revision=1,
                cuboid=good_f1,
            ),
        ],
        thresholds=th,
    )

    assert len(created) == 1
    warning = created[0]
    assert warning.annotation_id == ann_empty_id
    assert warning.status == "unread"
    assert warning.point_count == 0
    assert annotations_store[ann_good_id]["review_status"] == "pending"

    # Acknowledge locks row (FOR UPDATE) and never mutates annotation source to keyframe
    acked = qc_service.update_warning_status(
        db,
        warning.id,
        WarningUpdate(status="acknowledged", expected_annotation_revision=1),
    )
    assert acked.status == "acknowledged"
    assert for_update_calls[-1] is True
    assert annotations_store[ann_empty_id]["source"] == "interpolated"

    # A retry, even with duplicate results, preserves both progress and identity.
    item = qc_service.ComputedQCItem(
        ann_empty_id, track_id, "demo-scene", "demo-000", 1, 0, warning.reason
    )
    assert qc_service.persist_computed_qc(db, [item, item]) == [acked]
    resolved = qc_service.update_warning_status(
        db,
        warning.id,
        WarningUpdate(status="resolved", expected_annotation_revision=1),
    )
    assert qc_service.persist_computed_qc(db, [item]) == [resolved]
    assert len(warnings_store) == 1
    with pytest.raises(ValueError, match="Conflicting QC results"):
        qc_service.persist_computed_qc(db, [item, replace(item, reason=None)])
    assert qc_service.persist_computed_qc(db, [replace(item, scene_id="other")]) == []
    assert qc_service.list_workspace_warnings(db, ws_id) == [resolved]

    # Wrong revision -> 409 STALE_WARNING
    with pytest.raises(QCConflictError) as exc_stale:
        qc_service.update_warning_status(
            db,
            warning.id,
            WarningUpdate(status="resolved", expected_annotation_revision=2),
        )
    assert exc_stale.value.code == "STALE_WARNING"

    # Re-run QC after label is updated to rev 2 and now passes (0 warnings) -> old warning obsolete
    annotations_store[ann_empty_id]["revision"] = 2
    assert qc_service.persist_computed_qc(db, [item]) == []
    assert warnings_store[warning.id]["status"] == "resolved"
    recheck = qc_service.evaluate_and_persist(
        db,
        ds,
        [
            AnnotationForQC(
                id=ann_empty_id,
                track_id=track_id,
                scene_id="demo-scene",
                frame_id="demo-000",
                class_id="car",
                source="keyframe",
                revision=2,
                cuboid=good_f0,
            )
        ],
        thresholds=th,
    )
    assert recheck == []
    assert warnings_store[warning.id]["status"] == "obsolete"
    assert qc_service.list_workspace_warnings(db, ws_id, include_obsolete=False) == []

    # Updating an obsolete warning -> 409 WARNING_OBSOLETE
    with pytest.raises(QCConflictError) as exc_obs:
        qc_service.update_warning_status(
            db,
            warning.id,
            WarningUpdate(status="resolved", expected_annotation_revision=1),
        )
    assert exc_obs.value.code == "WARNING_OBSOLETE"

    # Unknown workspace -> 404
    with pytest.raises(QCNotFoundError):
        qc_service.list_workspace_warnings(db, uuid4())
