
# services/job_matching_service.py

import re


MATCH_WEIGHTS = {
    "skills": 30,
    "technical_knowledge": 30,
    "education": 15,
    "location": 15,
    "salary": 10,
}

MINIMUM_MATCH_SCORE = 70


def _to_list(value) -> list[str]:
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []

    if isinstance(value, (list, tuple, set)):
        return [
            str(item).strip()
            for item in value
            if item is not None and str(item).strip()
        ]

    return []


def _normalize(value: str) -> str:
    return " ".join(value.casefold().split())


def _match_list(student_values, job_requirements) -> float:
    requirements = {
        _normalize(item) for item in _to_list(job_requirements)
    }

    if not requirements:
        return 0.0

    student_items = {
        _normalize(item) for item in _to_list(student_values)
    }

    matched = requirements.intersection(student_items)

    return (len(matched) / len(requirements)) * 100


def _match_education(student_education, job_education) -> float:
    student_values = {
        _normalize(item) for item in _to_list(student_education)
    }
    job_values = {
        _normalize(item) for item in _to_list(job_education)
    }

    if not student_values or not job_values:
        return 0.0

    return 100.0 if student_values.intersection(job_values) else 0.0


def _parse_lpa(value) -> float | None:
    if isinstance(value, bool) or value is None:
        return None

    if isinstance(value, (int, float)):
        return float(value) if value >= 0 else None

    if isinstance(value, str):
        match = re.search(r"\d+(?:\.\d+)?", value.replace(",", ""))
        if match:
            return float(match.group())

    return None


def _match_location(student_location, job_location) -> float:
    student_values = {
        _normalize(item) for item in _to_list(student_location)
    }
    job_values = {
        _normalize(item) for item in _to_list(job_location)
    }

    if not student_values or not job_values:
        return 0.0

    if "remote" in job_values or student_values.intersection(job_values):
        return 100.0

    return 0.0


def _match_salary(expected_salary, salary_max_lpa) -> float:
    expected = _parse_lpa(expected_salary)
    maximum = _parse_lpa(salary_max_lpa)

    if expected is None or maximum is None:
        return 0.0

    return 100.0 if maximum >= expected else 0.0


def calculate_job_match(
    student_profile: dict,
    job: dict,
) -> dict:
    """
    Calculate a weighted job match score.

    Salary values must be represented in LPA.
    Missing job criteria receive zero points.
    """

    if not isinstance(student_profile, dict):
        raise ValueError("Student profile must be a dictionary.")

    if not isinstance(job, dict):
        raise ValueError("Job must be a dictionary.")

    scores = {
        "skills": _match_list(
            student_profile.get("skills"),
            job.get("required_skills"),
        ),
        "technical_knowledge": _match_list(
            student_profile.get("technical_knowledge"),
            job.get("technical_knowledge"),
        ),
        "education": _match_education(
            student_profile.get("education"),
            job.get("education"),
        ),
        "location": _match_location(
            student_profile.get("preferred_job_location"),
            job.get("location"),
        ),
        "salary": _match_salary(
            student_profile.get("expected_salary"),
            job.get("salary_max_lpa"),
        ),
    }

    weighted_score = sum(
        scores[criterion] * weight / 100
        for criterion, weight in MATCH_WEIGHTS.items()
    )

    final_score = round(weighted_score, 2)

    return {
        "job_id": job.get("job_id"),
        "job_title": job.get("job_title"),
        "company": job.get("company"),
        "match_score": final_score,
        "criterion_scores": {
            key: round(value, 2)
            for key, value in scores.items()
        },
        "eligible": final_score >= MINIMUM_MATCH_SCORE,
        "minimum_required_score": MINIMUM_MATCH_SCORE,

        # Preserve the complete original job information
        "job_details": job,
    }


def rank_matching_jobs(
    student_profile: dict,
    jobs: list[dict],
) -> list[dict]:
    """
    Return eligible jobs ranked from highest to lowest match.
    """

    if not isinstance(jobs, list):
        raise ValueError("Jobs must be provided as a list.")

    results = [
        calculate_job_match(student_profile, job)
        for job in jobs
    ]

    eligible_jobs = [
        result for result in results
        if result["eligible"]
    ]

    return sorted(
        eligible_jobs,
        key=lambda item: item["match_score"],
        reverse=True,
    )
