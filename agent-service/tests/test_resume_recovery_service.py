
from uuid import uuid4
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import select

from db.models import AgentTaskDB, StudentWorkflowDB
from services.resume_recovery_service import reactivate_resume_optimization_task


MISSING_RESUME_MESSAGE = "No original resume file found"


def create_blocked_resume_task(db, workflow_id, student_id):
    task = AgentTaskDB(
        id=uuid4(),
        workflow_id=workflow_id,
        task_type="optimize_resume_for_job",
        status="blocked",
        attempt_count=0,
        max_attempts=3,
        input_data={
            "student_id": str(student_id),
            "job_id": str(uuid4()),
            "job_details": {"title": "Python Developer"},
        },
        result_data=None,
        error_message=MISSING_RESUME_MESSAGE,
    )
    db.add(task)
    db.flush()
    return task


def mock_resume_lookup(resume_id, student_id, resume_url):
    mock_result = MagicMock()
    mock_result.mappings.return_value.first.return_value = {
        "id": resume_id,
        "student_id": student_id,
        "version": 1,
        "file_url": resume_url,
    }
    return mock_result


def test_reactivates_blocked_resume_task(db_session, workflow_id):
    workflow = db_session.get(StudentWorkflowDB, workflow_id)
    student_id = workflow.student_id

    resume_id = uuid4()
    resume_url = "https://example.com/original-resume.pdf"

    task = create_blocked_resume_task(
        db_session, workflow_id, student_id
    )
    task_id = task.id
    db_session.flush()

    original_execute = db_session.execute

    def execute_with_resume_mock(statement, *args, **kwargs):
        if isinstance(statement, type(
            __import__("sqlalchemy").text("SELECT 1")
        )):
            sql = str(statement)
            if "FROM resumes" in sql:
                return mock_resume_lookup(
                    resume_id, student_id, resume_url
                )
        return original_execute(statement, *args, **kwargs)

    with patch.object(
        db_session, "execute", side_effect=execute_with_resume_mock
    ):
        result = reactivate_resume_optimization_task(
            db_session,
            student_id,
            {
                "resume_id": str(resume_id),
                "file_url": resume_url,
                "version": 1,
            },
        )

    recovered_task = db_session.get(AgentTaskDB, task_id)

    assert result["recovered_count"] == 1
    assert recovered_task.status == "ready"
    assert recovered_task.error_message is None
    assert (
        recovered_task.input_data["original_resume"]["resume_id"]
        == str(resume_id)
    )


def test_recovers_multiple_blocked_resume_tasks(
    db_session, workflow_id
):
    workflow = db_session.get(StudentWorkflowDB, workflow_id)
    student_id = workflow.student_id

    resume_id = uuid4()
    resume_url = "https://example.com/original-resume.pdf"

    task_one = create_blocked_resume_task(
        db_session, workflow_id, student_id
    )
    task_two = create_blocked_resume_task(
        db_session, workflow_id, student_id
    )

    task_one_id = task_one.id
    task_two_id = task_two.id
    db_session.flush()

    original_execute = db_session.execute

    def execute_with_resume_mock(statement, *args, **kwargs):
        if "FROM resumes" in str(statement):
            return mock_resume_lookup(
                resume_id, student_id, resume_url
            )
        return original_execute(statement, *args, **kwargs)

    with patch.object(
        db_session, "execute", side_effect=execute_with_resume_mock
    ):
        result = reactivate_resume_optimization_task(
            db_session,
            student_id,
            {
                "resume_id": str(resume_id),
                "file_url": resume_url,
                "version": 1,
            },
        )

    recovered_one = db_session.get(AgentTaskDB, task_one_id)
    recovered_two = db_session.get(AgentTaskDB, task_two_id)

    assert result["recovered_count"] == 2
    assert recovered_one.status == "ready"
    assert recovered_two.status == "ready"


def test_rejects_resume_belonging_to_another_student(
    db_session, workflow_id
):
    workflow = db_session.get(StudentWorkflowDB, workflow_id)
    student_id = workflow.student_id

    resume_id = uuid4()
    resume_url = "https://example.com/another-student-resume.pdf"

    mock_result = MagicMock()
    mock_result.mappings.return_value.first.return_value = None

    original_execute = db_session.execute

    def execute_with_resume_mock(statement, *args, **kwargs):
        if "FROM resumes" in str(statement):
            return mock_result
        return original_execute(statement, *args, **kwargs)

    with patch.object(
        db_session, "execute", side_effect=execute_with_resume_mock
    ):
        with pytest.raises(ValueError, match="Original resume not found"):
            reactivate_resume_optimization_task(
                db_session,
                student_id,
                {
                    "resume_id": str(resume_id),
                    "file_url": resume_url,
                    "version": 1,
                },
            )
