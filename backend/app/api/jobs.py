"""Job description analysis and grounded resume comparison."""

import hashlib
import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.ai.base import LLMProvider
from app.api.deps import ReadManagerDep, SessionDep, get_llm_provider
from app.core.errors import NotFound
from app.models import JobDescription, Resume, ResumeVersion
from app.schemas.api import ResumeDetail
from app.schemas.jobs import (
    JobAnalysis,
    JobCreate,
    JobDetail,
    JobUpdate,
    Optimization,
    OptimizationAccept,
    OptimizationProposal,
    OptimizationRecommendation,
    OptimizationRequest,
    RecommendationApply,
)
from app.schemas.resume import ResumeData
from app.services.optimization import generate_proposal

router = APIRouter(prefix="/jobs", tags=["jobs"])
ProviderDep = Annotated[LLMProvider, Depends(get_llm_provider)]


def _analyze(raw: str, provider: LLMProvider) -> JobAnalysis:
    return provider.generate_structured(
        system_instruction=(
            "Extract only facts stated in the supplied job description. Use empty/null fields "
            "when absent. Do not infer requirements."
        ),
        prompt=f"Analyze this job description:\n<<<\n{raw}\n>>>",
        response_model=JobAnalysis,
    )


@router.post("", response_model=JobDetail, status_code=201)
def create_job(payload: JobCreate, session: SessionDep, provider: ProviderDep) -> JobDescription:
    if payload.resume_id and not session.get(Resume, payload.resume_id):
        raise NotFound("Resume not found.")
    analysis = _analyze(payload.raw_text, provider)
    row = JobDescription(
        title=payload.title,
        raw_text=payload.raw_text,
        resume_id=payload.resume_id,
        analysis=analysis.model_dump(),
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


@router.get("", response_model=list[JobDetail])
def list_jobs(session: SessionDep) -> list[JobDescription]:
    return list(session.scalars(select(JobDescription).order_by(JobDescription.updated_at.desc())))


@router.get("/{job_id}", response_model=JobDetail)
def get_job(job_id: uuid.UUID, session: SessionDep) -> JobDescription:
    row = session.get(JobDescription, job_id)
    if not row:
        raise NotFound("Job description not found.")
    return row


@router.put("/{job_id}", response_model=JobDetail)
def update_job(
    job_id: uuid.UUID, payload: JobUpdate, session: SessionDep, provider: ProviderDep
) -> JobDescription:
    row = session.get(JobDescription, job_id)
    if not row:
        raise NotFound("Job description not found.")
    if payload.resume_id and not session.get(Resume, payload.resume_id):
        raise NotFound("Resume not found.")
    row.title, row.raw_text, row.resume_id = payload.title, payload.raw_text, payload.resume_id
    row.analysis = _analyze(payload.raw_text, provider).model_dump()
    session.commit()
    session.refresh(row)
    return row


@router.delete("/{job_id}", status_code=204)
def delete_job(job_id: uuid.UUID, session: SessionDep) -> None:
    row = session.get(JobDescription, job_id)
    if not row:
        raise NotFound("Job description not found.")
    session.delete(row)
    session.commit()


@router.post("/{job_id}/optimize/{resume_id}", response_model=Optimization)
def optimize(job_id: uuid.UUID, resume_id: uuid.UUID, session: SessionDep) -> Optimization:
    job = session.get(JobDescription, job_id)
    resume = session.get(Resume, resume_id)
    if not job or not resume:
        raise NotFound("Job description or resume not found.")
    version = session.scalar(
        select(ResumeVersion).where(
            ResumeVersion.resume_id == resume_id,
            ResumeVersion.version_number == resume.current_version_number,
        )
    )
    if not version:
        raise NotFound("Resume data not found.")
    data = ResumeData.model_validate(version.data)
    content = " ".join(
        [
            data.summary or "",
            *(
                part or ""
                for e in data.experience
                for part in [e.title, e.company, *(b.text for b in e.bullets)]
            ),
            *(
                part or ""
                for p in data.projects
                for part in [p.name, p.description, *p.technologies, *(b.text for b in p.bullets)]
            ),
            *(s for g in data.skills for s in g.skills),
            *(c.name or "" for c in data.certifications),
        ]
    ).casefold()
    terms = list(
        dict.fromkeys(
            job.analysis.get("required_skills", [])
            + job.analysis.get("preferred_skills", [])
            + job.analysis.get("keywords", [])
            + job.analysis.get("qualifications", [])
        )
    )
    matches = [x for x in terms if re.search(r"\b" + re.escape(x.casefold()) + r"\b", content)]
    missing = [x for x in terms if x not in matches]
    exp = [
        f"{e.title or 'Role'} at {e.company or 'employer'}"
        for e in data.experience
        if any(w.casefold() in (e.title or "").casefold() for w in job.analysis.get("keywords", []))
    ]
    projects = [
        p.name or "Project"
        for p in data.projects
        if any(
            w.casefold() in ((p.name or "") + " " + (p.description or "")).casefold()
            for w in job.analysis.get("keywords", [])
        )
    ]
    coverage = [
        x
        for x in job.analysis.get("keywords", [])
        if re.search(r"\b" + re.escape(x.casefold()) + r"\b", content)
    ]
    recommendations = _recommendations(
        data,
        terms,
    )
    return Optimization(
        row_version=resume.row_version,
        matching_skills=matches,
        missing_skills=missing,
        relevant_experience=exp,
        relevant_projects=projects,
        keyword_coverage=coverage,
        recommendations=recommendations,
        score=round(100 * len(matches) / max(1, len(terms))),
    )


@router.post("/{job_id}/optimize/{resume_id}/generate", response_model=OptimizationProposal)
def generate_optimization(
    job_id: uuid.UUID,
    resume_id: uuid.UUID,
    payload: OptimizationRequest,
    session: SessionDep,
    provider: ProviderDep,
) -> OptimizationProposal:
    job, resume = session.get(JobDescription, job_id), session.get(Resume, resume_id)
    if not job or not resume:
        raise NotFound("Job description or resume not found.")
    version = session.scalar(
        select(ResumeVersion).where(
            ResumeVersion.resume_id == resume_id,
            ResumeVersion.version_number == resume.current_version_number,
        )
    )
    if not version:
        raise NotFound("Resume data not found.")
    return generate_proposal(
        provider=provider,
        resume=ResumeData.model_validate(version.data),
        resume_id=resume_id,
        row_version=resume.row_version,
        version_number=version.version_number,
        job_id=job_id,
        analysis=JobAnalysis.model_validate(job.analysis),
        job_text=job.raw_text,
        instructions=payload.instructions,
    )


@router.post("/{job_id}/optimize/{resume_id}/accept", response_model=ResumeDetail)
def accept_optimization(
    job_id: uuid.UUID,
    resume_id: uuid.UUID,
    payload: OptimizationAccept,
    session: SessionDep,
    manager: ReadManagerDep,
) -> ResumeDetail:
    if not session.get(JobDescription, job_id):
        raise NotFound("Job description not found.")
    return manager.accept_optimization(
        resume_id,
        row_version=payload.row_version,
        accepted_sections=payload.accepted_sections,
        optimized=payload.optimized,
    )


def _recommendations(data: ResumeData, terms: list[str]) -> list[OptimizationRecommendation]:
    candidates: list[OptimizationRecommendation] = []

    def add(
        requirement: str,
        evidence: str,
        section: str,
        field: str,
        entry_id: str | None = None,
        item_id: str | None = None,
    ) -> None:
        seed = "|".join([requirement.casefold(), section, entry_id or "", item_id or ""])
        rec_id = hashlib.sha256(seed.encode()).hexdigest()[:24]
        candidates.append(
            OptimizationRecommendation(
                id=rec_id,
                requirement=requirement,
                evidence=evidence,
                section=section,
                field=field,
                entry_id=entry_id,
                item_id=item_id,
            )
        )

    for term in terms:
        if data.summary and _contains(term, data.summary):
            add(term, data.summary, "summary", "summary")
        for entry in data.experience:
            for bullet in entry.bullets:
                if _contains(term, bullet.text):
                    add(term, bullet.text, "experience", "bullet", entry.id, bullet.id)
        for project in data.projects:
            if project.description and _contains(term, project.description):
                add(term, project.description, "projects", "description", project.id)
            for bullet in project.bullets:
                if _contains(term, bullet.text):
                    add(term, bullet.text, "projects", "bullet", project.id, bullet.id)
    return candidates[:12]


def _contains(term: str, content: str) -> bool:
    return re.search(r"\b" + re.escape(term.casefold()) + r"\b", content.casefold()) is not None


@router.post("/{job_id}/optimize/{resume_id}/recommendations/apply", response_model=ResumeDetail)
def apply_recommendation(
    job_id: uuid.UUID,
    resume_id: uuid.UUID,
    payload: RecommendationApply,
    session: SessionDep,
    manager: ReadManagerDep,
) -> ResumeDetail:
    if not session.get(JobDescription, job_id):
        raise NotFound("Job description not found.")
    result = manager.apply_recommendation(
        resume_id,
        row_version=payload.row_version,
        section=payload.section,
        field=payload.field,
        entry_id=payload.entry_id,
        item_id=payload.item_id,
        expected_evidence=payload.expected_evidence,
        proposed_text=payload.proposed_text,
    )
    return result
