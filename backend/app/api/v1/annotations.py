"""Reserved API surface. Unimplemented annotation/export/benchmark routes fail closed (501)."""
from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from app.schemas.annotation import BenchmarkEvent, KeyframeWrite, TrackCreate, TrackUpdate

router = APIRouter(
    tags=["planned-annotation-api"],
    responses={501: {"description": "Planned; not implemented"}},
)


def pending(task: str):
    raise HTTPException(
        status.HTTP_501_NOT_IMPLEMENTED,
        detail={"code": "NOT_IMPLEMENTED", "task": task},
    )


@router.get("/workspaces/{workspace_id}/tracks")
def list_tracks(workspace_id: UUID):
    pending("T02")


@router.post("/tracks", status_code=201)
def create_track(payload: TrackCreate):
    pending("T02")


@router.get("/tracks/{track_id}/keyframes")
def list_keyframes(track_id: UUID):
    pending("T02")


@router.put("/tracks/{track_id}/keyframes/{frame_id}")
def confirm_keyframe(track_id: UUID, frame_id: str, payload: KeyframeWrite):
    pending("T02/T05")


@router.delete("/tracks/{track_id}/keyframes/{frame_id}")
def delete_keyframe(track_id: UUID, frame_id: str, expected_track_revision: int):
    pending("T02/T05")


@router.patch("/tracks/{track_id}")
def update_track(track_id: UUID, payload: TrackUpdate):
    pending("T02/T05")


@router.delete("/tracks/{track_id}")
def delete_track(track_id: UUID, expected_track_revision: int):
    pending("T02/T05")


@router.get("/workspaces/{workspace_id}/frames/{frame_id}/annotations")
def frame_annotations(workspace_id: UUID, frame_id: str):
    pending("T02/T04/T05")


@router.post("/workspaces/{workspace_id}/export")
def export_annotations(workspace_id: UUID):
    pending("T07")


@router.post("/benchmark/events")
def log_event(payload: BenchmarkEvent):
    pending("T07")
