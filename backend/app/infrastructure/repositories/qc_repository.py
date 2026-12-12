"""SQLAlchemy 2 Core repository for egoflow.qc_warnings.

Repositories never commit independently; application services own transactions (AGENTS.md §4).
"""

from collections.abc import Sequence
from uuid import UUID, uuid4

import sqlalchemy as sa

from app.infrastructure.database.models.schema import (
    annotations,
    qc_warnings,
    tracks,
    workspaces,
)


def workspace_exists(db, workspace_id: UUID) -> bool:
    stmt = sa.select(workspaces.c.id).where(workspaces.c.id == workspace_id)
    return db.execute(stmt).scalar_one_or_none() is not None


def list_warnings_by_workspace(
    db,
    workspace_id: UUID,
    *,
    include_obsolete: bool = True,
) -> list[dict]:
    # Expose stale results as history even if a mutation missed the invalidation hook.
    current = sa.and_(
        tracks.c.deleted_at.is_(None),
        annotations.c.id.is_not(None),
        annotations.c.revision == qc_warnings.c.annotation_revision,
    )
    status = sa.case((current, qc_warnings.c.status), else_="obsolete")
    stmt = (
        sa.select(*[c for c in qc_warnings.c if c.name != "status"], status.label("status"))
        .select_from(qc_warnings)
        .join(tracks, qc_warnings.c.track_id == tracks.c.id)
        .outerjoin(annotations, qc_warnings.c.annotation_id == annotations.c.id)
        .where(tracks.c.workspace_id == workspace_id)
        .order_by(qc_warnings.c.created_at.desc(), qc_warnings.c.id.asc())
    )
    if not include_obsolete:
        stmt = stmt.where(current, qc_warnings.c.status != "obsolete")
    return [dict(row) for row in db.execute(stmt).mappings().all()]


def get_warning_by_id(
    db,
    warning_id: UUID,
    *,
    for_update: bool = False,
) -> dict | None:
    stmt = sa.select(qc_warnings).where(qc_warnings.c.id == warning_id)
    if for_update:
        stmt = stmt.with_for_update()
    row = db.execute(stmt).mappings().one_or_none()
    return dict(row) if row is not None else None


def _annotation_state():
    return (
        sa.select(
            annotations.c.id,
            annotations.c.track_id,
            annotations.c.scene_id,
            annotations.c.frame_id,
            annotations.c.source,
            annotations.c.revision,
        )
        .select_from(tracks)
        .join(annotations, annotations.c.track_id == tracks.c.id)
        .where(tracks.c.deleted_at.is_(None))
    )


def lock_annotation_states(db, annotation_ids: Sequence[UUID]) -> dict[UUID, dict]:
    """Serialize concurrent QC writers even when there is no warning to lock yet."""
    stmt = (
        _annotation_state()
        .where(annotations.c.id.in_(annotation_ids))
        .order_by(tracks.c.id, annotations.c.id)
        .with_for_update()
    )
    return {row["id"]: dict(row) for row in db.execute(stmt).mappings()}


def lock_active_warnings(db, targets: Sequence[tuple[UUID, str]]) -> list[dict]:
    stmt = (
        sa.select(qc_warnings)
        .where(
            sa.tuple_(qc_warnings.c.track_id, qc_warnings.c.frame_id).in_(targets),
            qc_warnings.c.status != "obsolete",
        )
        .order_by(qc_warnings.c.id)
        .with_for_update()
    )
    return [dict(row) for row in db.execute(stmt).mappings()]


def refresh_warning(db, warning_id: UUID, point_count: int, reason: str) -> dict:
    stmt = (
        sa.update(qc_warnings)
        .where(qc_warnings.c.id == warning_id)
        .values(point_count=point_count, reason=reason)
        .returning(qc_warnings)
    )
    return dict(db.execute(stmt).mappings().one())


def get_annotation_state(db, annotation_id: UUID) -> dict | None:
    stmt = _annotation_state().where(annotations.c.id == annotation_id)
    row = db.execute(stmt).mappings().one_or_none()
    return dict(row) if row is not None else None


def obsolete_warnings_for_frames(
    db,
    track_id: UUID,
    frame_ids: Sequence[str],
) -> int:
    """Mark all active warnings for a track's affected frames as obsolete."""
    unique_frames = list(dict.fromkeys(frame_ids))
    if not unique_frames:
        return 0
    stmt = (
        sa.update(qc_warnings)
        .where(
            qc_warnings.c.track_id == track_id,
            qc_warnings.c.frame_id.in_(unique_frames),
            qc_warnings.c.status != "obsolete",
        )
        .values(status="obsolete")
    )
    return int(db.execute(stmt).rowcount or 0)


def obsolete_warnings_for_track(db, track_id: UUID) -> int:
    """Mark all active warnings for a deleted track as obsolete."""
    stmt = (
        sa.update(qc_warnings)
        .where(
            qc_warnings.c.track_id == track_id,
            qc_warnings.c.status != "obsolete",
        )
        .values(status="obsolete")
    )
    return int(db.execute(stmt).rowcount or 0)


def insert_warnings(db, rows: Sequence[dict]) -> list[dict]:
    if not rows:
        return []
    prepared = [
        {
            "id": row.get("id", uuid4()),
            "track_id": row["track_id"],
            "scene_id": row["scene_id"],
            "frame_id": row["frame_id"],
            "annotation_id": row["annotation_id"],
            "annotation_revision": row["annotation_revision"],
            "point_count": row["point_count"],
            "reason": row["reason"],
            "status": row.get("status", "unread"),
        }
        for row in rows
    ]
    stmt = sa.insert(qc_warnings).values(prepared).returning(qc_warnings)
    return [dict(row) for row in db.execute(stmt).mappings().all()]


def update_warning_status(db, warning_id: UUID, new_status: str) -> dict | None:
    stmt = (
        sa.update(qc_warnings)
        .where(qc_warnings.c.id == warning_id)
        .values(status=new_status)
        .returning(qc_warnings)
    )
    row = db.execute(stmt).mappings().one_or_none()
    return dict(row) if row is not None else None
