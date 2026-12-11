from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
import math

from .dataset import Quat, Vec3


class Cuboid(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    coordinate_system: Literal["global"] = "global"
    center: Vec3
    size_lwh: Vec3
    orientation_wxyz: Quat

    @field_validator("size_lwh")
    @classmethod
    def positive_size(cls, value):
        if any(x <= 0 for x in value):
            raise ValueError("Cuboid dimensions must be positive")
        return value

    @field_validator("orientation_wxyz")
    @classmethod
    def unit_quaternion(cls, value):
        if not math.isclose(math.hypot(*value), 1.0, rel_tol=0.0, abs_tol=1e-6):
            raise ValueError("Expected a unit quaternion in wxyz order")
        return value


class KeyframeWrite(BaseModel):
    cuboid: Cuboid
    expected_track_revision: int = Field(ge=0)


class TrackCreate(BaseModel):
    workspace_id: UUID
    frame_id: str
    class_id: str = Field(min_length=1, max_length=80)
    cuboid: Cuboid


class TrackUpdate(BaseModel):
    end_frame: int | None = Field(ge=0)
    expected_track_revision: int = Field(ge=0)


class WarningUpdate(BaseModel):
    status: Literal["acknowledged", "resolved"]
    expected_annotation_revision: int = Field(ge=1)


class BenchmarkEvent(BaseModel):
    run_id: UUID
    event_type: str
    frame_id: str | None = None
    track_id: UUID | None = None
    duration_ms: float | None = Field(default=None, ge=0)
