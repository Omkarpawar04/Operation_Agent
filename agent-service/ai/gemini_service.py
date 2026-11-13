
import os

from dotenv import load_dotenv
from google import genai
from pathlib import Path

from google.genai import types


# Load environment variables from .env
BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")

class GeminiService:

    def __init__(self):
        api_key = os.getenv("GEMINI_API_KEY")

        if not api_key:
            raise ValueError("GEMINI_API_KEY is missing from .env")

        self.client = genai.Client(
    api_key=api_key,
    http_options=types.HttpOptions(timeout=30000)
)

        # We'll make the model configurable later.
        self.model = "gemini-3.5-flash"

    def generate_response(self, prompt: str) -> str:
        """
        Send a prompt to Gemini and return its response.
        """

        response = self.client.models.generate_content(
            model=self.model,
            contents=prompt
        )

        return response.text
