import json
import os

import numpy as np
import pytest
from sqlalchemy import create_engine, select

from app.infrastructure.database.connection import postgres_url
from app.infrastructure.database.models.schema import frames, scenes
from app.infrastructure.datasets.base import DatasetError
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset
from app.infrastructure.repositories.dataset_metadata import import_scene_metadata, scene_manifest


@pytest.fixture
def dataset(tmp_path):
    version=tmp_path/'v1.0-mini'; version.mkdir()
    def put(name,rows): (version/f'{name}.json').write_text(json.dumps(rows))
    def pose(token,x): return {'token':token,'translation':[x,0,0],'rotation':[1,0,0,0]}
    put('scene',[{'token':'scene','name':'Fixture','first_sample_token':'f0','nbr_samples':1}])
    put('sample',[{'token':'f0','scene_token':'scene','next':''}])
    put('sensor',[{'token':'lidar','channel':'LIDAR_TOP'},{'token':'cam','channel':'CAM_FRONT'}])
    put('calibrated_sensor',[dict(pose('cal-l',0),sensor_token='lidar'),dict(pose('cal-c',1),sensor_token='cam',camera_intrinsic=[[100,0,320],[0,100,240],[0,0,1]])])
    put('ego_pose',[dict(pose('ego-l',0),timestamp=1000),dict(pose('ego-c',2),timestamp=1200)])
    put('sample_data',[{'token':'l0','sample_token':'f0','is_key_frame':True,'calibrated_sensor_token':'cal-l','ego_pose_token':'ego-l','timestamp':1000,'filename':'lidar.bin'},
        {'token':'c0','sample_token':'f0','is_key_frame':True,'calibrated_sensor_token':'cal-c','ego_pose_token':'ego-c','timestamp':1200,'filename':'front.jpg','width':640,'height':480}])
    (tmp_path/'lidar.bin').write_bytes(np.array([[1,2,3,.5,4]],dtype='<f4').tobytes())
    # Test path and metadata availability, not JPEG decoding.
    (tmp_path/'front.jpg').write_bytes(b'fixture-image-bytes')
    # Deliberately invalid GT file proves loader never opens it.
    (version/'sample_annotation.json').write_text('NOT JSON')
    return NuScenesDataset(tmp_path,'v1.0-mini')


def test_metadata_reader_without_reference_labels(dataset):
    f=dataset.frame('f0'); assert f.timestamp_us==1000 and len(f.cameras)==6
    camera=next(c for c in f.cameras if c.channel=='CAM_FRONT')
    assert camera.available and camera.timestamp_us==1200 and camera.global_from_ego.translation==(2,0,0)
    np.testing.assert_allclose(np.frombuffer(dataset.pointcloud('f0'),dtype='<f4'),[1,2,3,.5])
    assert dataset.camera_image('f0','CAM_FRONT')==dataset.root/'front.jpg'
    (dataset.root/'front.jpg').unlink()
    camera = next(c for c in dataset.frame('f0').cameras if c.channel == 'CAM_FRONT')
    assert not camera.available and camera.image_url is None and camera.warning == 'Missing image file'
    manifest, warnings = scene_manifest(dataset, "Fixture")
    assert [row["sample_data_id"] for row in manifest[2]] == ["c0"]
    assert (0, "CAM_FRONT", "Missing image file") in warnings
    dataset.poses['ego-c']['timestamp'] = 1000
    camera = next(c for c in dataset.frame('f0').cameras if c.channel == 'CAM_FRONT')
    assert not camera.available and camera.global_from_ego is None
    manifest, _ = scene_manifest(dataset, "Fixture")
    assert not manifest[2]


def test_sensor_only_import_rows(dataset):
    (scenes, frames, cameras), warnings = scene_manifest(dataset, "Fixture")
    assert [scene["id"] for scene in scenes] == ["scene"]
    assert [(f["id"], f["frame_index"], f["timestamp_us"], f["lidar_path"]) for f in frames] == [
        ("f0", 0, 1000, "lidar.bin"),
    ]
    assert [(c["sample_data_id"], c["frame_id"], c["image_path"], c["timestamp_us"]) for c in cameras] == [
        ("c0", "f0", "front.jpg", 1200),
    ]
    assert len(warnings) == 5 and "annotations" not in frames[0]


def test_import_replay_on_disposable_postgres(dataset):
    url = os.getenv("EGOFLOW_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires an explicitly configured disposable PostgreSQL database")
    manifest, _ = scene_manifest(dataset, "Fixture")
    engine = create_engine(postgres_url(url), hide_parameters=True)
    try:
        with engine.connect() as connection, connection.begin() as tx:
            assert import_scene_metadata(connection, manifest) == {"scenes": 1, "frames": 1, "camera_samples": 1}
            assert import_scene_metadata(connection, manifest) == {"scenes": 0, "frames": 0, "camera_samples": 0}
            # A camera token conflict occurs only after the new scene and frame are inserted.
            conflicting = (
                [dict(manifest[0][0], id="scene-conflict")],
                [dict(manifest[1][0], id="frame-conflict", scene_id="scene-conflict")],
                [dict(manifest[2][0], frame_id="frame-conflict")],
            )
            with (
                pytest.raises(DatasetError, match="conflicts with dataset in camera_samples"),
                connection.begin_nested(),
            ):
                import_scene_metadata(connection, conflicting)
            assert connection.scalar(select(scenes.c.id).where(scenes.c.id == "scene-conflict")) is None
            assert connection.scalar(select(frames.c.id).where(frames.c.id == "frame-conflict")) is None
            assert import_scene_metadata(connection, manifest) == {"scenes": 0, "frames": 0, "camera_samples": 0}
            tx.rollback()
    finally:
        engine.dispose()
