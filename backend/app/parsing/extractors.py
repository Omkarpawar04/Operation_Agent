"""Plain-text extraction from PDF (PyMuPDF) and DOCX (python-docx)."""

import io
from dataclasses import dataclass, field

import pymupdf
from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph

from app.core.errors import UnsupportedFile
from app.parsing.validation import FileType

MAX_PDF_PAGES = 15


@dataclass
class ExtractedDocument:
    text: str
    file_type: FileType
    page_count: int | None = None
    hyperlinks: list[str] = field(default_factory=list)
    parser: str = ""

    @property
    def full_text(self) -> str:
        """Body text followed by hyperlink targets (link text often hides the real URL)."""
        if not self.hyperlinks:
            return self.text
        links = "\n".join(f"- {u}" for u in self.hyperlinks)
        return f"{self.text}\n\n[Hyperlinks found in document]\n{links}"


def extract_text(data: bytes, file_type: FileType) -> ExtractedDocument:
    if file_type == "pdf":
        return _extract_pdf(data)
    return _extract_docx(data)


def _extract_pdf(data: bytes) -> ExtractedDocument:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise UnsupportedFile("The PDF could not be opened. It may be corrupted.") from exc
    try:
        if doc.needs_pass or doc.is_encrypted:
            raise UnsupportedFile("Password-protected PDFs are not supported.")
        if doc.page_count > MAX_PDF_PAGES:
            raise UnsupportedFile(f"PDFs longer than {MAX_PDF_PAGES} pages are not supported.")
        pages: list[str] = []
        links: list[str] = []
        for page_number in range(doc.page_count):
            page = doc.load_page(page_number)
            pages.append(page.get_text("text", sort=True))
            for link in page.get_links():
                uri = link.get("uri")
                if uri and uri not in links:
                    links.append(uri)
        return ExtractedDocument(
            text="\n\n".join(p.strip() for p in pages).strip(),
            file_type="pdf",
            page_count=doc.page_count,
            hyperlinks=links,
            parser="pymupdf",
        )
    finally:
        doc.close()


def _extract_docx(data: bytes) -> ExtractedDocument:
    try:
        doc = Document(io.BytesIO(data))
    except Exception as exc:
        raise UnsupportedFile("The DOCX could not be opened. It may be corrupted.") from exc

    lines: list[str] = []
    # Walk the body in document order so tables stay interleaved with paragraphs.
    for child in doc.element.body.iterchildren():
        if child.tag == qn("w:p"):
            text = Paragraph(child, doc).text.strip()
            if text:
                lines.append(text)
        elif child.tag == qn("w:tbl"):
            for row in Table(child, doc).rows:
                seen: list[str] = []  
                for cell in row.cells:
                    cell_text = cell.text.strip()
                    if cell_text and cell_text not in seen:  # merged cells repeat
                        seen.append(cell_text)
                if seen:
                    lines.append(" | ".join(seen))

    links = [
        rel.target_ref
        for rel in doc.part.rels.values()
        if rel.reltype.endswith("/hyperlink") and rel.is_external
    ]
    return ExtractedDocument(
        text="\n".join(lines).strip(),
        file_type="docx",
        hyperlinks=list(dict.fromkeys(links)),
        parser="python-docx",
    )
