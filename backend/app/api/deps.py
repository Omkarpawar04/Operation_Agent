"""Dependency wiring. Tests override these via ``app.dependency_overrides``."""

from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.ai.base import LLMProvider
from app.ai.factory import build_provider
from app.core.config import Settings, get_settings
from app.db.base import get_session
from app.repositories.resumes import ResumeRepository
from app.services.resume_manager import ResumeManager
from app.services.structuring import ResumeStructurer
from app.storage.local import LocalFileStorage

SettingsDep = Annotated[Settings, Depends(get_settings)]
SessionDep = Annotated[Session, Depends(get_session)]


@lru_cache
def _storage(path: str) -> LocalFileStorage:
    from pathlib import Path

    return LocalFileStorage(Path(path))


def get_storage(settings: SettingsDep) -> LocalFileStorage:
    return _storage(str(settings.storage_dir))


def get_llm_provider(settings: SettingsDep) -> LLMProvider:
    # Raises AIProviderNotConfigured (HTTP 503) if the key is missing.
    return build_provider(settings)


def get_resume_manager(
    session: SessionDep,
    settings: SettingsDep,
    storage: Annotated[LocalFileStorage, Depends(get_storage)],
    provider: Annotated[LLMProvider, Depends(get_llm_provider)],
) -> ResumeManager:
    return ResumeManager(
        repo=ResumeRepository(session),
        storage=storage,
        structurer=ResumeStructurer(provider),
        settings=settings,
    )


def get_read_manager(
    session: SessionDep,
    settings: SettingsDep,
    storage: Annotated[LocalFileStorage, Depends(get_storage)],
) -> ResumeManager:
    """Manager for read/delete routes: must work without an AI key configured."""

    return ResumeManager(
        repo=ResumeRepository(session),
        storage=storage,
        structurer=None,
        settings=settings,
    )


ManagerDep = Annotated[ResumeManager, Depends(get_resume_manager)]
ReadManagerDep = Annotated[ResumeManager, Depends(get_read_manager)]
