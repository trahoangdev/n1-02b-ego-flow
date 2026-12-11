from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
import math

Vec3 = tuple[float, float, float]
Quat = tuple[float, float, float, float]
Matrix3 = tuple[Vec3, Vec3, Vec3]
Channel = Literal[
    "CAM_FRONT_LEFT", "CAM_FRONT", "CAM_FRONT_RIGHT",
    "CAM_BACK_LEFT", "CAM_BACK", "CAM_BACK_RIGHT",
]
CHANNELS = (
    "CAM_FRONT_LEFT", "CAM_FRONT", "CAM_FRONT_RIGHT",
    "CAM_BACK_LEFT", "CAM_BACK", "CAM_BACK_RIGHT",
)


class Pose(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    translation: Vec3
    rotation_wxyz: Quat

    @field_validator("rotation_wxyz")
    @classmethod
    def unit_quaternion(cls, value):
        if not math.isclose(math.hypot(*value), 1.0, rel_tol=0, abs_tol=1e-6):
            raise ValueError("Expected unit pose quaternion wxyz")
        return value


class Scene(BaseModel):
    id: str
    name: str
    frame_count: int = Field(ge=0)


class FrameSummary(BaseModel):
    id: str
    scene_id: str
    frame_index: int = Field(ge=0)
    timestamp_us: int


class CameraSample(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    channel: Channel
    sample_data_id: str | None = None
    timestamp_us: int | None = None
    width: int | None = None
    height: int | None = None
    intrinsics: Matrix3 | None = None
    ego_from_camera: Pose | None = None
    global_from_ego: Pose | None = None
    image_url: str | None = None
    available: bool = False
    warning: str | None = None


class FrameDetail(FrameSummary):
    lidar_sample_data_id: str
    global_from_ego: Pose
    ego_from_lidar: Pose
    pointcloud_url: str
    cameras: list[CameraSample]
