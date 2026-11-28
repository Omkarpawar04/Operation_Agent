
from unittest.mock import patch

import pytest

from services.resume_optimizer_service import optimize_resume_for_job


class FakeResponse:
    def __init__(self, data=None, content=b"", headers=None):
        self._data = data or {}
        self.content = content
        self.headers = headers or {}

    def raise_for_status(self):
        return None

    def json(self):
        return self._data


class FakeClient:
    def __init__(self, *args, **kwargs):
        self.calls = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def get(self, url):
        self.calls.append(("GET", url))

        return FakeResponse(
            content=b"fake-pdf-content",
            headers={"content-type": "application/pdf"},
        )

    def post(self, url, **kwargs):
        self.calls.append(("POST", url))

        if url.endswith("/api/optimize-resume"):
            assert kwargs["data"]["jd_text"] == (
                "Develop backend applications using Python and SQL."
            )
            assert kwargs["files"]["file"][0] == "original.pdf"

            return FakeResponse({
                "id": "OPT-501",
                "resume_analysis": {"score": 75},
                "job_analysis": {"keywords": ["Python", "SQL"]},
                "match": {"score": 80},
            })

        if url.endswith("/api/resumes/OPT-501/optimize"):
            return FakeResponse({
                "method": "keyword_optimization",
                "status": "optimized",
            })

        if url.endswith("/api/resumes/OPT-501/generate"):
            assert kwargs["data"]["template_id"] == "professional"

            return FakeResponse({
                "id": "GENERATED-501",
                "pdf_url": "https://example.com/resume.pdf",
                "docx_url": "https://example.com/resume.docx",
                "job_title": "Python Developer",
            })

        raise AssertionError(f"Unexpected API endpoint: {url}")


def test_optimizer_completes_all_three_api_steps():
    fake_client = FakeClient()

    with patch(
        "services.resume_optimizer_service.httpx.Client",
        return_value=fake_client,
    ):
        result = optimize_resume_for_job(
            original_resume_url="https://example.com/original.pdf",
            job_details={
                "title": "Python Developer",
                "description": (
                    "Develop backend applications using Python and SQL."
                ),
            },
        )

    assert result["success"] is True
    assert result["optimizer_resume_id"] == "OPT-501"
    assert result["generated_resume_id"] == "GENERATED-501"
    assert result["pdf_url"] == "https://example.com/resume.pdf"
    assert result["docx_url"] == "https://example.com/resume.docx"

    assert len(fake_client.calls) == 4


def test_optimizer_rejects_missing_job_description():
    with pytest.raises(ValueError, match="Job description is missing"):
        optimize_resume_for_job(
            original_resume_url="https://example.com/original.pdf",
            job_details={"title": "Python Developer"},
        )
