"""Versioned structured resume schema — the application's source of truth.

Design notes:
- Every repeatable item has a stable ``id`` (UUID string) so later milestones can
  target edits precisely.
- Almost everything is optional: parsed resumes are frequently incomplete.
- Content that cannot be confidently classified goes to ``additional_sections`` /
  ``unclassified`` instead of being discarded.
"""

from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

RESUME_SCHEMA_VERSION = 1


def new_id() -> str:
    return str(uuid.uuid4())


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Link(_Model):
    label: str | None = None
    url: str


class PersonalInfo(_Model):
    full_name: str | None = None
    headline: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    links: list[Link] = Field(default_factory=list)


class DateRange(_Model):
    """Dates are kept as the text found in the source (e.g. "Jan 2021", "Present")."""

    start: str | None = None
    end: str | None = None
    is_current: bool = False


class ExperienceItem(_Model):
    id: str = Field(default_factory=new_id)
    company: str | None = None
    title: str | None = None
    location: str | None = None
    dates: DateRange = Field(default_factory=DateRange)
    bullets: list[Bullet] = Field(default_factory=list)


class Bullet(_Model):
    id: str = Field(default_factory=new_id)
    text: str


class ProjectItem(_Model):
    id: str = Field(default_factory=new_id)
    name: str | None = None
    description: str | None = None
    technologies: list[str] = Field(default_factory=list)
    links: list[Link] = Field(default_factory=list)
    dates: DateRange = Field(default_factory=DateRange)
    bullets: list[Bullet] = Field(default_factory=list)


class EducationItem(_Model):
    id: str = Field(default_factory=new_id)
    institution: str | None = None
    degree: str | None = None
    field_of_study: str | None = None
    location: str | None = None
    dates: DateRange = Field(default_factory=DateRange)
    grade: str | None = None
    details: list[Bullet] = Field(default_factory=list)


class SkillGroup(_Model):
    id: str = Field(default_factory=new_id)
    category: str | None = None
    skills: list[str] = Field(default_factory=list)


class CertificationItem(_Model):
    id: str = Field(default_factory=new_id)
    name: str | None = None
    issuer: str | None = None
    date: str | None = None
    credential_url: str | None = None


class AdditionalSection(_Model):
    """A section with a non-standard heading, preserved verbatim."""

    id: str = Field(default_factory=new_id)
    heading: str
    items: list[Bullet] = Field(default_factory=list)


class SourceMetadata(_Model):
    original_filename: str | None = None
    file_type: Literal["pdf", "docx"] | None = None
    page_count: int | None = None
    extracted_char_count: int | None = None
    parser: str | None = None
    model: str | None = None


class ParsingWarning(_Model):
    id: str = Field(default_factory=new_id)
    severity: Literal["info", "warning"] = "warning"
    section: str | None = None
    message: str


class ResumeData(_Model):
    schema_version: int = RESUME_SCHEMA_VERSION
    personal: PersonalInfo = Field(default_factory=PersonalInfo)
    summary: str | None = None
    experience: list[ExperienceItem] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    education: list[EducationItem] = Field(default_factory=list)
    skills: list[SkillGroup] = Field(default_factory=list)
    certifications: list[CertificationItem] = Field(default_factory=list)
    additional_sections: list[AdditionalSection] = Field(default_factory=list)
    # Text the parser could not confidently place anywhere else.
    unclassified: list[Bullet] = Field(default_factory=list)
    source: SourceMetadata = Field(default_factory=SourceMetadata)
    warnings: list[ParsingWarning] = Field(default_factory=list)


ExperienceItem.model_rebuild()
ProjectItem.model_rebuild()
EducationItem.model_rebuild()
AdditionalSection.model_rebuild()
ResumeData.model_rebuild()
