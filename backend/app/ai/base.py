"""Provider-agnostic AI interface. Business logic depends only on this module."""

from typing import Protocol, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


class LLMProvider(Protocol):
    """Returns a validated instance of ``response_model`` or raises ``AIProviderError``.

    Implementations must never fabricate a successful response on failure.
    """

    @property
    def model_name(self) -> str: ...

    def generate_structured(
        self,
        *,
        system_instruction: str,
        prompt: str,
        response_model: type[T],
    ) -> T: ...
