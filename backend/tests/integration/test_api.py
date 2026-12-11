from fastapi.testclient import TestClient
import numpy as np
from app.main import create_app
from app.services.dataset_service import get_dataset
from app.infrastructure.datasets.demo_loader import DemoDataset


def client():
    app=create_app(); app.dependency_overrides[get_dataset]=DemoDataset
    return TestClient(app)


def test_read_only_demo():
    c=client(); health=c.get('/api/v1/health').json()
    assert health['status']=='ok' and not health['annotation_enabled'] and not health['database_checked']
    assert c.get('/api/v1/scenes').json()[0]['frame_count']==13
    frames=c.get('/api/v1/scenes/demo-scene/frames').json(); assert len(frames)==13
    f=c.get('/api/v1/frames/demo-004').json(); assert f['frame_index']==4 and len(f['cameras'])==6
    assert not any(v['available'] for v in f['cameras'])
    p=c.get(f['pointcloud_url']); assert p.status_code==200
    assert int(p.headers['X-Point-Count'])*16==len(p.content)
    assert np.isfinite(np.frombuffer(p.content,dtype='<f4')).all()
    assert c.get('/api/v1/frames/missing').status_code==404
    assert c.get('/api/v1/frames/demo-000/cameras/CAM_FRONT/image').status_code==404


def test_annotation_fail_closed():
    c=client(); uid='11111111-1111-4111-8111-111111111111'
    data={'cuboid':{'center':[1,2,3],'size_lwh':[4,2,1],'orientation_wxyz':[1,0,0,0]},'expected_track_revision':1}
    r=c.put(f'/api/v1/tracks/{uid}/keyframes/demo-000',json=data)
    assert r.status_code==501 and r.json()['detail']['code']=='NOT_IMPLEMENTED'
    data['cuboid']['size_lwh']=[-1,2,3]
    assert c.put(f'/api/v1/tracks/{uid}/keyframes/demo-000',json=data).status_code==422


def test_contract_routes():
    paths=client().get('/openapi.json').json()['paths']
    assert '/api/v1/frames/{frame_id}/pointcloud' in paths
    assert '501' in paths['/api/v1/tracks/{track_id}/keyframes/{frame_id}']['put']['responses']
    assert not any('ground_truth' in p or 'reference_label' in p for p in paths)
