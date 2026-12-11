import json
from pathlib import Path
import numpy as np
import pytest
from scipy.spatial.transform import Rotation
from app.domain.entities.cuboid import Cuboid
from app.domain.geometry.transforms import (transform_matrix, inverse_transform, transform_cuboid,
    global_from_lidar, lidar_target_from_source, rotation_wxyz, to_wxyz)
from app.domain.geometry.projection import project_points, camera_from_global
from app.domain.propagation.segment_planner import plan_segments, preview_source
from app.domain.propagation.interpolation import interpolate
from app.domain.propagation.extrapolation import extrapolate
from app.domain.quality.point_in_box import count_points

FIX = json.loads((Path(__file__).resolve().parents[3] / 'contracts/fixtures/geometry.json').read_text())

def box(center=(0,0,0), yaw=0):
    return Cuboid(center, (4,2,2), to_wxyz(Rotation.from_euler('z', yaw)))

def test_ego_translation():
    f = FIX['ego_translation']
    def mat(p): return transform_matrix(p['translation'], p['rotation_wxyz'])
    src = global_from_lidar(mat(f['source_global_from_ego']), mat(f['ego_from_lidar']))
    dst = global_from_lidar(mat(f['target_global_from_ego']), mat(f['ego_from_lidar']))
    result = transform_cuboid(lidar_target_from_source(src,dst), box(tuple(f['source_center'])))
    np.testing.assert_allclose(result.center, f['expected_target_center'], atol=1e-8)

def test_ego_rotation_and_calibration_roundtrip():
    yaw90 = to_wxyz(Rotation.from_euler('z', np.pi/2))
    t = global_from_lidar(transform_matrix((10,0,0), yaw90), transform_matrix((1,0,0),yaw90))
    a = box((2,0,0))
    g = transform_cuboid(t,a)
    np.testing.assert_allclose(g.center, (8,1,0), atol=1e-8)
    np.testing.assert_allclose(rotation_wxyz(g.orientation_wxyz).as_matrix(), np.diag([-1,-1,1]), atol=1e-8)
    back = transform_cuboid(inverse_transform(t),g)
    np.testing.assert_allclose(back.center,a.center,atol=1e-8)
    np.testing.assert_allclose(rotation_wxyz(back.orientation_wxyz).as_matrix(),np.eye(3),atol=1e-8)

@pytest.mark.parametrize('case',FIX['segments'])
def test_bounded_segments(case):
    p=plan_segments(case['anchors'],12)
    assert list(p.interpolated)==case['interpolated']
    assert list(p.extrapolated)==case['extrapolated']

def test_end_frame_and_preview():
    assert plan_segments([0,4],12,6).extrapolated==(5,6)
    assert preview_source([0,4],12,0,None)==4
    assert preview_source([0,4],12,0,6) is None
    assert preview_source([3],2,3,None) is None
    with pytest.raises(ValueError): plan_segments([0,4,7],12,6)
    with pytest.raises(ValueError): plan_segments([0,0],12)

def test_timestamp_interp_shortest_arc():
    a,b=box((0,0,0),np.deg2rad(170)),box((8,0,0),np.deg2rad(-170))
    out=interpolate(a,b,0,4_000_000,2_000_000)
    np.testing.assert_allclose(out.center,(4,0,0))
    np.testing.assert_allclose(rotation_wxyz(out.orientation_wxyz).apply([1,0,0]),[-1,0,0],atol=1e-8)
    with pytest.raises(ValueError): interpolate(a,b,1,1,1)

def test_extrapolation():
    a,b=box((0,0,0),0),box((2,0,0),np.pi/4)
    out=extrapolate(a,b,0,2_000_000,4_000_000)
    np.testing.assert_allclose(out.center,(4,0,0))
    np.testing.assert_allclose(rotation_wxyz(out.orientation_wxyz).apply([1,0,0]),[0,1,0],atol=1e-8)

def test_point_in_rotated_box():
    assert count_points([[0,0,0],[0,1.9,0],[1.1,0,0],[0,2,0]],box(yaw=np.pi/2))==3

def test_projection():
    p=FIX['projection']; pixels, valid=project_points(p['global_points'],np.eye(4),p['intrinsics'])
    assert list(valid)==p['expected_valid']
    np.testing.assert_allclose(pixels[0],p['expected_pixel'],atol=1e-6)
    assert np.isnan(pixels[1]).all()
    c=camera_from_global(transform_matrix((1,0,0),(1,0,0,0)),np.eye(4))
    pixels,valid=project_points([[1,0,10]],c,p['intrinsics'])
    np.testing.assert_allclose(pixels[0],[320,240],atol=1e-6)
