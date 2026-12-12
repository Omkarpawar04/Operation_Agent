"""Upload validation: size, extension, MIME type, and file signature."""

import io
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Literal

from app.core.errors import FileTooLarge, UnsupportedFile

FileType = Literal["pdf", "docx"]

_ALLOWED_MIME: dict[FileType, set[str]] = {
    "pdf": {"application/pdf", "application/x-pdf"},
    "docx": {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        # Some clients send a generic type for DOCX; the signature check still applies.
        "application/octet-stream",
        "application/zip",
    },
}
_MAX_DOCX_UNCOMPRESSED = 50 * 1024 * 1024  # zip-bomb guard


@dataclass(frozen=True)
class ValidatedUpload:
    file_type: FileType
    safe_display_name: str


def _display_name(filename: str | None) -> str:
    # Only used for display; never used to build a storage path.
    name = PurePosixPath((filename or "resume").replace("\\", "/")).name
    return name[:200] or "resume"


def validate_upload(
    *, filename: str | None, content_type: str | None, data: bytes, max_bytes: int
) -> ValidatedUpload:
    if len(data) > max_bytes:
        raise FileTooLarge(f"File exceeds the {max_bytes // (1024 * 1024)} MB limit.")
    if not data:
        raise UnsupportedFile("The uploaded file is empty.")

    name = _display_name(filename)
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ("pdf", "docx"):
        raise UnsupportedFile("Only PDF and DOCX files are supported.")
    file_type: FileType = "pdf" if ext == "pdf" else "docx"

    mime = (content_type or "").split(";")[0].strip().lower()
    if mime not in _ALLOWED_MIME[file_type]:
        raise UnsupportedFile(f"Content type {mime or 'unknown'!r} does not match a .{ext} file.")

    if file_type == "pdf":
        if not data.lstrip(b"\x00\t\r\n ")[:5] == b"%PDF-":
            raise UnsupportedFile("File content is not a valid PDF.")
    else:
        _check_docx_signature(data)

    return ValidatedUpload(file_type=file_type, safe_display_name=name)


def _check_docx_signature(data: bytes) -> None:
    if data[:4] != b"PK\x03\x04":
        raise UnsupportedFile("File content is not a valid DOCX.")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = set(zf.namelist())
            if "[Content_Types].xml" not in names or "word/document.xml" not in names:
                raise UnsupportedFile("File content is not a valid DOCX.")
            if sum(i.file_size for i in zf.infolist()) > _MAX_DOCX_UNCOMPRESSED:
                raise UnsupportedFile("DOCX contents are too large to process safely.")
    except zipfile.BadZipFile as exc:
        raise UnsupportedFile("File content is not a valid DOCX.") from exc
