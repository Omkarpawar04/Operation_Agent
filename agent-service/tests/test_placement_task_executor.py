
from agent.task_executor import execute_task


def test_placement_task_with_complete_profile():
    profile = {
        "skills": ["Python", "SQL"],
        "technical_knowledge": ["Django"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "5 LPA",
        "resume": {"resume_id": "RES-101"},
    }

    result = execute_task(
        task_type="start_placement_process",
        input_data={"student_profile": profile}
    )

    assert result["is_complete"] is True
    assert result["jobs_fetch_allowed"] is True
    assert result["next_action"] == "fetch_jobs"


def test_placement_task_with_incomplete_profile():
    result = execute_task(
        task_type="start_placement_process",
        input_data={"student_profile": {"skills": ["Python"]}}
    )

    assert result["is_complete"] is False
    assert result["jobs_fetch_allowed"] is False
    assert result["next_action"] == "request_student_profile_update"
