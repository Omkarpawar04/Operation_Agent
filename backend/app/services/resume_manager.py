"""Resume manager: import orchestration and read/delete operations."""

import logging
import re
import uuid

from app.core.config import Settings
from app.core.errors import Conflict, NoExtractableText, NotFound
from app.models import Resume, ResumeVersion
from app.parsing.extractors import extract_text
from app.parsing.validation import validate_upload
from app.repositories.resumes import ResumeRepository
from app.schemas.api import (
    ResumeDetail,
    ResumeSummary,
    SuggestionResponse,
    VersionDetail,
    VersionSummary,
)
from app.schemas.resume import RESUME_SCHEMA_VERSION, ResumeData, SourceMetadata
from app.services.structuring import ResumeStructurer
from app.storage.local import LocalFileStorage

logger = logging.getLogger(__name__)


class ResumeManager:
    def __init__(
        self,
        *,
        repo: ResumeRepository,
        storage: LocalFileStorage,
        structurer: ResumeStructurer | None,
        settings: Settings,
    ) -> None:
        self._repo = repo
        self._storage = storage
        self._structurer = structurer
        self._settings = settings

    def import_resume(
        self,
        *,
        filename: str | None,
        content_type: str | None,
        data: bytes,
        title: str | None = None,
    ) -> ResumeDetail:
        upload = validate_upload(
            filename=filename,
            content_type=content_type,
            data=data,
            max_bytes=self._settings.max_upload_bytes,
        )
        if self._structurer is None:  # read-only manager (no AI provider wired)
            raise RuntimeError("ResumeManager was built without a structurer")
        document = extract_text(data, upload.file_type)
        if len(document.text) < self._settings.min_extracted_chars:
            raise NoExtractableText(
                "No readable text was found. Scanned or image-only documents are not "
                "supported yet — please upload a text-based PDF or a DOCX."
            )
        if len(document.text) > self._settings.max_extracted_chars:
            raise NoExtractableText("The document contains too much text to be a resume.")

        # AI parse happens BEFORE anything is stored: a failure leaves no partial state.
        resume_data = self._structurer.structure(
            document, original_filename=upload.safe_display_name
        )

        key = self._storage.save(data, upload.file_type)
        try:
            resume = Resume(
                title=(title or "").strip()[:200]
                or resume_data.personal.full_name
                or upload.safe_display_name,
                source_filename=upload.safe_display_name,
                source_file_type=upload.file_type,
                source_storage_key=key,
                source_size_bytes=len(data),
                current_version_number=1,
            )
            version = ResumeVersion(
                version_number=1,
                kind="initial_import",
                schema_version=RESUME_SCHEMA_VERSION,
                data=resume_data.model_dump(mode="json"),
            )
            self._repo.add(resume, version)
            self._repo.commit()
        except Exception:
            self._repo.rollback()
            self._storage.delete(key)
            raise
        logger.info("Imported resume id=%s type=%s", resume.id, upload.file_type)
        return self._detail(resume, resume_data)

    def list_resumes(self) -> list[ResumeSummary]:
        out: list[ResumeSummary] = []
        for r in self._repo.list_all():
            raw = self._repo.version_data(r.id, r.current_version_number) or {}
            summary = ResumeSummary.model_validate(r)
            summary.full_name = (raw.get("personal") or {}).get("full_name")
            summary.warning_count = len(raw.get("warnings") or [])
            out.append(summary)
        return out

    def get_resume(self, resume_id: uuid.UUID) -> ResumeDetail:
        resume = self._require(resume_id)
        raw = self._repo.version_data(resume.id, resume.current_version_number)
        if raw is None:
            raise NotFound("Resume data not found.")
        return self._detail(resume, ResumeData.model_validate(raw))

    def delete_resume(self, resume_id: uuid.UUID) -> None:
        resume = self._require(resume_id)
        key = resume.source_storage_key
        self._repo.delete(resume)
        self._repo.commit()
        if key:
            self._storage.delete(key)
        logger.info("Deleted resume id=%s", resume_id)

    def update_resume(
        self,
        resume_id: uuid.UUID,
        data: ResumeData,
        row_version: int,
        *,
        version_kind: str = "edit",
    ) -> ResumeDetail:
        resume = self._require(resume_id)
        if resume.row_version != row_version:
            raise Conflict("This resume changed elsewhere. Reload before saving.")
        validated = ResumeData.model_validate(data.model_dump(mode="json"))
        if not (
            validated.personal.full_name
            or validated.summary
            or validated.experience
            or validated.projects
            or validated.education
            or validated.skills
            or validated.certifications
            or validated.additional_sections
            or validated.unclassified
        ):
            from app.core.errors import ValidationFailed

            raise ValidationFailed("Add at least one resume detail before saving.")
        current = self._repo.version_data(resume.id, resume.current_version_number)
        if current is None:
            raise NotFound("Resume data not found.")
        # Source provenance belongs to the imported document and is never user-editable.
        validated.source = SourceMetadata.model_validate(current.get("source") or {})
        validated.warnings = ResumeData.model_validate(current).warnings
        if current == validated.model_dump(mode="json"):
            return self._detail(resume, validated)
        version = ResumeVersion(
            version_number=resume.current_version_number + 1,
            kind=version_kind,
            schema_version=RESUME_SCHEMA_VERSION,
            data=validated.model_dump(mode="json"),
        )
        self._repo.save_version(resume, version)
        self._repo.commit()
        return self._detail(resume, validated)

    def apply_recommendation(
        self,
        resume_id: uuid.UUID,
        *,
        row_version: int,
        section: str,
        field: str,
        entry_id: str | None,
        item_id: str | None,
        expected_evidence: str,
        proposed_text: str,
    ) -> ResumeDetail:
        """Apply one reviewed text replacement against the exact version/evidence it used."""
        from app.core.errors import ValidationFailed

        resume = self._repo.get_for_update(resume_id)
        if resume is None:
            raise NotFound("Resume not found.")
        if resume.row_version != row_version:
            raise Conflict(
                "This recommendation is stale. Re-run the comparison before applying it."
            )
        raw = self._repo.version_data(resume.id, resume.current_version_number)
        if raw is None:
            raise NotFound("Resume data not found.")
        data = ResumeData.model_validate(raw)
        replacement = proposed_text.strip()
        if not replacement:
            raise ValidationFailed("The proposed text cannot be empty.")
        if replacement == expected_evidence:
            raise ValidationFailed("The proposal does not change the original evidence.")
        if not _preserves_verifiable_facts(expected_evidence, replacement):
            raise ValidationFailed(
                "The proposal adds a number, contact detail, acronym, or named entity "
                "that is absent from the original evidence."
            )

        if section == "summary" and field == "summary":
            if data.summary != expected_evidence:
                raise Conflict("The original evidence changed. Re-run the comparison.")
            data.summary = replacement
        elif section == "experience" and field == "bullet" and entry_id and item_id:
            experience_entry = next((x for x in data.experience if x.id == entry_id), None)
            bullet = (
                next((x for x in experience_entry.bullets if x.id == item_id), None)
                if experience_entry
                else None
            )
            if not bullet:
                raise Conflict("The original evidence no longer exists. Re-run the comparison.")
            if bullet.text != expected_evidence:
                raise Conflict("The original evidence changed. Re-run the comparison.")
            bullet.text = replacement
        elif section == "projects" and field == "description" and entry_id:
            project_entry = next((x for x in data.projects if x.id == entry_id), None)
            if not project_entry:
                raise Conflict("The original evidence no longer exists. Re-run the comparison.")
            if project_entry.description != expected_evidence:
                raise Conflict("The original evidence changed. Re-run the comparison.")
            project_entry.description = replacement
        elif section == "projects" and field == "bullet" and entry_id and item_id:
            project_entry = next((x for x in data.projects if x.id == entry_id), None)
            bullet = (
                next((x for x in project_entry.bullets if x.id == item_id), None)
                if project_entry
                else None
            )
            if not bullet:
                raise Conflict("The original evidence no longer exists. Re-run the comparison.")
            if bullet.text != expected_evidence:
                raise Conflict("The original evidence changed. Re-run the comparison.")
            bullet.text = replacement
        else:
            raise ValidationFailed("The recommendation target is invalid.")

        return self.update_resume(resume_id, data, row_version, version_kind="optimization")

    def accept_optimization(
        self,
        resume_id: uuid.UUID,
        *,
        row_version: int,
        accepted_sections: list[str],
        optimized: ResumeData,
    ) -> ResumeDetail:
        from app.core.errors import ValidationFailed

        allowed = {"summary", "skills", "experience", "projects"}
        if not accepted_sections or set(accepted_sections) - allowed:
            raise ValidationFailed("Select one or more valid sections to accept.")
        resume = self._repo.get_for_update(resume_id)
        if resume is None:
            raise NotFound("Resume not found.")
        if resume.row_version != row_version:
            raise Conflict(
                "This optimization is stale because the resume changed. Generate it again."
            )
        raw = self._repo.version_data(resume_id, resume.current_version_number)
        if raw is None:
            raise NotFound("Resume data not found.")
        current = ResumeData.model_validate(raw)
        proposed = ResumeData.model_validate(optimized.model_dump(mode="json"))
        for name in (
            "personal",
            "education",
            "certifications",
            "additional_sections",
            "unclassified",
        ):
            if getattr(current, name) != getattr(proposed, name):
                raise ValidationFailed("The proposal changed a section that cannot be optimized.")
        if sorted(s.casefold() for group in proposed.skills for s in group.skills) != sorted(
            s.casefold() for group in current.skills for s in group.skills
        ):
            raise ValidationFailed("Optimization cannot add or remove candidate skills.")
        if (proposed.summary or "") and not _preserves_verifiable_facts(
            current.summary or "", proposed.summary or ""
        ):
            raise ValidationFailed("The proposed summary adds facts not present in the source.")
        source_experience = {item.id: item for item in current.experience}
        if {item.id for item in proposed.experience} != set(source_experience):
            raise ValidationFailed("Optimization cannot add or remove experience entries.")
        for item in proposed.experience:
            source = source_experience[item.id]
            if (item.title, item.company, item.location, item.dates) != (
                source.title,
                source.company,
                source.location,
                source.dates,
            ):
                raise ValidationFailed("Optimization cannot change experience facts.")
            old_bullets = {bullet.id: bullet for bullet in source.bullets}
            if {bullet.id for bullet in item.bullets} != set(old_bullets):
                raise ValidationFailed("Optimization cannot add or remove experience bullets.")
            if any(
                not _preserves_verifiable_facts(old_bullets[bullet.id].text, bullet.text)
                for bullet in item.bullets
            ):
                raise ValidationFailed("An experience rewrite adds unsupported facts.")
        source_projects = {item.id: item for item in current.projects}
        if {item.id for item in proposed.projects} != set(source_projects):
            raise ValidationFailed("Optimization cannot add or remove projects.")
        for project_entry in proposed.projects:
            source_project = source_projects[project_entry.id]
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
                raise ValidationFailed("Optimization cannot change project facts or technologies.")
            if (project_entry.description or "") and not _preserves_verifiable_facts(
                source_project.description or "", project_entry.description or ""
            ):
                raise ValidationFailed("A project rewrite adds unsupported facts.")
            old_bullets = {bullet.id: bullet for bullet in source_project.bullets}
            if {bullet.id for bullet in project_entry.bullets} != set(old_bullets):
                raise ValidationFailed("Optimization cannot add or remove project bullets.")
            if any(
                not _preserves_verifiable_facts(old_bullets[bullet.id].text, bullet.text)
                for bullet in project_entry.bullets
            ):
                raise ValidationFailed("A project rewrite adds unsupported facts.")
        for section in allowed:
            if section not in accepted_sections:
                setattr(proposed, section, getattr(current, section))
        proposed.source, proposed.warnings = current.source, current.warnings
        if proposed.model_dump(mode="json") == current.model_dump(mode="json"):
            raise ValidationFailed("No reviewed changes were accepted.")
        return self.update_resume(resume_id, proposed, row_version, version_kind="optimization")

    def list_versions(self, resume_id: uuid.UUID) -> list[VersionSummary]:
        self._require(resume_id)
        return [VersionSummary.model_validate(v) for v in self._repo.versions(resume_id)]

    def get_version(self, resume_id: uuid.UUID, version_number: int) -> VersionDetail:
        self._require(resume_id)
        version = self._repo.get_version(resume_id, version_number)
        if version is None:
            raise NotFound("Resume version not found.")
        return VersionDetail(
            version_number=version.version_number,
            kind=version.kind,
            created_at=version.created_at,
            data=ResumeData.model_validate(version.data),
        )

    def restore_version(self, resume_id: uuid.UUID, version_number: int) -> ResumeDetail:
        resume = self._require(resume_id)
        raw = self._repo.version_data(resume_id, version_number)
        if raw is None:
            raise NotFound("Resume version not found.")
        return self.update_resume(resume_id, ResumeData.model_validate(raw), resume.row_version)

    def suggest(self, original: str, instruction: str) -> SuggestionResponse:
        if self._structurer is None:
            raise RuntimeError("AI provider is not configured")
        suggestion = self._structurer.suggest(original, instruction)
        return SuggestionResponse(original=original, suggestion=suggestion)

    def _require(self, resume_id: uuid.UUID) -> Resume:
        resume = self._repo.get(resume_id)
        if resume is None:
            raise NotFound("Resume not found.")
        return resume

    @staticmethod
    def _detail(resume: Resume, data: ResumeData) -> ResumeDetail:
        return ResumeDetail(
            id=resume.id,
            title=resume.title,
            source_filename=resume.source_filename,
            source_file_type=resume.source_file_type,
            current_version_number=resume.current_version_number,
            row_version=resume.row_version,
            created_at=resume.created_at,
            updated_at=resume.updated_at,
            data=data,
        )


def _preserves_verifiable_facts(original: str, proposed: str) -> bool:
    """Reject rewrites that introduce measurable facts or identifiable entities."""
    patterns = [
        r"(?<!\w)(?:[$€£]\s*)?\d+(?:[.,]\d+)*(?:\s?%|\s?(?:k|m|b))?(?!\w)",
        r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
        r"https?://\S+|www\.\S+",
        r"\b[A-Z]{2,}\b",
    ]
    for pattern in patterns:
        existing = {match.casefold() for match in re.findall(pattern, original)}
        introduced = {match.casefold() for match in re.findall(pattern, proposed)} - existing
        if introduced:
            return False
    action_words = {
        "built",
        "created",
        "delivered",
        "designed",
        "developed",
        "drove",
        "improved",
        "implemented",
        "increased",
        "launched",
        "led",
        "managed",
        "optimized",
        "reduced",
        "refactored",
        "shipped",
        "supported",
        "wrote",
    }
    entity_suffixes = {
        "corp",
        "corporation",
        "inc",
        "llc",
        "ltd",
        "university",
        "college",
        "institute",
        "hospital",
        "laboratory",
        "labs",
        "foundation",
        "agency",
        "department",
    }
    original_entities = _entity_phrases(original, action_words, entity_suffixes)
    proposed_entities = _entity_phrases(proposed, action_words, entity_suffixes)
    return not proposed_entities - original_entities


def _entity_phrases(text: str, action_words: set[str], suffixes: set[str]) -> set[str]:
    matches = re.finditer(r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b", text)
    return {
        match.group(1).casefold()
        for match in matches
        if match.group(1).split()[0].casefold() not in action_words
        and match.group(1).split()[-1].casefold().rstrip(".,") in suffixes
    }
