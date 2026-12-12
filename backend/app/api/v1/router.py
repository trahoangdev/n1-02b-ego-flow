from fastapi import APIRouter

from app.config import get_settings

from . import annotations, dataset, qc

router = APIRouter(prefix="/api/v1")


@router.get("/health", tags=["health"])
def health():
    return {
        "status": "ok",
        "version": "0.1.0",
        "dataset_mode": get_settings().dataset_mode,
        "annotation_enabled": False,
        "database_checked": False,
    }


router.include_router(dataset.router)
router.include_router(qc.router)
router.include_router(annotations.router)
