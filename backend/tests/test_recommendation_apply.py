import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest

from app.core.errors import Conflict, ValidationFailed
from app.models import Resume, ResumeVersion
from app.schemas.resume import Bullet, ExperienceItem, PersonalInfo, ResumeData, SourceMetadata
from app.services.resume_manager import ResumeManager


class MemoryResumeRepository:
    def __init__(self, resume: Resume, data: ResumeData) -> None:
        self.resume = resume
        self.rows: dict[int, dict[str, Any]] = {1: data.model_dump(mode="json")}

    def get_for_update(self, resume_id: uuid.UUID) -> Resume | None:
        return self.resume if resume_id == self.resume.id else None

    def get(self, resume_id: uuid.UUID) -> Resume | None:
        return self.get_for_update(resume_id)

    def version_data(self, resume_id: uuid.UUID, version_number: int) -> dict[str, Any] | None:
        return self.rows.get(version_number)

    def save_version(self, resume: Resume, version: ResumeVersion) -> None:
        resume.current_version_number = version.version_number
        resume.row_version += 1
        resume.versions.append(version)
        self.rows[version.version_number] = version.data

    def commit(self) -> None:
        pass


def setup_manager() -> tuple[ResumeManager, MemoryResumeRepository, ResumeData, str, str]:
    resume_id = uuid.uuid4()
    bullet_id = str(uuid.uuid4())
    entry_id = str(uuid.uuid4())
    original = "Built Python data pipelines for production services."
    data = ResumeData(
        personal=PersonalInfo(full_name="Ada Lovelace"),
        summary="Experienced engineer.",
        experience=[
            ExperienceItem(
                id=entry_id, title="Engineer", bullets=[Bullet(id=bullet_id, text=original)]
            )
        ],
        source=SourceMetadata(original_filename="ada.docx", file_type="docx", parser="python-docx"),
    )
    now = datetime.now(UTC)
    resume = Resume(
        id=resume_id,
        title="Ada",
        row_version=1,
        current_version_number=1,
        created_at=now,
        updated_at=now,
        source_filename="ada.docx",
        source_file_type="docx",
    )
    repo = MemoryResumeRepository(resume, data)
    manager = ResumeManager(repo=repo, storage=None, structurer=None, settings=None)  # type: ignore[arg-type]
    return manager, repo, data, entry_id, bullet_id


def accept(manager: ResumeManager, entry_id: str, bullet_id: str, proposed: str):
    repo = cast(MemoryResumeRepository, manager._repo)
    return manager.apply_recommendation(
        repo.resume.id,
        row_version=1,
        section="experience",
        field="bullet",
        entry_id=entry_id,
        item_id=bullet_id,
        expected_evidence="Built Python data pipelines for production services.",
        proposed_text=proposed,
    )


def test_accept_edited_recommendation_versions_only_the_target_and_preserves_provenance() -> None:
    manager, repo, original, entry_id, bullet_id = setup_manager()
    result = accept(
        manager,
        entry_id,
        bullet_id,
        "Built Python data pipelines for production services at scale.",
    )
    saved = ResumeData.model_validate(repo.rows[2])

    assert result.current_version_number == 2
    assert result.row_version == 2
    assert saved.experience[0].bullets[0].text.endswith("at scale.")
    assert saved.summary == original.summary
    assert saved.personal.full_name == original.personal.full_name
    assert saved.source == original.source
    assert repo.resume.versions[0].kind == "optimization"


def test_accepting_edited_text_uses_the_edited_value_and_preserves_other_sections() -> None:
    manager, repo, _, entry_id, bullet_id = setup_manager()
    accept(
        manager,
        entry_id,
        bullet_id,
        "Delivered Python pipelines with reliable production operations.",
    )
    saved = ResumeData.model_validate(repo.rows[2])
    assert (
        saved.experience[0].bullets[0].text
        == "Delivered Python pipelines with reliable production operations."
    )
    assert saved.personal.full_name == "Ada Lovelace"
    assert saved.summary == "Experienced engineer."


def test_stale_recommendation_is_rejected_without_creating_a_version() -> None:
    manager, repo, _, entry_id, bullet_id = setup_manager()
    repo.resume.row_version = 2
    with pytest.raises(Conflict, match="stale"):
        accept(manager, entry_id, bullet_id, "Changed text")
    assert repo.resume.current_version_number == 1
    assert set(repo.rows) == {1}


def test_recommendation_rejects_changed_source_evidence() -> None:
    manager, repo, data, entry_id, bullet_id = setup_manager()
    changed = ResumeData.model_validate(data.model_dump(mode="json"))
    changed.experience[0].bullets[0].text = "A different saved sentence."
    repo.rows[1] = changed.model_dump(mode="json")
    with pytest.raises(Conflict, match="evidence changed"):
        accept(manager, entry_id, bullet_id, "Changed text")
    assert repo.resume.current_version_number == 1


def test_recommendation_cannot_add_new_numeric_claims_or_named_entities() -> None:
    manager, repo, _, entry_id, bullet_id = setup_manager()
    with pytest.raises(ValidationFailed, match="adds a number"):
        accept(
            manager, entry_id, bullet_id, "Improved 95% of Python pipelines for Acme Corporation."
        )
    assert repo.resume.current_version_number == 1


def test_unchanged_proposal_does_not_create_a_snapshot() -> None:
    manager, repo, _, entry_id, bullet_id = setup_manager()
    with pytest.raises(ValidationFailed, match="does not change"):
        accept(manager, entry_id, bullet_id, "Built Python data pipelines for production services.")
    assert repo.resume.current_version_number == 1
