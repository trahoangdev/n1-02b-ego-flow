from functools import lru_cache

from app.config import get_settings
from app.infrastructure.datasets.demo_loader import DemoDataset
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset
from app.infrastructure.datasets.base import Dataset


@lru_cache
def get_dataset() -> Dataset:
    settings = get_settings()
    if settings.dataset_mode == "demo":
        return DemoDataset()
    return NuScenesDataset(settings.resolved_dataset_root, settings.nuscenes_version)
