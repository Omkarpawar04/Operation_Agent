import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class JobAnalysis(BaseModel):
    job_title: str | None = None
    company_name: str | None = None
    required_skills: list[str] = Field(default_factory=list)
    preferred_skills: list[str] = Field(default_factory=list)
    responsibilities: list[str] = Field(default_factory=list)
    qualifications: list[str] = Field(default_factory=list)
    experience_expectations: list[str] = Field(default_factory=list)
    keywords: list[str] = Field(default_factory=list)


class JobCreate(BaseModel):
    title: str = Field(default="Job description", max_length=200)
    raw_text: str = Field(min_length=50, max_length=30000)
    resume_id: uuid.UUID | None = None


class JobUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    raw_text: str = Field(min_length=50, max_length=30000)
    resume_id: uuid.UUID | None = None


class JobDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    title: str
    raw_text: str
    resume_id: uuid.UUID | None
    analysis: JobAnalysis
    created_at: datetime
    updated_at: datetime


class Optimization(BaseModel):
    row_version: int
    matching_skills: list[str]
    missing_skills: list[str]
    relevant_experience: list[str]
    relevant_projects: list[str]
    keyword_coverage: list[str]
    recommendations: list["OptimizationRecommendation"]
    score: int


class OptimizationRecommendation(BaseModel):
    id: str
    requirement: str
    section: Literal["summary", "experience", "projects"]
    field: Literal["summary", "bullet", "description"]
    entry_id: str | None = None
    item_id: str | None = None
    evidence: str


class RecommendationApply(BaseModel):
    row_version: int = Field(ge=1)
    section: Literal["summary", "experience", "projects"]
    field: Literal["summary", "bullet", "description"]
    entry_id: str | None = None
    item_id: str | None = None
    expected_evidence: str = Field(min_length=1, max_length=10000)
    proposed_text: str = Field(min_length=1, max_length=10000)
