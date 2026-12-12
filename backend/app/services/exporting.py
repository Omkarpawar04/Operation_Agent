"""Local ATS-friendly PDF and DOCX rendering from immutable resume data."""

from collections.abc import Iterable, Iterator
from io import BytesIO
from typing import Any, Literal, cast

import pymupdf
from docx import Document
from docx.shared import Inches, Pt, RGBColor

from app.schemas.resume import ResumeData

Template = Literal["classic", "modern", "minimal", "technical"]
_COLORS = {
    "classic": (0.12, 0.20, 0.31),
    "modern": (0.08, 0.36, 0.44),
    "minimal": (0.15, 0.15, 0.15),
    "technical": (0.22, 0.25, 0.45),
}


def lines(d: ResumeData) -> Iterator[str]:
    p = d.personal
    yield p.full_name or "Resume"
    yield " | ".join(x for x in [p.headline, p.email, p.phone, p.location] if x)
    for link in p.links:
        yield f"{link.label or link.url}: {link.url}"
    if d.summary:
        yield "\nPROFESSIONAL SUMMARY\n" + d.summary
    sections = cast(
        list[tuple[str, Iterable[Any]]],
        [
            ("EXPERIENCE", d.experience),
            ("PROJECTS", d.projects),
            ("EDUCATION", d.education),
            ("SKILLS", d.skills),
            ("CERTIFICATIONS", d.certifications),
        ],
    )
    for title, items in sections:
        if not items:
            continue
        yield "\n" + title
        for x in items:
            if title == "EXPERIENCE":
                yield " · ".join(
                    y
                    for y in [
                        x.title,
                        x.company,
                        x.dates.start,
                        x.dates.end or ("Present" if x.dates.is_current else None),
                    ]
                    if y
                )
                for b in x.bullets:
                    yield "- " + b.text
            elif title == "PROJECTS":
                yield x.name or "Project"
                if x.description:
                    yield x.description
                for b in x.bullets:
                    yield "- " + b.text
            elif title == "EDUCATION":
                yield " · ".join(
                    y
                    for y in [x.degree, x.field_of_study, x.institution, x.dates.start, x.dates.end]
                    if y
                )
            elif title == "SKILLS":
                yield (x.category + ": " if x.category else "") + ", ".join(x.skills)
            else:
                yield " · ".join(y for y in [x.name, x.issuer, x.date, x.credential_url] if y)
    for s in d.additional_sections:
        yield "\n" + s.heading
        for b in s.items:
            yield "- " + b.text


def make_pdf(data: ResumeData, template: Template) -> bytes:
    color = _COLORS[template]
    doc = pymupdf.open()
    page = doc.new_page()
    y = 55.0
    for i, text in enumerate(lines(data)):
        if not text:
            continue
        size = 18 if i == 0 else (10 if i == 1 else 10.5)
        for chunk in _wrap(text, 92 if size < 12 else 58):
            if y > 770:
                page = doc.new_page()
                y = 55
            page.insert_text(
                (54, y),
                chunk,
                fontsize=size,
                fontname="helv",
                color=color if i < 2 or text.startswith("\n") else (0.12, 0.12, 0.12),
            )
            y += size + (7 if i == 0 else 3)
    return cast(bytes, doc.tobytes())


def _wrap(text: str, width: int) -> list[str]:
    words = text.split()
    out = []
    current = ""
    for word in words:
        if len(current) + len(word) + 1 > width:
            out.append(current)
            current = word
        else:
            current = (current + " " + word).strip()
    if current:
        out.append(current)
    return out or [""]


def make_docx(data: ResumeData, template: Template) -> bytes:
    doc = Document()
    section = doc.sections[0]
    section.top_margin = Inches(0.65)
    section.bottom_margin = Inches(0.65)
    style = doc.styles["Normal"]
    style.font.name = "Arial"
    style.font.size = Pt(10)
    for i, text in enumerate(lines(data)):
        if not text:
            continue
        if text.startswith("\n"):
            p = doc.add_paragraph()
            r = p.add_run(text.strip())
            r.bold = True
            r.font.size = Pt(12)
            r.font.color.rgb = RGBColor(*(int(c * 255) for c in _COLORS[template]))
        elif i == 0:
            p = doc.add_paragraph()
            r = p.add_run(text)
            r.bold = True
            r.font.size = Pt(20)
            r.font.color.rgb = RGBColor(*(int(c * 255) for c in _COLORS[template]))
        else:
            doc.add_paragraph(text)
    out = BytesIO()
    doc.save(out)
    return out.getvalue()
