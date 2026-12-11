from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    app_env: str = "development"
    dataset_mode: Literal["demo", "nuscenes"] = "demo"
    dataset_root: Path = ROOT / "data/raw/nuscenes"
    nuscenes_version: str = "v1.0-mini"
    database_url: SecretStr = SecretStr("")
    migration_database_url: SecretStr = SecretStr("")
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def resolved_dataset_root(self) -> Path:
        return (ROOT / self.dataset_root).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
