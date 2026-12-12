# resumeGen architecture

Modular monolith: FastAPI, a React/TypeScript SPA, PostgreSQL, and local file storage. There are no queues, microservices, or external export services.

## Backend layout

| Module | Responsibility |
|---|---|
| `api/` | HTTP routes and dependency wiring |
| `core/` | Environment settings, safe errors, logging |
| `db/`, `models/` | SQLAlchemy engine/session and persistence models |
| `repositories/` | Resume persistence operations |
| `schemas/` | Structured resume, extraction, job-analysis, and API contracts |
| `parsing/` | Upload checks and PDF/DOCX text extraction |
| `services/structuring.py` | Gemini resume extraction, conversion, grounding, writing suggestions |
| `services/resume_manager.py` | Import, editing, snapshot, restore, and delete flows |
| `services/exporting.py` | Local ATS-friendly PDF and DOCX generation |
| `api/jobs.py` | Job description persistence, analysis and resume comparison |
| `storage/` | Generated-name local upload storage |
| `ai/` | Provider protocol, Gemini adapter and factory |

The `LLMProvider` protocol isolates business logic from the Gemini SDK. API keys stay on the backend.

## Source of truth and persistence

`ResumeData` is the structured resume source of truth. `resume_versions` stores immutable JSONB snapshots with stable item identifiers; edits and restores append snapshots instead of changing history. The initial migration `0001` creates resumes and snapshots; `0002` adds saved job descriptions and their JSON analysis. Job descriptions may reference a resume, and deleting a resume clears that association.

Resume imports validate file type, size and signature, extract text, request schema-validated Gemini output, and apply deterministic grounding checks before storing the file and initial snapshot. Database failure removes the just-written original file. User edits preserve imported source metadata and parsing warnings.

Job analysis uses a structured Gemini response and asks the model to leave absent fields empty. Resume comparison is local lexical matching; the estimate is matched extracted required, preferred, and keyword terms divided by all distinct terms. It is not a proficiency assessment or hiring prediction. Recommendations are review prompts and do not automatically change a resume.

## Frontend

Vite proxies API requests to FastAPI. TanStack Query handles server state and Zod validates response payloads. The workspace editor drives both the live preview and persistence. Template choice changes preview styling and the locally generated PDF/DOCX. Export uses the latest saved snapshot; save pending changes first.

## Local security boundary and limitations

This development app has no authentication or multi-user isolation. Keep the backend and PostgreSQL bound to localhost. Upload limits and extension, MIME, signature, archive, and PDF page checks are applied. Private resume content and API credentials are not written to application logs. Scanned PDFs require OCR, which is not included. Grounding checks are heuristic. Live Gemini calls and PostgreSQL integration require local credentials/services and were not available in this run.
