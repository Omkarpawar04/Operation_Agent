from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from google.genai import errors
from pydantic import BaseModel

from app.ai.gemini import GeminiProvider
from app.core.errors import AIProviderError, UnsupportedFile
from app.parsing.extractors import extract_text
from app.parsing.validation import validate_upload
from app.storage.local import LocalFileStorage
from tests.fakes import make_docx, make_pdf


class Out(BaseModel):
    name: str


# --- extractors -------------------------------------------------------------------


def test_pdf_extraction_returns_text_and_page_count():
    doc = extract_text(make_pdf(), "pdf")
    assert "Acme Corp" in doc.text
    assert doc.page_count == 1


def test_docx_extraction_preserves_order_and_tables():
    doc = extract_text(make_docx(["First", "Second"], table_rows=[["A", "B"]]), "docx")
    assert doc.text.splitlines() == ["First", "Second", "A | B"]


def test_corrupt_pdf_is_unsupported():
    with pytest.raises(UnsupportedFile):
        extract_text(b"%PDF-1.7 garbage", "pdf")


def test_validate_ok_pdf():
    v = validate_upload(
        filename="a.PDF", content_type="application/pdf", data=make_pdf(), max_bytes=10**7
    )
    assert v.file_type == "pdf"


# --- storage ----------------------------------------------------------------------


def test_storage_roundtrip_and_traversal_blocked(tmp_path: Path):
    s = LocalFileStorage(tmp_path / "store")
    key = s.save(b"data", "pdf")
    assert s.read(key) == b"data"
    for bad in ["../x.pdf", "/etc/passwd", "a/b.pdf", "..%2f.pdf", "x.exe"]:
        with pytest.raises(ValueError):
            s.read(bad)
    s.delete(key)
    s.delete(key)  # idempotent


# --- gemini adapter (stubbed SDK client) --------------------------------------------


class _Models:
    def __init__(self, script: list[Any]) -> None:
        self.script = script
        self.calls = 0

    def generate_content(self, **_: Any) -> Any:
        item = self.script[self.calls]
        self.calls += 1
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(text=item)


def _provider(script: list[Any], retries: int = 2) -> tuple[GeminiProvider, _Models]:
    models = _Models(script)
    client = SimpleNamespace(models=models)
    p = GeminiProvider(api_key="x", model="m", max_retries=retries, client=client)  # type: ignore[arg-type]
    return p, models


@pytest.fixture(autouse=True)
def _no_sleep(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.ai.gemini.time.sleep", lambda _: None)


def _call(p: GeminiProvider) -> Out:
    return p.generate_structured(system_instruction="s", prompt="p", response_model=Out)


def test_gemini_returns_validated_model():
    p, _ = _provider(['{"name": "ok"}'])
    assert _call(p).name == "ok"


def test_gemini_retries_transient_then_succeeds():
    p, m = _provider([errors.ServerError(503, {"error": {}}), '{"name": "ok"}'])
    assert _call(p).name == "ok"
    assert m.calls == 2


def test_gemini_does_not_retry_malformed_json():
    p, m = _provider(["not json", '{"name": "must not be requested"}'])
    with pytest.raises(AIProviderError):
        _call(p)
    assert m.calls == 1


def test_writing_suggestion_uses_provider_and_original_content():
    from app.services.structuring import ResumeStructurer

    class SuggestionProvider:
        model_name = "test-model"

        def generate_structured(self, *, system_instruction, prompt, response_model):
            assert "Do not introduce facts" in system_instruction
            assert "Original content" in prompt
            return response_model.model_validate({"text": "Improved wording from evidence."})

    structurer = ResumeStructurer(SuggestionProvider())
    assert structurer.suggest("Evidence in resume", "Improve clarity") == (
        "Improved wording from evidence."
    )


def test_gemini_does_not_retry_client_errors():
    p, m = _provider([errors.ClientError(400, {"error": {}})])
    with pytest.raises(AIProviderError):
        _call(p)
    assert m.calls == 1


@pytest.mark.parametrize("status", [401, 404])
def test_gemini_auth_and_invalid_model_errors_are_not_retried(status: int, caplog) -> None:
    p, model = _provider([errors.ClientError(status, {"error": {"message": "redacted"}})])
    with pytest.raises(AIProviderError) as raised:
        _call(p)
    assert model.calls == 1
    assert "redacted" not in raised.value.message
    assert "api_key" not in caplog.text.casefold()


def test_gemini_transport_errors_use_bounded_retries() -> None:
    p, model = _provider([httpx.ConnectError("network unavailable")] * 5)
    with pytest.raises(AIProviderError, match="timeout or network failure"):
        _call(p)
    assert model.calls == 3


def test_gemini_rate_limit_exhausts_retries():
    p, m = _provider([errors.ClientError(429, {"error": {}})] * 3)
    with pytest.raises(AIProviderError):
        _call(p)
    assert m.calls == 3
