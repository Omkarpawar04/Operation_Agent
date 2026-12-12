from io import BytesIO

import pymupdf
from docx import Document

from app.schemas.resume import PersonalInfo, ResumeData
from app.services.exporting import make_docx, make_pdf


def test_exports_render_resume_content_in_all_templates() -> None:
    data = ResumeData(
        personal=PersonalInfo(full_name="Ada Lovelace", headline="Engineer"),
        summary="Builds reliable systems.",
    )
    for template in ("classic", "modern", "minimal", "technical"):
        pdf = make_pdf(data, template)
        assert pdf.startswith(b"%PDF")
        rendered = pymupdf.open(stream=pdf, filetype="pdf")
        assert "Ada Lovelace" in rendered[0].get_text()
        rendered.close()
        document = Document(BytesIO(make_docx(data, template)))
        assert any("Ada Lovelace" in paragraph.text for paragraph in document.paragraphs)
        assert any("reliable systems" in paragraph.text for paragraph in document.paragraphs)
