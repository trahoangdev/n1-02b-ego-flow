"""Validate or explicitly import one nuScenes scene into a migrated EgoFlow database."""
import argparse
import json
import sys
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import get_settings
from app.infrastructure.database.connection import get_engine
from app.infrastructure.datasets.base import DatasetError
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset
from app.infrastructure.repositories.dataset_metadata import (
    import_scene_metadata,
    scene_manifest,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene", required=True, help="nuScenes scene name or token")
    parser.add_argument("--commit", action="store_true", help="Import into configured DATABASE_URL")
    args = parser.parse_args()
    settings = get_settings()
    try:
        dataset = NuScenesDataset(settings.resolved_dataset_root, settings.nuscenes_version)
        manifest, warnings = scene_manifest(dataset, args.scene)
        report = dict(zip(("scenes", "frames", "camera_samples"), map(len, manifest), strict=True))
        report.update(warnings=warnings, mode="import" if args.commit else "dry-run")
        if args.commit:
            with get_engine().begin() as connection:
                report["inserted"] = import_scene_metadata(connection, manifest)
    except (DatasetError, RuntimeError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    except SQLAlchemyError as exc:
        parser.exit(1, f"Metadata import rolled back ({type(exc).__name__}). Check schema and import role.\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
