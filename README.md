# resumeGen

Local AI assisted resume editor, job analyzer, job fit comparison, and document exporter.

> This is a local single user development build. It has no authentication and must not be exposed publicly.

## Features

- Import text based PDF and DOCX resumes into validated structured data and immutable versions.
- Edit every structured section, review optional Gemini writing suggestions, and restore earlier snapshots.
- Save and analyze job descriptions. Missing details remain empty rather than inferred.
- Compare a resume with extracted job skills and keywords.
- Export a saved resume version as PDF or DOCX using Classic, Modern, Minimal, or Technical styling.

The compatibility estimate is the share of extracted required, preferred, and keyword terms found in resume text. It checks text presence only; it does not assess proficiency or predict hiring outcomes.

## Prerequisites

Python 3.12+, uv, Node 20+, Docker Desktop (PostgreSQL), and a Gemini API key for AI features.

## Windows setup and startup

PowerShell terminal 1, from the repository root:

```powershell
$composeExe = 'D:\Docker\ProgramFiles\resources\cli-plugins\docker-compose.exe'
$composeFile = Join-Path (Get-Location).Path 'docker-compose.yml'
if (Test-Path $composeExe) {
  & $composeExe -f $composeFile up -d db
  & $composeExe -f $composeFile ps
} else {
  docker compose up -d db
  docker compose ps
}
Set-Location backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Set GEMINI_API_KEY in backend\.env for importing and AI analysis.
$env:UV_PROJECT_ENVIRONMENT = ".venv-local"
$env:UV_CACHE_DIR = Join-Path $env:TEMP "resumegen-uv-cache"
if (-not (Test-Path .venv-local\Scripts\python.exe)) { uv venv .venv-local --python 3.12 }
uv sync --locked --python .venv-local\Scripts\python.exe
uv run --locked --python .venv-local\Scripts\python.exe alembic upgrade head
uv run --locked --python .venv-local\Scripts\python.exe uvicorn app.main:app --reload --port 8000
```

PowerShell terminal 2:

```powershell
Set-Location frontend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd install
npm.cmd run dev
```

Without `GEMINI_API_KEY`, upload, job analysis, and AI writing suggestions return `503 ai_provider_not_configured`; local browsing, editing, comparison, and export remain available.

## Configuration

Backend settings are environment variables in `backend/.env`: `DATABASE_URL`, `STORAGE_DIR`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_TIMEOUT_SECONDS`, `AI_MAX_RETRIES`, and `CORS_ORIGINS`. Keep credentials server side. Uploads are limited to 5 MB; scanned or encrypted PDFs are unsupported.

## Architecture

FastAPI modular monolith, React/TypeScript/Vite SPA, PostgreSQL, SQLAlchemy and Alembic. Structured `ResumeData` JSON in immutable `resume_versions` remains the source of truth. Job analysis is persisted separately and may reference a resume. PDF and DOCX files are generated locally with PyMuPDF and python-docx.

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/v1/resumes/import` | Import a PDF or DOCX |
| GET | `/api/v1/resumes` | List resumes |
| GET/PUT/DELETE | `/api/v1/resumes/{id}` | Read, save a version, or delete |
| GET | `/api/v1/resumes/{id}/export?format=pdf&template=classic` | Export the current saved version |
| POST | `/api/v1/jobs` | Analyze and save a job description |
| GET/PUT/DELETE | `/api/v1/jobs/{id}` | Read, update and reanalyze, or delete |
| POST | `/api/v1/jobs/{job_id}/optimize/{resume_id}` | Compare resume evidence with job requirements |

API docs are at `/docs`; errors use `{ "code", "message" }`.

## Checks

From `backend`:

```powershell
$env:UV_PROJECT_ENVIRONMENT = ".venv-local"
$env:UV_CACHE_DIR = Join-Path $env:TEMP "resumegen-uv-cache"
uv run --locked --python .venv-local\Scripts\python.exe ruff check .
uv run --locked --python .venv-local\Scripts\python.exe mypy app tests
uv run --locked --python .venv-local\Scripts\python.exe pytest
```

From `frontend`:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

Backend integration tests require PostgreSQL. The default test DB is `resumegen_test` with local role `resumegen`; create it once with `docker compose exec db createdb -U resumegen resumegen_test`.

## Troubleshooting

- If Docker Desktop is stopped, start it from Windows, wait for the engine to report ready, then rerun the Compose commands above. The `docker-compose.exe` path is for this machine's install; on another machine use `docker compose` or update that path. In restricted environments where the Docker named pipe is unavailable, Docker health and integration tests cannot run.
- If an existing Python virtual environment points to a removed Python install, preserve it and sync a separate `.venv-local` environment. The startup commands above set `UV_PROJECT_ENVIRONMENT` so uv does not select the broken `.venv`.
- If PowerShell blocks `npm.ps1`, use `npm.cmd` as above.
- Apply migrations from `backend` with `uv run --locked --python .venv-local\Scripts\python.exe alembic upgrade head` after setting `UV_PROJECT_ENVIRONMENT` as in the startup commands.

## Limitations

There is no authentication, OCR, multi-user isolation, or guarantee of ATS compatibility. Job term matching is lexical and section recommendations are evidence navigation hints, not a prediction of hiring results. Gemini outputs require user review; live Gemini integration must be verified with a configured key and network access.
