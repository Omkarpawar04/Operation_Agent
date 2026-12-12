"""FastAPI application entrypoint."""

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from app.api import jobs, resumes
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import configure_logging


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        description=(
            "Local single-user development API (no authentication). Do not expose publicly."
        ),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type"],
    )

    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code, content={"code": exc.code, "message": exc.message}
        )

    @app.exception_handler(OperationalError)
    async def _database_error(_: Request, exc: OperationalError) -> JSONResponse:
        # Driver details can contain host/user information; expose only a safe recovery hint.
        import logging

        logging.getLogger(__name__).error("Database connection failed (%s)", type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content={
                "code": "database_unavailable",
                "message": (
                    "The database is unavailable. Check PostgreSQL startup and "
                    "DATABASE_URL, then retry."
                ),
            },
        )

    @app.exception_handler(RequestValidationError)
    async def _request_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Exclude submitted values from errors: resume and job text can contain private data.
        fields = [".".join(str(part) for part in err["loc"]) for err in exc.errors()]
        return JSONResponse(
            status_code=422,
            content={
                "code": "request_validation_failed",
                "message": "Invalid request fields: " + ", ".join(fields[:8]),
            },
        )

    api = APIRouter(prefix="/api/v1")
    api.include_router(resumes.router)
    api.include_router(jobs.router)
    app.include_router(api)

    @app.get("/health", tags=["meta"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
