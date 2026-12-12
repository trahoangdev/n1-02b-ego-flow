"""Application service for T06a Quality Control (TR-09).

- Computes point-in-cuboid outside DB transactions so LiDAR I/O never holds DB locks.
- Skips transient Preview items completely.
- Re-verifies annotation_id and revision before persisting; obsoletes prior warnings even
  when a re-evaluation passes with 0 warnings.
- Locks warning rows with SELECT ... FOR UPDATE on status transitions.
- Never auto-approves or auto-rejects annotations (review_status stays untouched).
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from uuid import UUID

from app.config import Settings, get_settings
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import transform_matrix
from app.domain.quality.qc_rules import (
    QCThresholds,
    count_lidar_points_in_global_cuboid,
    decode_xyzi_to_xyz,
    evaluate_point_count,
    is_official_source,
    validate_warning_status_transition,
)
from app.infrastructure.datasets.base import Dataset
from app.infrastructure.repositories import qc_repository
from app.schemas.qc import QcWarningOut, WarningUpdate


class QCNotFoundError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.code = "NOT_FOUND"
        self.message = message


class QCConflictError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class AnnotationForQC:
    """Explicit interface DTO passed from T02a / T05a/b into QC evaluation."""

    id: UUID
    track_id: UUID
    scene_id: str
    frame_id: str
    class_id: str
    source: str
    revision: int
    cuboid: Cuboid


@dataclass(frozen=True)
class ComputedQCItem:
    """Per-annotation QC outcome computed outside DB transactions."""

    annotation_id: UUID
    track_id: UUID
    scene_id: str
    frame_id: str
    annotation_revision: int
    point_count: int
    reason: str | None


def thresholds_from_settings(settings: Settings | None = None) -> QCThresholds:
    cfg = settings or get_settings()
    return QCThresholds(
        default_min_points=cfg.qc_min_points_default,
        class_min_points=dict(cfg.qc_min_points_by_class),
        epsilon_m=cfg.qc_point_epsilon_m,
    )


def _to_warning_out(row: dict) -> QcWarningOut:
    return QcWarningOut(
        id=row["id"],
        track_id=row["track_id"],
        frame_id=row["frame_id"],
        annotation_id=row["annotation_id"],
        annotation_revision=row["annotation_revision"],
        point_count=row["point_count"],
        reason=row["reason"],
        status=row["status"],
    )


def invalidate_for_frames(db, track_id: UUID, frame_ids: Sequence[str]) -> int:
    """Hook for T05a/b: call inside write transaction when labels are edited or retracted."""
    return qc_repository.obsolete_warnings_for_frames(db, track_id, frame_ids)


def invalidate_for_track(db, track_id: UUID) -> int:
    """Hook for T02/T05: call inside write transaction when a track is soft-deleted."""
    return qc_repository.obsolete_warnings_for_track(db, track_id)


def compute_qc_for_annotations(
    dataset: Dataset,
    candidates: Sequence[AnnotationForQC],
    thresholds: QCThresholds | None = None,
) -> list[ComputedQCItem]:
    """Run point-in-cuboid QC outside DB transactions.

    Skips any non-official item (e.g. Preview). Loads each frame's LiDAR point cloud once.
    """
    active_thresholds = thresholds or thresholds_from_settings()
    by_frame: dict[str, list[AnnotationForQC]] = defaultdict(list)
    for item in candidates:
        if not is_official_source(item.source):
            continue
        by_frame[item.frame_id].append(item)

    results: list[ComputedQCItem] = []
    for frame_id, frame_items in by_frame.items():
        frame = dataset.frame(frame_id)
        if any(item.scene_id != frame.scene_id for item in frame_items):
            raise ValueError("QC annotation and dataset frame belong to different scenes")
        points_xyz = decode_xyzi_to_xyz(dataset.pointcloud(frame_id))
        t_global_from_ego = transform_matrix(
            frame.global_from_ego.translation,
            frame.global_from_ego.rotation_wxyz,
        )
        t_ego_from_lidar = transform_matrix(
            frame.ego_from_lidar.translation,
            frame.ego_from_lidar.rotation_wxyz,
        )

        for item in frame_items:
            point_count = count_lidar_points_in_global_cuboid(
                points_xyz=points_xyz,
                global_cuboid=item.cuboid,
                global_from_ego_matrix=t_global_from_ego,
                ego_from_lidar_matrix=t_ego_from_lidar,
                epsilon_m=active_thresholds.epsilon_m,
            )
            evaluation = evaluate_point_count(point_count, item.class_id, active_thresholds)
            results.append(
                ComputedQCItem(
                    annotation_id=item.id,
                    track_id=item.track_id,
                    scene_id=item.scene_id,
                    frame_id=item.frame_id,
                    annotation_revision=item.revision,
                    point_count=evaluation.point_count,
                    reason=evaluation.reason,
                )
            )
    return results


def _lock_current_results(
    db,
    computed_items: Sequence[ComputedQCItem],
) -> dict[tuple[UUID, str], ComputedQCItem]:
    unique = {}
    for item in computed_items:
        key = (item.annotation_id, item.annotation_revision)
        if unique.setdefault(key, item) != item:
            raise ValueError("Conflicting QC results for the same annotation revision")
    if not unique:
        return {}

    # Serialize concurrent first runs even when there is no warning to lock yet.
    annotation_ids = {item.annotation_id for item in unique.values()}
    states = qc_repository.lock_annotation_states(db, list(annotation_ids))
    targets = {}
    for item in unique.values():
        current = states.get(item.annotation_id)
        if (
            current is not None
            and current["track_id"] == item.track_id
            and current["scene_id"] == item.scene_id
            and current["frame_id"] == item.frame_id
            and current["revision"] == item.annotation_revision
            and is_official_source(current["source"])
        ):
            targets[item.track_id, item.frame_id] = item
    return targets


def _retain_warning(db, item: ComputedQCItem, previous: list[dict]) -> dict | None:
    """Keep the most advanced user decision if a previous run left duplicates."""
    matching = [
        row
        for row in previous
        if item.reason is not None
        and row["annotation_id"] == item.annotation_id
        and row["annotation_revision"] == item.annotation_revision
    ]
    priority = {"unread": 0, "acknowledged": 1, "resolved": 2}
    keep = max(matching, key=lambda row: priority[row["status"]], default=None)
    for row in previous:
        if row is not keep:
            qc_repository.update_warning_status(db, row["id"], "obsolete")
    if (
        keep is not None
        and item.reason is not None
        and (keep["point_count"] != item.point_count or keep["reason"] != item.reason)
    ):
        return qc_repository.refresh_warning(db, keep["id"], item.point_count, item.reason)
    return keep


def persist_computed_qc(
    db,
    computed_items: Sequence[ComputedQCItem],
    *,
    commit: bool = False,
) -> list[QcWarningOut]:
    """Return one current warning per failing annotation, including reused warnings."""
    targets = _lock_current_results(db, computed_items)
    active = defaultdict(list)
    if targets:
        for row in qc_repository.lock_active_warnings(db, list(targets)):
            active[row["track_id"], row["frame_id"]].append(row)

    rows_to_insert = []
    results = {}
    for target, item in targets.items():
        keep = _retain_warning(db, item, active[target])
        if item.reason is None:
            continue
        if keep is not None:
            results[target] = keep
        else:
            rows_to_insert.append(asdict(item))

    for row in qc_repository.insert_warnings(db, rows_to_insert):
        results[row["track_id"], row["frame_id"]] = row
    warnings = [_to_warning_out(results[key]) for key in targets if key in results]
    if commit:
        db.commit()
    return warnings


def evaluate_and_persist(
    db,
    dataset: Dataset,
    candidates: Sequence[AnnotationForQC],
    thresholds: QCThresholds | None = None,
    *,
    commit: bool = True,
) -> list[QcWarningOut]:
    """Compute point-in-cuboid outside transaction, then persist verified warnings."""
    computed = compute_qc_for_annotations(dataset, candidates, thresholds=thresholds)
    return persist_computed_qc(db, computed, commit=commit)


def list_workspace_warnings(
    db,
    workspace_id: UUID,
    *,
    include_obsolete: bool = True,
) -> list[QcWarningOut]:
    if not qc_repository.workspace_exists(db, workspace_id):
        raise QCNotFoundError(f"Workspace {workspace_id} not found")
    rows = qc_repository.list_warnings_by_workspace(
        db, workspace_id, include_obsolete=include_obsolete
    )
    return [_to_warning_out(row) for row in rows]


def update_warning_status(
    db,
    warning_id: UUID,
    payload: WarningUpdate,
    *,
    commit: bool = True,
) -> QcWarningOut:
    """Update warning status without creating/modifying keyframes or review_status (TR-09)."""
    warning = qc_repository.get_warning_by_id(db, warning_id, for_update=True)
    if warning is None:
        raise QCNotFoundError(f"Warning {warning_id} not found")

    if warning["status"] == "obsolete":
        raise QCConflictError("WARNING_OBSOLETE", "Warning is already obsolete")

    if warning["annotation_revision"] != payload.expected_annotation_revision:
        raise QCConflictError(
            "STALE_WARNING",
            "Warning annotation_revision does not match expected_annotation_revision",
        )

    annotation_id = warning["annotation_id"]
    current_ann = (
        qc_repository.get_annotation_state(db, annotation_id) if annotation_id is not None else None
    )
    if (
        current_ann is None
        or current_ann["revision"] != warning["annotation_revision"]
        or not is_official_source(current_ann["source"])
    ):
        qc_repository.update_warning_status(db, warning_id, "obsolete")
        if commit:
            db.commit()
        raise QCConflictError(
            "STALE_WARNING",
            "Underlying annotation changed or was withdrawn; warning marked obsolete",
        )

    try:
        validate_warning_status_transition(warning["status"], payload.status)
    except ValueError as exc:
        raise QCConflictError("INVALID_STATUS_TRANSITION", str(exc)) from exc

    updated = qc_repository.update_warning_status(db, warning_id, payload.status)
    if commit:
        db.commit()
    return _to_warning_out(updated)
