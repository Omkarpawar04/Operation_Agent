"""Explicit test fixtures: a fake provider and sample documents. Tests only."""

import io
from typing import Any

import pymupdf
from docx import Document

from app.ai.base import T
from app.core.errors import AIProviderError
from app.schemas.extraction import (
    ExtractedResume,
    XEducation,
    XExperience,
    XPersonal,
    XSkillGroup,
)

RESUME_TEXT_LINES = [
    "Jane Doe",
    "jane.doe@example.com | +1 415 555 0134 | San Francisco, CA",
    "Summary",
    "Backend engineer with experience building data pipelines.",
    "Experience",
    "Acme Corp - Senior Engineer (Jan 2020 - Present)",
    "Reduced pipeline latency by 40% across 12 services.",
    "Education",
    "State University - BSc Computer Science (2012 - 2016)",
    "Skills",
    "Python, SQL, Docker",
]


def sample_extracted() -> ExtractedResume:
    return ExtractedResume(
        personal=XPersonal(
            full_name="Jane Doe",
            headline=None,
            email="jane.doe@example.com",
            phone="+1 415 555 0134",
            location="San Francisco, CA",
            links=[],
        ),
        summary="Backend engineer with experience building data pipelines.",
        experience=[
            XExperience(
                company="Acme Corp",
                title="Senior Engineer",
                location=None,
                start="Jan 2020",
                end="Present",
                is_current=True,
                bullets=["Reduced pipeline latency by 40% across 12 services."],
            )
        ],
        projects=[],
        education=[
            XEducation(
                institution="State University",
                degree="BSc",
                field_of_study="Computer Science",
                location=None,
                start="2012",
                end="2016",
                grade=None,
                details=[],
            )
        ],
        skills=[XSkillGroup(category=None, skills=["Python", "SQL", "Docker"])],
        certifications=[],
        additional_sections=[],
        unclassified=[],
        warnings=[],
    )


class FakeProvider:
    model_name = "fake-model"

    def __init__(self, result: ExtractedResume | None = None, error: Exception | None = None):
        self.result = result
        self.error = error
        self.calls: list[dict[str, Any]] = []

    def generate_structured(
        self, *, system_instruction: str, prompt: str, response_model: type[T]
    ) -> T:
        self.calls.append({"system": system_instruction, "prompt": prompt})
        if self.error:
            raise self.error
        assert self.result is not None
        return response_model.model_validate(self.result.model_dump())


def failing_provider() -> FakeProvider:
    return FakeProvider(error=AIProviderError("The AI provider failed: timeout. Please try again."))


def make_pdf(lines: list[str] | None = None) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    y = 72
    for line in lines if lines is not None else RESUME_TEXT_LINES:
        page.insert_text((72, y), line, fontsize=11)
        y += 18
    data: bytes = doc.tobytes()
    doc.close()
    return data


def make_blank_pdf() -> bytes:
    doc = pymupdf.open()
    doc.new_page()
    data: bytes = doc.tobytes()
    doc.close()
    return data


def make_docx(lines: list[str] | None = None, table_rows: list[list[str]] | None = None) -> bytes:
    d = Document()
    for line in lines if lines is not None else RESUME_TEXT_LINES:
        d.add_paragraph(line)
    if table_rows:
        t = d.add_table(rows=len(table_rows), cols=len(table_rows[0]))
        for i, row in enumerate(table_rows):
            for j, cell in enumerate(row):
                t.cell(i, j).text = cell
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


PDF_MIME = "application/pdf"
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
