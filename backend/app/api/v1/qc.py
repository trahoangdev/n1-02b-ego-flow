"""T06a QC Warnings REST API routes."""
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import OperationalError

from app.infrastructure.database.connection import get_session_factory
from app.schemas.qc import QcWarningOut, WarningUpdate
from app.services import qc_service
from app.services.qc_service import QCConflictError, QCNotFoundError

router = APIRouter(tags=["qc"])


def get_qc_db():
    try:
        factory = get_session_factory()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "DATABASE_UNAVAILABLE", "message": str(exc)},
        ) from exc
    with factory() as session:
        yield session


QCDB = Annotated[Any, Depends(get_qc_db)]


@router.get("/workspaces/{workspace_id}/warnings", response_model=list[QcWarningOut])
def list_warnings(
    workspace_id: UUID,
    db: QCDB,
    include_obsolete: bool = Query(default=True),
):
    try:
        return qc_service.list_workspace_warnings(
            db, workspace_id, include_obsolete=include_obsolete
        )
    except QCNotFoundError as exc:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    except OperationalError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "DATABASE_UNAVAILABLE", "message": "Database temporarily unavailable"},
        ) from exc


@router.patch("/warnings/{warning_id}", response_model=QcWarningOut)
def update_warning(
    warning_id: UUID,
    payload: WarningUpdate,
    db: QCDB,
):
    try:
        return qc_service.update_warning_status(db, warning_id, payload)
    except QCNotFoundError as exc:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    except QCConflictError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    except OperationalError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "DATABASE_UNAVAILABLE", "message": "Database temporarily unavailable"},
        ) from exc
