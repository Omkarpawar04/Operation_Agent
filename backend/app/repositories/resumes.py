"""Persistence for resumes and versions. No business rules here."""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Resume, ResumeVersion


class ResumeRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, resume: Resume, first_version: ResumeVersion) -> Resume:
        resume.versions.append(first_version)
        self._s.add(resume)
        self._s.flush()
        return resume

    def get(self, resume_id: uuid.UUID) -> Resume | None:
        return self._s.get(Resume, resume_id)

    def get_for_update(self, resume_id: uuid.UUID) -> Resume | None:
        return self._s.scalar(select(Resume).where(Resume.id == resume_id).with_for_update())

    def list_all(self) -> list[Resume]:
        return list(self._s.scalars(select(Resume).order_by(Resume.updated_at.desc())))

    def get_version(self, resume_id: uuid.UUID, version_number: int) -> ResumeVersion | None:
        return self._s.scalar(
            select(ResumeVersion).where(
                ResumeVersion.resume_id == resume_id,
                ResumeVersion.version_number == version_number,
            )
        )

    def version_data(self, resume_id: uuid.UUID, version_number: int) -> dict[str, Any] | None:
        v = self.get_version(resume_id, version_number)
        return v.data if v else None

    def delete(self, resume: Resume) -> None:
        self._s.delete(resume)
        self._s.flush()

    def save_version(self, resume: Resume, version: ResumeVersion) -> None:
        resume.current_version_number = version.version_number
        resume.row_version += 1
        resume.versions.append(version)
        self._s.flush()

    def versions(self, resume_id: uuid.UUID) -> list[ResumeVersion]:
        return list(
            self._s.scalars(
                select(ResumeVersion)
                .where(ResumeVersion.resume_id == resume_id)
                .order_by(ResumeVersion.version_number.desc())
            )
        )

    def commit(self) -> None:
        self._s.commit()

    def rollback(self) -> None:
        self._s.rollback()
