
from services.placement_profile_service import validate_student_profile


def test_complete_profile():
    profile = {
        "skills": ["Python", "SQL"],
        "technical_knowledge": ["Django", "PostgreSQL"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "5 LPA",
        "resume": {"resume_id": "RES-101"},
    }

    result = validate_student_profile(profile)

    assert result["is_complete"] is True
    assert result["jobs_fetch_allowed"] is True
    assert result["next_action"] == "fetch_jobs"


def test_incomplete_profile():
    profile = {
        "skills": ["Python"],
        "education": "MCA",
        "preferred_job_location": "Pune",
    }

    result = validate_student_profile(profile)

    assert result["is_complete"] is False
    assert result["jobs_fetch_allowed"] is False
    assert result["next_action"] == "request_student_profile_update"

    missing = [item["field"] for item in result["missing_fields"]]

    assert "technical_knowledge" in missing
    assert "expected_salary" in missing
    assert "resume" in missing
