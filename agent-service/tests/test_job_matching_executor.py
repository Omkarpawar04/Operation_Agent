
from agent.task_executor import execute_task


def test_job_matching_executor_filters_and_ranks_jobs():
    student_profile = {
        "skills": ["Python", "SQL"],
        "technical_knowledge": ["FastAPI", "PostgreSQL"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "6 LPA",
        "resume": "resume.pdf",
    }

    jobs = [
        {
            "job_id": "JOB-101",
            "job_title": "Python Developer",
            "company": "Company A",
            "skills": ["Python", "SQL"],
            "technical_knowledge": ["FastAPI", "PostgreSQL"],
            "education": "MCA",
            "location": "Pune",
            "salary_max_lpa": 8,
        },
        {
            "job_id": "JOB-102",
            "job_title": "Java Developer",
            "company": "Company B",
            "skills": ["Java", "Spring"],
            "technical_knowledge": ["Java", "Spring Boot"],
            "education": "BTech",
            "location": "Mumbai",
            "salary_max_lpa": 5,
        },
    ]

    result = execute_task(
        task_type="fetch_matching_jobs",
        input_data={
            "student_profile": student_profile,
            "jobs": jobs,
        },
    )

    assert result["success"] is True
    assert result["status"] == "eligible"
    assert result["total_jobs_received"] == 2

    # Only jobs meeting the 70% threshold should remain.
    assert result["matching_jobs_count"] == 1

    # The matching job should be JOB-101.
    assert result["matching_jobs"][0]["job_id"] == "JOB-101"


def test_job_matching_executor_waits_when_job_data_is_missing():
    result = execute_task(
        task_type="fetch_matching_jobs",
        input_data={
            "student_profile": {
                "skills": ["Python"],
            }
        },
    )

    assert result["success"] is True
    assert result["status"] == "waiting_for_module"
