"""API response models."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.resume import ResumeData


class ResumeSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    source_filename: str | None
    source_file_type: str | None
    current_version_number: int
    created_at: datetime
    updated_at: datetime
    # Lightweight preview fields for the dashboard.
    full_name: str | None = None
    warning_count: int = 0


class ResumeDetail(BaseModel):
    id: uuid.UUID
    title: str
    source_filename: str | None
    source_file_type: str | None
    current_version_number: int
    row_version: int
    created_at: datetime
    updated_at: datetime
    data: ResumeData


class ErrorResponse(BaseModel):
    code: str
    message: str


class ResumeUpdate(BaseModel):
    data: ResumeData
    row_version: int = Field(ge=1)


class SuggestionRequest(BaseModel):
    original: str = Field(min_length=1, max_length=10000)
    instruction: str = Field(
        default="Improve clarity and professional tone without adding facts.", max_length=500
    )


class SuggestionResponse(BaseModel):
    original: str
    suggestion: str


class VersionSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    version_number: int
    kind: str
    created_at: datetime


class VersionDetail(VersionSummary):
    data: ResumeData
