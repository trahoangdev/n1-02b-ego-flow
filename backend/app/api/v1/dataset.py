from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import FileResponse

from app.infrastructure.datasets.base import Dataset
from app.schemas.dataset import CameraSample, Channel, FrameDetail, FrameSummary, Scene
from app.services.dataset_service import get_dataset

router = APIRouter(tags=["dataset"])


@router.get("/scenes", response_model=list[Scene])
def scenes(dataset: Dataset = Depends(get_dataset)):
    return dataset.scenes()


@router.get("/scenes/{scene_id}/frames", response_model=list[FrameSummary])
def frames(scene_id: str, dataset: Dataset = Depends(get_dataset)):
    return dataset.frames(scene_id)


@router.get("/frames/{frame_id}", response_model=FrameDetail)
def frame(frame_id: str, dataset: Dataset = Depends(get_dataset)):
    return dataset.frame(frame_id)


@router.get("/frames/{frame_id}/pointcloud", response_class=Response,
            responses={200: {"content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}}})
def pointcloud(frame_id: str, dataset: Dataset = Depends(get_dataset)):
    raw = dataset.pointcloud(frame_id)
    return Response(raw, media_type="application/octet-stream", headers={
        "X-Point-Count": str(len(raw) // 16), "X-Point-Layout": "float32-le:x,y,z,intensity",
        "Cache-Control": "private, max-age=300",
    })


@router.get("/frames/{frame_id}/cameras", response_model=list[CameraSample])
def cameras(frame_id: str, dataset: Dataset = Depends(get_dataset)):
    return dataset.frame(frame_id).cameras


@router.get("/frames/{frame_id}/cameras/{channel}/image", response_class=FileResponse,
            responses={200: {"content": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}}}})
def camera_image(frame_id: str, channel: Channel, dataset: Dataset = Depends(get_dataset)):
    path = dataset.camera_image(frame_id, channel)
    if not path.is_file():
        raise HTTPException(404, "Camera image unavailable")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=300"})
