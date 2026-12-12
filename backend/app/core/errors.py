"""Domain-level exceptions mapped to HTTP responses in the API layer."""


class AppError(Exception):
    status_code = 500
    code = "internal_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class ValidationFailed(AppError):
    status_code = 422
    code = "validation_failed"


class UnsupportedFile(AppError):
    status_code = 415
    code = "unsupported_file"


class FileTooLarge(AppError):
    status_code = 413
    code = "file_too_large"


class NoExtractableText(AppError):
    status_code = 422
    code = "no_extractable_text"


class NotFound(AppError):
    status_code = 404
    code = "not_found"


class Conflict(AppError):
    status_code = 409
    code = "conflict"


class AIProviderError(AppError):
    """The AI provider failed (timeout, rate limit, outage, bad output)."""

    status_code = 502
    code = "ai_provider_error"


class AIProviderNotConfigured(AppError):
    status_code = 503
    code = "ai_provider_not_configured"
