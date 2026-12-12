import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

# Configure BEFORE importing the app so cached settings pick these up.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://resumegen:resumegen@localhost:5432/resumegen_test",
)
_STORAGE = tempfile.mkdtemp(prefix="resumegen-test-storage-")
os.environ["STORAGE_DIR"] = _STORAGE
os.environ["GEMINI_API_KEY"] = ""

import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from alembic import command  # noqa: E402
from app.api.deps import get_llm_provider  # noqa: E402
from app.db.base import get_engine  # noqa: E402
from app.main import app  # noqa: E402
from tests.fakes import FakeProvider, sample_extracted  # noqa: E402


@pytest.fixture(scope="session")
def _migrated_db() -> Iterator[None]:
    cfg = Config(str(Path(__file__).parent.parent / "alembic.ini"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture
def _clean() -> Iterator[None]:
    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE resume_versions, resumes CASCADE"))
    for f in Path(_STORAGE).glob("*"):
        f.unlink()
    yield


@pytest.fixture
def storage_dir() -> Path:
    return Path(_STORAGE)


@pytest.fixture
def provider() -> FakeProvider:
    return FakeProvider(sample_extracted())


@pytest.fixture
def client(provider: FakeProvider) -> Iterator[TestClient]:
    app.dependency_overrides[get_llm_provider] = lambda: provider
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def raw_client() -> Iterator[TestClient]:
    """Client with NO provider override (real factory; no API key configured)."""
    with TestClient(app) as c:
        yield c
