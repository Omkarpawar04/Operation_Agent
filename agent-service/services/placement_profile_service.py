
REQUIRED_PROFILE_FIELDS = {
    "skills": "Skills",
    "technical_knowledge": "Technical knowledge",
    "education": "Education and qualifications",
    "preferred_job_location": "Preferred job location",
    "expected_salary": "Expected salary",
    "resume": "Resume information",
}


def _has_value(value) -> bool:
    """Check whether a profile field contains usable information."""
    if value is None:
        return False

    if isinstance(value, str):
        return bool(value.strip())

    if isinstance(value, (list, dict, tuple, set)):
        return len(value) > 0

    return True


def validate_student_profile(profile: dict) -> dict:
    """
    Validate the profile before the Placement Agent fetches jobs.
    """

    if not isinstance(profile, dict):
        raise ValueError("Student profile must be a dictionary.")

    missing_fields = []

    for field, label in REQUIRED_PROFILE_FIELDS.items():
        if not _has_value(profile.get(field)):
            missing_fields.append({
                "field": field,
                "label": label,
            })

    if missing_fields:
        return {
            "status": "profile_incomplete",
            "is_complete": False,
            "missing_fields": missing_fields,
            "next_action": "request_student_profile_update",
            "jobs_fetch_allowed": False,
        }

    return {
        "status": "profile_complete",
        "is_complete": True,
        "missing_fields": [],
        "next_action": "fetch_jobs",
        "jobs_fetch_allowed": True,
    }
