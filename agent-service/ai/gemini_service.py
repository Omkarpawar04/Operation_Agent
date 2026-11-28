
import os
import time
import random
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai import errors


# Load environment variables
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class GeminiService:

    def __init__(self):
        api_key = os.getenv("GEMINI_API_KEY")

        if not api_key:
            raise ValueError("GEMINI_API_KEY is missing from .env")

        self.client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=120000
            )
        )

        self.model = "gemini-3.5-flash"

    def generate_response(self, prompt: str) -> str:

        max_attempts = 4
        delays = [5, 15, 30]

        for attempt in range(max_attempts):

            try:
                response = self.client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.2,
                    ),
                )

                if not response.text:
                    raise ValueError(
                        "Gemini returned an empty response"
                    )

                return response.text.strip()

            except errors.ServerError:
                if attempt == max_attempts - 1:
                    raise

                wait_time = delays[attempt] + random.uniform(0, 2)

                print(
                    f"Gemini server error. "
                    f"Retrying in {wait_time:.1f} seconds "
                    f"({attempt + 1}/{max_attempts - 1})"
                )

                time.sleep(wait_time)

            except errors.ClientError:
                raise

        raise RuntimeError("Gemini failed after all retry attempts")
