import math
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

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


class FrameAnnotation(BaseModel):
    """Persisted/generated annotation returned for a frame (never a Preview)."""
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: UUID | None = None
    track_id: UUID
    frame_id: str
    source: Literal["keyframe", "interpolated", "extrapolated"]
    cuboid: Cuboid
    review_status: Literal["pending", "accepted", "rejected"] = "pending"
    revision: int = Field(default=1, ge=1)
    source_frame_id: str | None = None


class Preview(BaseModel):
    """Transient, non-persistable Preview for an eligible track."""
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    track_id: UUID
    target_frame_id: str
    source_frame_id: str
    source: Literal["preview"] = "preview"
    cuboid: Cuboid


FrameAnnotationOrPreview = Annotated[FrameAnnotation | Preview, Field(discriminator="source")]


class PropagationChange(BaseModel):
    """One frame touched by a T05 bounded recompute."""
    model_config = ConfigDict(extra="forbid")
    track_id: UUID
    frame_id: str
    frame_index: int
    source: Literal["keyframe", "interpolated", "extrapolated", "retracted"]
    revision: int | None = Field(default=None, ge=1)
    action: Literal["created", "updated", "replaced", "retracted", "unchanged"]


class PropagationResult(BaseModel):
    """Response for keyframe/track mutations; mirrors the T02 contract sketch."""
    model_config = ConfigDict(extra="forbid")
    track_id: UUID
    frame_id: str | None = None
    track_revision: int = Field(ge=1)
    action: Literal["created", "updated", "deleted", "unchanged"]
    changed: list[PropagationChange] = Field(default_factory=list)
    retracted: list[str] = Field(default_factory=list)
    qc_obsoleted: int = Field(default=0, ge=0)


class BenchmarkEvent(BaseModel):
    run_id: UUID
    event_type: str
    frame_id: str | None = None
    track_id: UUID | None = None
    duration_ms: float | None = Field(default=None, ge=0)
