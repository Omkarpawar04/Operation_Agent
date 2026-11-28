
import json

from ai.gemini_service import GeminiService


ALLOWED_ACTIONS = {
    "continue_practice",
    "request_reassessment",
    "request_human_review",
    "no_action",
}


class DecisionService:

    def __init__(self):
        self.gemini = GeminiService()

    def analyze_assessment(
        self,
        task_type: str,
        current_stage: str,
        assessment_result: dict
    ) -> dict:

        prompt = f"""
You are the reasoning component of a student placement
management agent.

Analyze the assessment information provided below.

Task type: {task_type}
Current workflow stage: {current_stage}

Assessment result:
{json.dumps(assessment_result, indent=2)}

Your responsibilities:
1. Summarize the assessment.
2. Identify strengths.
3. Identify improvement areas.
4. Recommend one next action.

Allowed next actions:
- continue_practice
- request_reassessment
- request_human_review
- no_action

Rules:
- Never invent assessment scores or student information.
- Do not declare a student eligible or ineligible.
- Do not advance the student's workflow.
- If information is insufficient, recommend request_human_review.
- Base recommendations only on the supplied assessment data.

Return ONLY valid JSON in this exact structure:

{{
    "summary": "Short assessment summary",
    "strengths": ["strength 1"],
    "improvement_areas": ["area 1"],
    "recommended_action": "continue_practice",
    "reason": "Explanation of recommendation"
}}
"""

        response = self.gemini.generate_response(prompt)

        try:
            result = json.loads(response)
        except json.JSONDecodeError as error:
            raise ValueError(
                "Gemini returned an invalid JSON response"
            ) from error

        required_fields = {
            "summary",
            "strengths",
            "improvement_areas",
            "recommended_action",
            "reason",
        }

        if not isinstance(result, dict):
            raise ValueError("Gemini response must be a JSON object")

        if not required_fields.issubset(result.keys()):
            raise ValueError("Gemini response is missing required fields")

        if result["recommended_action"] not in ALLOWED_ACTIONS:
            raise ValueError("Gemini returned an unsupported action")

        if not isinstance(result["strengths"], list):
            raise ValueError("Strengths must be a list")

        if not isinstance(result["improvement_areas"], list):
            raise ValueError("Improvement areas must be a list")

        return result
