import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api.deps import get_llm_provider
from app.db.base import get_engine
from app.main import app
from tests.fakes import (
    DOCX_MIME,
    PDF_MIME,
    FakeProvider,
    failing_provider,
    make_blank_pdf,
    make_docx,
    make_pdf,
)

pytestmark = pytest.mark.usefixtures("_migrated_db", "_clean")


def _upload(client: TestClient, data: bytes, name: str, mime: str, **extra: str):
    return client.post("/api/v1/resumes/import", files={"file": (name, data, mime)}, data=extra)


def _count(table: str) -> int:
    with get_engine().connect() as c:
        return int(c.execute(text(f"SELECT count(*) FROM {table}")).scalar_one())


def test_import_pdf_persists_and_returns_structured_data(client, provider, storage_dir):
    r = _upload(client, make_pdf(), "jane.pdf", PDF_MIME)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["current_version_number"] == 1
    assert body["title"] == "Jane Doe"
    data = body["data"]
    assert data["schema_version"] == 1
    assert data["personal"]["email"] == "jane.doe@example.com"
    assert data["experience"][0]["company"] == "Acme Corp"
    assert data["experience"][0]["bullets"][0]["id"]  # stable IDs
    assert data["source"]["file_type"] == "pdf"
    assert data["source"]["model"] == "fake-model"
    assert data["warnings"] == []
    assert _count("resumes") == 1 and _count("resume_versions") == 1
    assert len(list(storage_dir.glob("*.pdf"))) == 1
    # The extracted resume text reached the provider, wrapped as data.
    assert "Acme Corp" in provider.calls[0]["prompt"]


def test_import_docx_including_table_text(client, provider):
    docx = make_docx(table_rows=[["Languages", "Rust, Go"]])
    r = _upload(client, docx, "jane.docx", DOCX_MIME)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["source"]["file_type"] == "docx"
    assert "Languages | Rust, Go" in provider.calls[0]["prompt"]


def test_get_list_and_delete_roundtrip(client, storage_dir):
    created = _upload(client, make_pdf(), "jane.pdf", PDF_MIME, title="My Resume").json()
    rid = created["id"]
    assert created["title"] == "My Resume"

    got = client.get(f"/api/v1/resumes/{rid}")
    assert got.status_code == 200
    assert got.json()["data"]["personal"]["full_name"] == "Jane Doe"

    listed = client.get("/api/v1/resumes").json()
    assert len(listed) == 1
    assert listed[0]["full_name"] == "Jane Doe"
    assert listed[0]["warning_count"] == 0

    assert client.delete(f"/api/v1/resumes/{rid}").status_code == 204
    assert client.get(f"/api/v1/resumes/{rid}").status_code == 404
    assert _count("resumes") == 0 and _count("resume_versions") == 0
    assert list(storage_dir.glob("*")) == []  # stored original removed


def test_unknown_resume_404(client):
    r = client.get(f"/api/v1/resumes/{uuid.uuid4()}")
    assert r.status_code == 404
    assert r.json()["code"] == "not_found"


def test_provider_failure_returns_502_and_stores_nothing(storage_dir):
    app.dependency_overrides[get_llm_provider] = lambda: failing_provider()
    try:
        with TestClient(app) as c:
            r = _upload(c, make_pdf(), "jane.pdf", PDF_MIME)
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 502
    assert r.json()["code"] == "ai_provider_error"
    assert _count("resumes") == 0
    assert list(storage_dir.glob("*")) == []


def test_missing_api_key_returns_503_but_reads_still_work(client, raw_client):
    created = _upload(client, make_pdf(), "jane.pdf", PDF_MIME).json()
    app.dependency_overrides.clear()  # from here on: real factory, no API key configured
    r = _upload(raw_client, make_pdf(), "jane.pdf", PDF_MIME)
    assert r.status_code == 503
    assert r.json()["code"] == "ai_provider_not_configured"
    # read routes must not require an AI key
    assert raw_client.get("/api/v1/resumes").status_code == 200
    assert raw_client.get(f"/api/v1/resumes/{created['id']}").status_code == 200


def test_rejects_wrong_extension(client):
    r = _upload(client, b"hello", "notes.txt", "text/plain")
    assert r.status_code == 415


def test_rejects_mime_mismatch(client):
    r = _upload(client, make_pdf(), "jane.pdf", "text/plain")
    assert r.status_code == 415


def test_rejects_bad_signature(client):
    r = _upload(client, b"this is not a pdf at all" * 20, "jane.pdf", PDF_MIME)
    assert r.status_code == 415


def test_rejects_zip_that_is_not_docx(client):
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("hello.txt", "hi")
    r = _upload(client, buf.getvalue(), "jane.docx", DOCX_MIME)
    assert r.status_code == 415


def test_rejects_empty_file(client):
    assert _upload(client, b"", "jane.pdf", PDF_MIME).status_code == 415


def test_rejects_oversized_file(client):
    big = b"%PDF-" + b"0" * (5 * 1024 * 1024 + 10)
    r = _upload(client, big, "big.pdf", PDF_MIME)
    assert r.status_code == 413


def test_blank_pdf_reports_no_extractable_text_without_calling_ai(client, provider):
    r = _upload(client, make_blank_pdf(), "scan.pdf", PDF_MIME)
    assert r.status_code == 422
    assert r.json()["code"] == "no_extractable_text"
    assert provider.calls == []


def test_path_traversal_filename_never_touches_storage(client, storage_dir):
    r = _upload(client, make_pdf(), "../../etc/passwd.pdf", PDF_MIME)
    assert r.status_code == 201
    assert r.json()["data"]["source"]["original_filename"] == "passwd.pdf"
    files = list(storage_dir.glob("*"))
    assert len(files) == 1 and files[0].parent == Path(storage_dir)


def test_ungrounded_ai_output_is_flagged_not_trusted(storage_dir):
    from tests.fakes import sample_extracted

    bad = sample_extracted()
    bad.personal.email = "invented@nowhere.test"
    bad.experience[0].company = "Globex Industries"
    app.dependency_overrides[get_llm_provider] = lambda: FakeProvider(bad)
    try:
        with TestClient(app) as c:
            r = _upload(c, make_pdf(), "jane.pdf", PDF_MIME)
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 201
    data = r.json()["data"]
    assert data["personal"]["email"] is None  # dropped
    messages = " ".join(w["message"] for w in data["warnings"])
    assert "email" in messages and "Globex Industries" in messages
