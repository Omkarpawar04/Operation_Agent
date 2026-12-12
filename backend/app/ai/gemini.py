"""Gemini adapter. This is the only module allowed to import the Google Gen AI SDK."""

import logging
import random
import time

import httpx
from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from app.ai.base import T
from app.core.errors import AIProviderError

logger = logging.getLogger(__name__)

_TRANSIENT_CODES = {408, 429, 500, 502, 503, 504}


class GeminiProvider:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        client: genai.Client | None = None,
    ) -> None:
        self._model = model
        self._max_retries = max_retries
        self._client = client or genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=int(timeout_seconds * 1000)),
        )

    @property
    def model_name(self) -> str:
        return self._model

    def generate_structured(
        self,
        *,
        system_instruction: str,
        prompt: str,
        response_model: type[T],
    ) -> T:
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=response_model,
            temperature=0.0,
        )
        last_error: str = "unknown error"
        for attempt in range(self._max_retries + 1):
            try:
                response = self._client.models.generate_content(
                    model=self._model, contents=prompt, config=config
                )
                text = response.text
                if not text:
                    raise AIProviderError("The AI provider returned an empty response.")
                try:
                    return response_model.model_validate_json(text)
                except ValidationError as exc:
                    raise AIProviderError("The AI provider returned an invalid response.") from exc
            except errors.APIError as exc:
                if exc.code not in _TRANSIENT_CODES:
                    logger.warning("Gemini non-retryable error code=%s", exc.code)
                    raise AIProviderError(
                        f"The AI provider rejected the request (status {exc.code})."
                    ) from exc
                last_error = f"provider error (status {exc.code})"
            except (httpx.TimeoutException, httpx.TransportError, TimeoutError) as exc:
                last_error = "timeout or network failure"
                logger.warning("Gemini transport failure: %s", type(exc).__name__)

            if attempt < self._max_retries:
                time.sleep(min(2**attempt + random.uniform(0, 0.5), 8))
        logger.error("Gemini call failed after retries: %s", last_error)
        raise AIProviderError(f"The AI provider failed: {last_error}. Please try again.")
