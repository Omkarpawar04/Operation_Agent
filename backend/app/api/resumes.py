"""Resume routes. Handlers stay thin; logic lives in ResumeManager."""

import uuid
from typing import Annotated, cast

from fastapi import APIRouter, File, Form, Response, UploadFile, status
from fastapi.responses import Response as BinaryResponse

from app.api.deps import ManagerDep, ReadManagerDep, SettingsDep
from app.core.errors import FileTooLarge
from app.schemas.api import (
    ErrorResponse,
    ResumeDetail,
    ResumeSummary,
    ResumeUpdate,
    SuggestionRequest,
    SuggestionResponse,
    VersionDetail,
    VersionSummary,
)
from app.services.exporting import Template, make_docx, make_pdf

router = APIRouter(prefix="/resumes", tags=["resumes"])

_ERRORS: dict[int | str, dict[str, object]] = {
    413: {"model": ErrorResponse, "description": "File too large"},
    415: {"model": ErrorResponse, "description": "Unsupported file"},
    422: {"model": ErrorResponse, "description": "Unreadable or invalid resume"},
    502: {"model": ErrorResponse, "description": "AI provider failure"},
    503: {"model": ErrorResponse, "description": "AI provider not configured"},
}


@router.post(
    "/import",
    response_model=ResumeDetail,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Upload a PDF/DOCX resume, parse it, and persist version 1",
)
def import_resume(
    manager: ManagerDep,
    settings: SettingsDep,
    file: Annotated[UploadFile, File(description="PDF or DOCX resume")],
    title: Annotated[str | None, Form(max_length=200)] = None,
) -> ResumeDetail:
    # Read at most limit+1 bytes so oversized uploads are rejected without buffering them all.
    data = file.file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise FileTooLarge(
            f"File exceeds the {settings.max_upload_bytes // (1024 * 1024)} MB limit."
        )
    return manager.import_resume(
        filename=file.filename, content_type=file.content_type, data=data, title=title
    )


@router.get("", response_model=list[ResumeSummary], summary="List resumes")
def list_resumes(manager: ReadManagerDep) -> list[ResumeSummary]:
    return manager.list_resumes()


@router.get(
    "/{resume_id}",
    response_model=ResumeDetail,
    responses={404: {"model": ErrorResponse}},
    summary="Get a resume with its current structured data",
)
def get_resume(resume_id: uuid.UUID, manager: ReadManagerDep) -> ResumeDetail:
    return manager.get_resume(resume_id)


@router.get("/{resume_id}/export")
def export_resume(
    resume_id: uuid.UUID,
    manager: ReadManagerDep,
    format: str = "pdf",
    template: str = "classic",
    version: int | None = None,
) -> BinaryResponse:
    if template not in {"classic", "modern", "minimal", "technical"}:
        from app.core.errors import ValidationFailed

        raise ValidationFailed("Unknown template.")
    selected_template = cast(Template, template)
    detail = manager.get_resume(resume_id)
    if version is not None:
        detail.data = manager.get_version(resume_id, version).data
    if format == "pdf":
        content, media, ext = make_pdf(detail.data, selected_template), "application/pdf", "pdf"
    elif format == "docx":
        content, media, ext = (
            make_docx(detail.data, selected_template),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "docx",
        )
    else:
        from app.core.errors import ValidationFailed

        raise ValidationFailed("Export format must be pdf or docx.")
    return BinaryResponse(
        content=content,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="resume-{resume_id}.{ext}"'},
    )


@router.put("/{resume_id}", response_model=ResumeDetail)
def update_resume(
    resume_id: uuid.UUID, payload: ResumeUpdate, manager: ReadManagerDep
) -> ResumeDetail:
    return manager.update_resume(resume_id, payload.data, payload.row_version)


@router.get("/{resume_id}/versions", response_model=list[VersionSummary])
def list_versions(resume_id: uuid.UUID, manager: ReadManagerDep) -> list[VersionSummary]:
    return manager.list_versions(resume_id)


@router.get("/{resume_id}/versions/{version_number}", response_model=VersionDetail)
def get_version(
    resume_id: uuid.UUID, version_number: int, manager: ReadManagerDep
) -> VersionDetail:
    return manager.get_version(resume_id, version_number)


@router.post("/{resume_id}/versions/{version_number}/restore", response_model=ResumeDetail)
def restore_version(
    resume_id: uuid.UUID, version_number: int, manager: ReadManagerDep
) -> ResumeDetail:
    return manager.restore_version(resume_id, version_number)


@router.post(
    "/suggest",
    response_model=SuggestionResponse,
    responses={502: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
def suggest(payload: SuggestionRequest, manager: ManagerDep) -> SuggestionResponse:
    return manager.suggest(payload.original, payload.instruction)


@router.delete(
    "/{resume_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorResponse}},
    summary="Delete a resume, all its versions, and the stored original file",
)
def delete_resume(resume_id: uuid.UUID, manager: ReadManagerDep) -> Response:
    manager.delete_resume(resume_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
