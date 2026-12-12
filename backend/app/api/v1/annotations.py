"""T04 read path plus T05 mutations. Writes stay 501 until T02 injects a store."""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.domain.entities.cuboid import Cuboid as DomainCuboid
from app.infrastructure.datasets.base import Dataset
from app.infrastructure.repositories.base import AnnotationStore
from app.schemas.annotation import (
    BenchmarkEvent,
    FrameAnnotationOrPreview,
    KeyframeWrite,
    PropagationResult,
    TrackCreate,
    TrackUpdate,
    WarningUpdate,
)
from app.services.annotation_service import AnnotationService, get_annotation_store
from app.services.dataset_service import get_dataset

DatasetDep = Annotated[Dataset, Depends(get_dataset)]
StoreDep = Annotated[AnnotationStore | None, Depends(get_annotation_store)]

router = APIRouter(tags=["planned-annotation-api"], responses={501: {"description": "Planned; not implemented"}})


def pending(task: str):
    raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, detail={"code": "NOT_IMPLEMENTED", "task": task})


@router.get("/workspaces/{workspace_id}/tracks")
def list_tracks(workspace_id: UUID):
    pending("T02")


@router.post("/tracks", status_code=201)
def create_track(payload: TrackCreate):
    pending("T02")


@router.get("/tracks/{track_id}/keyframes")
def list_keyframes(track_id: UUID):
    pending("T02")


@router.put("/tracks/{track_id}/keyframes/{frame_id}", response_model=PropagationResult)
def confirm_keyframe(track_id: UUID, frame_id: str, payload: KeyframeWrite,
                     dataset: DatasetDep, store: StoreDep):
    if store is None:
        pending("T02/T05")
    c = payload.cuboid
    return AnnotationService(dataset, store).confirm_keyframe(
        track_id, frame_id, DomainCuboid(tuple(c.center), tuple(c.size_lwh),
                                         tuple(c.orientation_wxyz)),
        payload.expected_track_revision)


@router.delete("/tracks/{track_id}/keyframes/{frame_id}", response_model=PropagationResult)
def delete_keyframe(track_id: UUID, frame_id: str, expected_track_revision: int,
                    dataset: DatasetDep, store: StoreDep):
    if store is None:
        pending("T02/T05")
    return AnnotationService(dataset, store).remove_keyframe(
        track_id, frame_id, expected_track_revision)


@router.patch("/tracks/{track_id}", response_model=PropagationResult)
def update_track(track_id: UUID, payload: TrackUpdate,
                 dataset: DatasetDep, store: StoreDep):
    if store is None:
        pending("T02/T05")
    return AnnotationService(dataset, store).update_end_frame(
        track_id, payload.end_frame, payload.expected_track_revision)


@router.delete("/tracks/{track_id}")
def delete_track(track_id: UUID, expected_track_revision: int):
    pending("T02/T05")


@router.get("/workspaces/{workspace_id}/frames/{frame_id}/annotations",
           response_model=list[FrameAnnotationOrPreview])
def frame_annotations(workspace_id: UUID, frame_id: str, dataset: DatasetDep, store: StoreDep):
    return AnnotationService(dataset, store).frame_annotations(workspace_id, frame_id)


@router.get("/workspaces/{workspace_id}/warnings")
def warnings(workspace_id: UUID):
    pending("T06")


@router.patch("/warnings/{warning_id}")
def update_warning(warning_id: UUID, payload: WarningUpdate):
    pending("T06")


@router.post("/workspaces/{workspace_id}/export")
def export_annotations(workspace_id: UUID):
    pending("T07")


@router.post("/benchmark/events")
def log_event(payload: BenchmarkEvent):
    pending("T07")
