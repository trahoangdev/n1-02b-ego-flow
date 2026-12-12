"""Pydantic schemas for T06a QC Warnings API.

Kept separate from schemas/annotation.py to avoid merge conflicts with T02/T05.
"""
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.annotation import WarningUpdate

WarningStatus = Literal["unread", "acknowledged", "resolved", "obsolete"]


class QcWarningOut(BaseModel):
    id: UUID
    track_id: UUID
    frame_id: str
    annotation_id: UUID | None = None
    annotation_revision: int = Field(ge=1)
    point_count: int = Field(ge=0)
    reason: str
    status: WarningStatus


__all__ = ["QcWarningOut", "WarningStatus", "WarningUpdate"]
