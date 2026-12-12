"""Schema the LLM fills in during parsing.

Deliberately flat and free of defaults/IDs so it is easy for any provider to satisfy
(Gemini's structured-output schema support is limited). The structuring service converts
it into the richer, ID-bearing :class:`app.schemas.resume.ResumeData`.
"""

from pydantic import BaseModel, ConfigDict


class _X(BaseModel):
    model_config = ConfigDict(extra="ignore")


class XLink(_X):
    label: str | None
    url: str


class XPersonal(_X):
    full_name: str | None
    headline: str | None
    email: str | None
    phone: str | None
    location: str | None
    links: list[XLink]


class XExperience(_X):
    company: str | None
    title: str | None
    location: str | None
    start: str | None
    end: str | None
    is_current: bool
    bullets: list[str]


class XProject(_X):
    name: str | None
    description: str | None
    technologies: list[str]
    links: list[XLink]
    start: str | None
    end: str | None
    bullets: list[str]


class XEducation(_X):
    institution: str | None
    degree: str | None
    field_of_study: str | None
    location: str | None
    start: str | None
    end: str | None
    grade: str | None
    details: list[str]


class XSkillGroup(_X):
    category: str | None
    skills: list[str]


class XCertification(_X):
    name: str | None
    issuer: str | None
    date: str | None
    credential_url: str | None


class XAdditionalSection(_X):
    heading: str
    items: list[str]


class XWarning(_X):
    section: str | None
    message: str


class ExtractedResume(_X):
    personal: XPersonal
    summary: str | None
    experience: list[XExperience]
    projects: list[XProject]
    education: list[XEducation]
    skills: list[XSkillGroup]
    certifications: list[XCertification]
    additional_sections: list[XAdditionalSection]
    unclassified: list[str]
    warnings: list[XWarning]
