"""Persist validated, sensor-only metadata in the caller's transaction."""
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.infrastructure.database.models.schema import camera_samples, frames, scenes
from app.infrastructure.datasets.base import DatasetError
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset


def scene_manifest(dataset: NuScenesDataset, scene_key: str):
    candidates = [s for s in dataset.scenes() if scene_key in (s.id, s.name)]
    if len(candidates) != 1:
        raise DatasetError("Expected one scene matching the supplied name or token")
    scene = candidates[0]
    scene_rows = [dict(scene.model_dump(), dataset_version=dataset.version)]
    frame_rows, camera_rows = [], []
    missing_cameras = []
    for summary in dataset.frames(scene.id):
        frame = dataset.frame(summary.id)
        frame_rows.append(dict(
            summary.model_dump(), lidar_sample_data_id=frame.lidar_sample_data_id,
            lidar_path=dataset.asset_path(frame.id, "LIDAR_TOP").relative_to(dataset.root).as_posix(),
            global_from_ego=frame.global_from_ego.model_dump(mode="json"),
            ego_from_lidar=frame.ego_from_lidar.model_dump(mode="json"),
        ))
        for camera in frame.cameras:
            if camera.warning:
                missing_cameras.append((frame.frame_index, camera.channel, camera.warning))
            # Metadata survives a missing local JPEG. Asset availability is checked at read time.
            if camera.sample_data_id is None:
                continue
            camera_rows.append(dict(
                camera.model_dump(mode="json", exclude={"image_url", "available", "warning"}),
                frame_id=frame.id,
                image_path=dataset.asset_path(frame.id, camera.channel).relative_to(dataset.root).as_posix(),
            ))
    return (scene_rows, frame_rows, camera_rows), missing_cameras


def import_scene_metadata(connection, manifest):
    inserted = {}
    for table, records in zip((scenes, frames, camera_samples), manifest, strict=True):
        key = next(iter(table.primary_key.columns))
        ids = [row[key.name] for row in records]
        if not records:
            inserted[table.name] = 0
            continue
        if len(ids) != len(set(ids)):
            raise DatasetError(f"Duplicate source tokens in {table.name}")

        statement = insert(table).values(records).on_conflict_do_nothing(index_elements=[key])
        inserted[table.name] = len(connection.execute(statement.returning(key)).scalars().all())
        stored = {
            row[key.name]: dict(row) for row in
            connection.execute(select(table).where(key.in_(ids))).mappings()
        }
        if any(stored.get(row[key.name]) != row for row in records):
            raise DatasetError(f"Existing metadata conflicts with dataset in {table.name}")
    return inserted
