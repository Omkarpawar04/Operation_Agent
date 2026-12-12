import pytest
from fastapi.testclient import TestClient

from app.ai.base import T
from app.api.deps import get_llm_provider
from app.main import app
from app.schemas.extraction import ExtractedResume
from app.schemas.jobs import JobAnalysis
from tests.fakes import make_pdf, sample_extracted

pytestmark = pytest.mark.usefixtures("_migrated_db", "_clean")


class JobWorkflowProvider:
    model_name = "workflow-test-provider"

    def __init__(self) -> None:
        self.job_analysis_calls = 0

    def generate_structured(
        self, *, system_instruction: str, prompt: str, response_model: type[T]
    ) -> T:
        if response_model is JobAnalysis:
            self.job_analysis_calls += 1
            title = "Updated Engineer" if self.job_analysis_calls > 1 else "Platform Engineer"
            return response_model.model_validate(
                {
                    "job_title": title,
                    "company_name": "Example Corp",
                    "required_skills": ["Python"],
                    "preferred_skills": [],
                    "responsibilities": ["Build pipelines"],
                    "qualifications": [],
                    "experience_expectations": [],
                    "keywords": ["latency"],
                }
            )
        assert response_model is ExtractedResume
        return response_model.model_validate(sample_extracted().model_dump())


@pytest.fixture
def jobs_client():
    provider = JobWorkflowProvider()
    app.dependency_overrides[get_llm_provider] = lambda: provider
    with TestClient(app) as client:
        yield client, provider
    app.dependency_overrides.clear()


def test_job_lifecycle_analysis_optimization_accept_and_stale_protection(jobs_client) -> None:
    client, provider = jobs_client
    imported = client.post(
        "/api/v1/resumes/import",
        files={"file": ("resume.pdf", make_pdf(), "application/pdf")},
    )
    assert imported.status_code == 201
    resume = imported.json()

    source = (
        "Platform engineer role. Build production services and improve latency for "
        "high volume systems. "
        "Work with platform teams to ship reliable software and maintain operational excellence."
    )
    created = client.post(
        "/api/v1/jobs", json={"title": "Engineer", "raw_text": source, "resume_id": resume["id"]}
    )
    assert created.status_code == 201
    job = created.json()
    assert job["analysis"]["job_title"] == "Platform Engineer"
    assert job["resume_id"] == resume["id"]
    assert client.get("/api/v1/jobs").json()[0]["id"] == job["id"]

    changed = client.put(
        f"/api/v1/jobs/{job['id']}",
        json={"title": "Revised", "raw_text": source, "resume_id": resume["id"]},
    )
    assert changed.status_code == 200
    assert changed.json()["analysis"]["job_title"] == "Updated Engineer"
    assert provider.job_analysis_calls == 2

    compared = client.post(f"/api/v1/jobs/{job['id']}/optimize/{resume['id']}")
    assert compared.status_code == 200
    result = compared.json()
    rec = next(item for item in result["recommendations"] if item["requirement"] == "latency")
    accepted_text = "Improved production pipeline latency by 40% across 12 services."
    apply_path = f"/api/v1/jobs/{job['id']}/optimize/{resume['id']}/recommendations/apply"
    payload = {
        "row_version": result["row_version"],
        "section": rec["section"],
        "field": rec["field"],
        "entry_id": rec["entry_id"],
        "item_id": rec["item_id"],
        "expected_evidence": rec["evidence"],
        "proposed_text": accepted_text,
    }
    accepted = client.post(apply_path, json=payload)
    assert accepted.status_code == 200
    assert accepted.json()["current_version_number"] == 2
    assert accepted.json()["data"]["experience"][0]["bullets"][0]["text"] == accepted_text
    assert accepted.json()["data"]["source"] == resume["data"]["source"]
    assert (
        client.get(f"/api/v1/resumes/{resume['id']}/versions").json()[0]["kind"] == "optimization"
    )

    stale = client.post(apply_path, json=payload)
    assert stale.status_code == 409
    assert stale.json()["code"] == "conflict"

    deleted = client.delete(f"/api/v1/jobs/{job['id']}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/jobs/{job['id']}").status_code == 404
