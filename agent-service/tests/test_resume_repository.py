
from uuid import uuid4
from unittest.mock import MagicMock

import pytest

from services.resume_repository import get_original_resume

from services.resume_repository import (
    get_original_resume,
    OriginalResumeNotFoundError,
)


def test_get_original_resume_returns_latest_available_file():
    student_id = uuid4()
    resume_id = uuid4()

    db = MagicMock()

    db.execute.return_value.mappings.return_value.first.return_value = {
        "id": resume_id,
        "student_id": student_id,
        "version": 2,
        "file_url": "https://example.com/resume.pdf",
        "created_at": None,
    }

    result = get_original_resume(db, student_id)

    assert result["resume_id"] == str(resume_id)
    assert result["student_id"] == str(student_id)
    assert result["version"] == 2
    assert result["file_url"] == "https://example.com/resume.pdf"


def test_get_original_resume_raises_when_resume_is_missing():
    student_id = uuid4()

    db = MagicMock()

    db.execute.return_value.mappings.return_value.first.return_value = None

    with pytest.raises(
        OriginalResumeNotFoundError,
        match="No original resume file found",
    ):
        get_original_resume(
            db=db,
            student_id=student_id,
        )
