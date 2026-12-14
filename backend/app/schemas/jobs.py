import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.resume import ResumeData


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


class OptimizationRequest(BaseModel):
    instructions: str = Field(min_length=10, max_length=5000)


class OptimizationProposal(BaseModel):
    resume_id: uuid.UUID
    job_id: uuid.UUID
    source_row_version: int
    source_version_number: int
    original: ResumeData
    optimized: ResumeData
    relevant_keywords: list[str]
    unsupported_keywords: list[str]
    changed_sections: list[str]
    explanations: dict[str, str]
    evidence: dict[str, list[str]]
    compatibility_before: int
    compatibility_after: int


class OptimizationAccept(BaseModel):
    row_version: int = Field(ge=1)
    accepted_sections: list[str] = Field(min_length=1)
    optimized: ResumeData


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
