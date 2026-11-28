import pytest

from services.job_matching_service import (
    calculate_job_match,
    rank_matching_jobs,
)


@pytest.fixture
def student_profile():
    return {
        "skills": ["Python", "SQL", "JavaScript"],
        "technical_knowledge": ["Django", "PostgreSQL"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "5 LPA",
    }


@pytest.fixture
def sample_jobs():
    return [
        {
            "job_id": "JOB-101",
            "job_title": "Python Developer",
            "company": "Company A",
            "required_skills": ["Python", "SQL", "Java"],
            "technical_knowledge": ["Django", "PostgreSQL"],
            "education": "MCA",
            "location": "Pune",
            "salary_min_lpa": 4,
            "salary_max_lpa": 7,
        },
        {
            "job_id": "JOB-102",
            "job_title": "Java Developer",
            "company": "Company B",
            "required_skills": ["Java", "Spring Boot"],
            "technical_knowledge": ["Java", "Spring"],
            "education": "BTech",
            "location": "Mumbai",
            "salary_min_lpa": 3,
            "salary_max_lpa": 4,
        },
    ]


def test_calculate_job_match(student_profile, sample_jobs):
    result = calculate_job_match(
        student_profile,
        sample_jobs[0],
    )

    assert result["match_score"] == 90.0
    assert result["eligible"] is True

    print("\nJOB MATCH RESULT:", result)


def test_missing_job_information_gets_zero_score(student_profile):
    job = {
        "job_id": "JOB-103",
        "job_title": "Developer",
        "company": "Company C",
        "required_skills": ["Python"],
        "technical_knowledge": [],
        "education": None,
        "location": None,
        "salary_max_lpa": None,
    }

    result = calculate_job_match(student_profile, job)

    assert result["criterion_scores"]["technical_knowledge"] == 0
    assert result["criterion_scores"]["education"] == 0
    assert result["criterion_scores"]["location"] == 0
    assert result["criterion_scores"]["salary"] == 0
    assert result["eligible"] is False


def test_rank_matching_jobs(student_profile, sample_jobs):
    results = rank_matching_jobs(
        student_profile,
        sample_jobs,
    )

    assert len(results) == 1
    assert results[0]["job_id"] == "JOB-101"
    assert results[0]["match_score"] >= 70

    print("\nRANKED JOBS:", results)
