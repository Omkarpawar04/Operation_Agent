import uuid
from typing import Any

from app.ai.base import T
from app.schemas.jobs import JobAnalysis
from app.schemas.resume import ExperienceItem, ResumeData, SkillGroup
from app.services.optimization import compatibility, generate_proposal


class ProposalProvider:
    model_name = "proposal-test"

    def __init__(self) -> None:
        self.prompt = ""
        self.output: dict[str, Any] = {}

    def generate_structured(
        self, *, system_instruction: str, prompt: str, response_model: type[T]
    ) -> T:
        self.prompt = prompt
        assert "Never add skills" in system_instruction
        return response_model.model_validate(self.output)


def test_proposal_passes_custom_instructions_and_filters_unsupported_skills() -> None:
    source = ResumeData(
        summary="Backend developer with Python experience.",
        skills=[SkillGroup(category="Languages", skills=["Python"])],
        experience=[ExperienceItem(title="Developer", bullets=[])],
    )
    changed = source.model_copy(deep=True)
    changed.summary = "Backend developer building Python services."
    changed.skills[0].skills.append("C++")
    provider = ProposalProvider()
    provider.output = {
        "optimized": changed.model_dump(mode="json"),
        "relevant_keywords": ["Python"],
        "unsupported_keywords": ["C++"],
        "explanations": {"summary": "Clarified existing backend focus."},
        "evidence": {"summary": [source.summary]},
    }
    job_id, resume_id = uuid.uuid4(), uuid.uuid4()
    proposal = generate_proposal(
        provider=provider,
        resume=source,
        resume_id=resume_id,
        row_version=3,
        version_number=2,
        job_id=job_id,
        analysis=JobAnalysis(required_skills=["Python", "C++"]),
        job_text="Backend position requiring Python and C++.",
        instructions="Emphasize backend development.",
    )
    assert "Emphasize backend development" in provider.prompt
    assert proposal.optimized.skills[0].skills == ["Python"]
    assert "C++" in proposal.unsupported_keywords
    assert proposal.optimized.experience[0].id == source.experience[0].id
    assert proposal.compatibility_before == compatibility(source, ["Python", "C++"])
    assert proposal.compatibility_after == compatibility(proposal.optimized, ["Python", "C++"])


def test_unsupported_metric_is_not_introduced_into_rewritten_text() -> None:
    source = ResumeData(summary="Built backend services with Python.")
    changed = source.model_copy(deep=True)
    changed.summary = "Built backend services with Python, reducing latency by 40%."
    provider = ProposalProvider()
    provider.output = {"optimized": changed.model_dump(mode="json")}
    proposal = generate_proposal(
        provider=provider,
        resume=source,
        resume_id=uuid.uuid4(),
        row_version=1,
        version_number=1,
        job_id=uuid.uuid4(),
        analysis=JobAnalysis(keywords=["Python"]),
        job_text="Backend developer using Python.",
        instructions="Improve the summary with impact.",
    )
    assert proposal.optimized.summary == source.summary
    assert proposal.changed_sections == []
