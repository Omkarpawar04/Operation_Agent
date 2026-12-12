"""Local filesystem storage with generated names and path-traversal protection.

Retention: uploaded originals are kept for as long as the resume exists and are deleted
when the resume is deleted. Nothing here is served publicly.
"""

import re
import uuid
from pathlib import Path

from app.core.errors import NotFound

_KEY_RE = re.compile(r"^[0-9a-f]{32}\.(pdf|docx)$")


class LocalFileStorage:
    def __init__(self, base_dir: Path) -> None:
        self._base = base_dir.resolve()
        self._base.mkdir(parents=True, exist_ok=True)

    def save(self, data: bytes, extension: str) -> str:
        """Store bytes under a generated name; returns the storage key."""
        ext = extension.lower().lstrip(".")
        if ext not in ("pdf", "docx"):
            raise ValueError("unsupported extension")
        key = f"{uuid.uuid4().hex}.{ext}"
        self._path(key).write_bytes(data)
        return key

    def read(self, key: str) -> bytes:
        path = self._path(key)
        if not path.is_file():
            raise NotFound("Stored file not found.")
        return path.read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def _path(self, key: str) -> Path:
        if not _KEY_RE.fullmatch(key):
            raise ValueError("invalid storage key")
        path = (self._base / key).resolve()
        if not path.is_relative_to(self._base):
            raise ValueError("invalid storage key")
        return path
