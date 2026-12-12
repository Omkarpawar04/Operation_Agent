"""Builds the configured LLMProvider. Raises a clear error when not configured."""

from app.ai.base import LLMProvider
from app.core.config import Settings
from app.core.errors import AIProviderNotConfigured


def build_provider(settings: Settings) -> LLMProvider:
    if settings.ai_provider == "gemini":
        if not settings.gemini_api_key:
            raise AIProviderNotConfigured(
                "No Gemini API key is configured. Set GEMINI_API_KEY in the backend environment."
            )
        from app.ai.gemini import GeminiProvider

        return GeminiProvider(
            api_key=settings.gemini_api_key,
            model=settings.gemini_model,
            timeout_seconds=settings.ai_timeout_seconds,
            max_retries=settings.ai_max_retries,
        )
    raise AIProviderNotConfigured(f"Unknown AI provider: {settings.ai_provider!r}")
