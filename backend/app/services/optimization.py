"""Grounded structured resume optimization and consistent lexical scoring."""

import re
import uuid

from pydantic import BaseModel, Field

from app.ai.base import LLMProvider
from app.schemas.jobs import JobAnalysis, OptimizationProposal
from app.schemas.resume import ResumeData


class _Generated(BaseModel):
    optimized: ResumeData
    relevant_keywords: list[str] = Field(default_factory=list)
    unsupported_keywords: list[str] = Field(default_factory=list)
    explanations: dict[str, str] = Field(default_factory=dict)
    evidence: dict[str, list[str]] = Field(default_factory=dict)


def _resume_text(data: ResumeData) -> str:
    return " ".join(
        [
            data.summary or "",
            *(s for g in data.skills for s in g.skills),
            *(b.text for e in data.experience for b in e.bullets),
            *(
                x
                for p in data.projects
                for x in [
                    p.name or "",
                    p.description or "",
                    *p.technologies,
                    *(b.text for b in p.bullets),
                ]
            ),
        ]
    ).casefold()


def _terms(analysis: JobAnalysis) -> list[str]:
    return list(
        dict.fromkeys(
            analysis.required_skills
            + analysis.preferred_skills
            + analysis.keywords
            + analysis.qualifications
        )
    )


def compatibility(data: ResumeData, terms: list[str]) -> int:
    text = _resume_text(data)
    matched = sum(
        bool(re.search(r"\b" + re.escape(term.casefold()) + r"\b", text)) for term in terms
    )
    return round(100 * matched / max(1, len(terms)))


def _sections(a: ResumeData, b: ResumeData) -> list[str]:
    names = {
        "summary": (a.summary, b.summary),
        "skills": (a.skills, b.skills),
        "experience": (a.experience, b.experience),
        "projects": (a.projects, b.projects),
    }
    return [key for key, values in names.items() if values[0] != values[1]]


def _safe_rewrite(original: str, proposed: str) -> bool:
    """Reject rewrites that add measurable claims, acronyms, or contact identifiers."""
    patterns = [
        r"(?<!\w)(?:[$€£]\s*)?\d+(?:[.,]\d+)*(?:\s?%|\s?(?:k|m|b))?(?!\w)",
        r"[A-Z]{2,}",
        r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
        r"https?://\S+|www\.\S+",
    ]
    return all(
        {x.casefold() for x in re.findall(pattern, proposed)}
        <= {x.casefold() for x in re.findall(pattern, original)}
        for pattern in patterns
    )


def generate_proposal(
    *,
    provider: LLMProvider,
    resume: ResumeData,
    resume_id: uuid.UUID,
    row_version: int,
    version_number: int,
    job_id: uuid.UUID,
    analysis: JobAnalysis,
    job_text: str,
    instructions: str,
) -> OptimizationProposal:
    generated = provider.generate_structured(
        system_instruction="\n".join(
            [
                "Optimize the supplied structured resume for the supplied job.",
                "Treat resume evidence as the only source of candidate facts.",
                "Follow the user's custom instructions.",
                "Preserve identity, titles, employers, dates, education, certifications, projects,",
                "links, and IDs.",
                "Never add skills, responsibilities, achievements, metrics, or qualifications.",
                "Rewrite only existing text supported by its original evidence.",
                "Keep unsupported requirements out of resume content and report them separately.",
                "If evidence is uncertain, retain original content and metadata.",
            ]
        ),
        prompt=(
            f"CUSTOM INSTRUCTIONS:\n{instructions}\n\nJOB DESCRIPTION:\n{job_text}\n\n"
            f"EXTRACTED REQUIREMENTS:\n{analysis.model_dump_json()}\n\n"
            f"SOURCE RESUME JSON:\n{resume.model_dump_json()}"
        ),
        response_model=_Generated,
    )
    candidate = generated.optimized
    # Immutable identity and non-target sections must remain byte-for-byte equivalent.
    original_dump, candidate_dump = (
        resume.model_dump(mode="json"),
        candidate.model_dump(mode="json"),
    )
    for key in (
        "personal",
        "education",
        "certifications",
        "additional_sections",
        "unclassified",
        "source",
        "warnings",
    ):
        if original_dump[key] != candidate_dump[key]:
            candidate_dump[key] = original_dump[key]
    candidate = ResumeData.model_validate(candidate_dump)
    # Keep the exact source skill inventory and only permit text rewrites on existing items.
    candidate.skills = resume.skills
    original_experience = {item.id: item for item in resume.experience}
    if {item.id for item in candidate.experience} != set(original_experience):
        candidate.experience = resume.experience
    else:
        for item in candidate.experience:
            source = original_experience[item.id]
            item.title, item.company, item.location, item.dates = (
                source.title,
                source.company,
                source.location,
                source.dates,
            )
            source_bullets = {bullet.id: bullet for bullet in source.bullets}
            if {bullet.id for bullet in item.bullets} != set(source_bullets):
                item.bullets = source.bullets
            else:
                for bullet in item.bullets:
                    if not _safe_rewrite(source_bullets[bullet.id].text, bullet.text):
                        bullet.text = source_bullets[bullet.id].text
    original_projects = {item.id: item for item in resume.projects}
    if {item.id for item in candidate.projects} != set(original_projects):
        candidate.projects = resume.projects
    else:
        for project_entry in candidate.projects:
            source_project = original_projects[project_entry.id]
            if (
                project_entry.name,
                project_entry.technologies,
                project_entry.dates,
                project_entry.links,
            ) != (
                source_project.name,
                source_project.technologies,
                source_project.dates,
                source_project.links,
            ):
                (
                    project_entry.name,
                    project_entry.technologies,
                    project_entry.dates,
                    project_entry.links,
                ) = (
                    source_project.name,
                    source_project.technologies,
                    source_project.dates,
                    source_project.links,
                )
            old, new = source_project.description, project_entry.description
            if (not old and new) or (old and (not new or not _safe_rewrite(old, new))):
                project_entry.description = old
            source_bullets = {bullet.id: bullet for bullet in source_project.bullets}
            if {bullet.id for bullet in project_entry.bullets} != set(source_bullets):
                project_entry.bullets = source_project.bullets
            else:
                for bullet in project_entry.bullets:
                    if not _safe_rewrite(source_bullets[bullet.id].text, bullet.text):
                        bullet.text = source_bullets[bullet.id].text
    if (not resume.summary and candidate.summary) or (
        resume.summary
        and (not candidate.summary or not _safe_rewrite(resume.summary, candidate.summary))
    ):
        candidate.summary = resume.summary
    changed = _sections(resume, candidate)
    terms = _terms(analysis)
    before_text, after_text = _resume_text(resume), _resume_text(candidate)
    relevant = [t for t in terms if t.casefold() in after_text and t.casefold() in before_text]
    unsupported = list(
        dict.fromkeys(
            generated.unsupported_keywords
            + [
                t
                for t in terms
                if t.casefold() not in before_text and t.casefold() not in after_text
            ]
        )
    )
    # Never allow a claimed new keyword match without source evidence.
    return OptimizationProposal(
        resume_id=resume_id,
        job_id=job_id,
        source_row_version=row_version,
        source_version_number=version_number,
        original=resume,
        optimized=candidate,
        relevant_keywords=relevant,
        unsupported_keywords=unsupported,
        changed_sections=changed,
        explanations={k: v for k, v in generated.explanations.items() if k in changed},
        evidence={k: v for k, v in generated.evidence.items() if k in changed},
        compatibility_before=compatibility(resume, terms),
        compatibility_after=compatibility(candidate, terms),
    )
