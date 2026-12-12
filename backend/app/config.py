from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]

DEFAULT_QC_MIN_POINTS_BY_CLASS: dict[str, int] = {
    "car": 10,
    "truck": 15,
    "bus": 15,
    "trailer": 15,
    "construction_vehicle": 12,
    "pedestrian": 3,
    "motorcycle": 5,
    "bicycle": 5,
    "traffic_cone": 2,
    "barrier": 4,
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    app_env: str = "development"
    dataset_mode: Literal["demo", "nuscenes"] = "demo"
    dataset_root: Path = ROOT / "data/raw/nuscenes"
    nuscenes_version: str = "v1.0-mini"
    database_url: SecretStr = SecretStr("")
    migration_database_url: SecretStr = SecretStr("")
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # T06a: Configurable provisional QC thresholds (overridable via .env)
    qc_min_points_default: int = Field(default=5, ge=0)
    qc_min_points_by_class: dict[str, int] = Field(
        default_factory=lambda: dict(DEFAULT_QC_MIN_POINTS_BY_CLASS)
    )
    qc_point_epsilon_m: float = Field(default=1e-6, ge=0.0)

    @property
    def resolved_dataset_root(self) -> Path:
        return (ROOT / self.dataset_root).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
