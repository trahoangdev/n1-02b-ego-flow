import json
import numpy as np
from app.infrastructure.datasets.nuscenes_loader import NuScenesDataset


def test_metadata_reader_without_reference_labels(tmp_path):
    version=tmp_path/'v1.0-mini'; version.mkdir()
    def put(name,rows): (version/f'{name}.json').write_text(json.dumps(rows))
    def pose(token,x): return {'token':token,'translation':[x,0,0],'rotation':[1,0,0,0]}
    put('scene',[{'token':'scene','name':'Fixture','first_sample_token':'f0','nbr_samples':1}])
    put('sample',[{'token':'f0','scene_token':'scene','next':''}])
    put('sensor',[{'token':'lidar','channel':'LIDAR_TOP'},{'token':'cam','channel':'CAM_FRONT'}])
    put('calibrated_sensor',[dict(pose('cal-l',0),sensor_token='lidar'),dict(pose('cal-c',1),sensor_token='cam',camera_intrinsic=[[100,0,320],[0,100,240],[0,0,1]])])
    put('ego_pose',[pose('ego-l',0),pose('ego-c',2)])
    put('sample_data',[{'token':'l0','sample_token':'f0','is_key_frame':True,'calibrated_sensor_token':'cal-l','ego_pose_token':'ego-l','timestamp':1000,'filename':'lidar.bin'},
        {'token':'c0','sample_token':'f0','is_key_frame':True,'calibrated_sensor_token':'cal-c','ego_pose_token':'ego-c','timestamp':1200,'filename':'front.jpg','width':640,'height':480}])
    (tmp_path/'lidar.bin').write_bytes(np.array([[1,2,3,.5,4]],dtype='<f4').tobytes())
    # Test path and metadata availability, not JPEG decoding.
    (tmp_path/'front.jpg').write_bytes(b'fixture-image-bytes')
    # Deliberately invalid GT file proves loader never opens it.
    (version/'sample_annotation.json').write_text('NOT JSON')
    dataset=NuScenesDataset(tmp_path,'v1.0-mini')
    f=dataset.frame('f0'); assert f.timestamp_us==1000 and len(f.cameras)==6
    camera=next(c for c in f.cameras if c.channel=='CAM_FRONT')
    assert camera.available and camera.timestamp_us==1200 and camera.global_from_ego.translation==(2,0,0)
    np.testing.assert_allclose(np.frombuffer(dataset.pointcloud('f0'),dtype='<f4'),[1,2,3,.5])
    assert dataset.camera_image('f0','CAM_FRONT')==tmp_path/'front.jpg'
