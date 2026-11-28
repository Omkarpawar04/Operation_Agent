
import pytest

from db.models import AgentTaskDB

from services.dependency_service import (
    add_task_dependency,
    promote_ready_tasks,
)

from services.human_intervention_service import (
    resolve_task_for_retry,
    resolve_task_as_completed,
)


def test_human_can_resolve_task_for_retry(db_session, workflow_id):
    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="check_learning_progress",
        status="needs_human",
        attempt_count=3,
        max_attempts=3,
        input_data={"student_id": "STU-1001"},
        error_message="Invalid assessment configuration",
    )

    db_session.add(task)
    db_session.commit()

    resolved_task = resolve_task_for_retry(
        db=db_session,
        task_id=task.id,
        resolution_notes="Corrected assessment configuration",
        updated_input_data={"assessment_version": "v2"},
        resolved_by="admin",
    )

    assert resolved_task.status == "ready"
    assert resolved_task.attempt_count == 0
    assert resolved_task.error_message is None
    assert resolved_task.next_retry_at is None

    assert resolved_task.input_data["student_id"] == "STU-1001"
    assert resolved_task.input_data["assessment_version"] == "v2"


def test_human_completion_unblocks_dependent_task(
    db_session,
    workflow_id,
):
    prerequisite = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="optimize_resume_for_job",
        status="needs_human",
        attempt_count=3,
        max_attempts=3,
    )

    dependent = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="submit_job_application",
        status="pending",
        input_data={"job_id": "JOB-101"},
    )

    db_session.add_all([prerequisite, dependent])
    db_session.flush()

    add_task_dependency(
        db_session,
        dependent.id,
        prerequisite.id,
    )

    promote_ready_tasks(db_session, workflow_id)
    db_session.commit()

    assert dependent.status == "blocked"

    result_data = {
        "resume_id": "db-resume-101",
        "pdf_url": "https://example.com/resume.pdf",
        "resume_version": 2,
    }

    resolved_task = resolve_task_as_completed(
        db=db_session,
        task_id=prerequisite.id,
        result_data=result_data,
        resolution_notes="Verified the corrected resume",
        resolved_by="admin",
    )

    db_session.refresh(dependent)

    assert resolved_task.status == "succeeded"
    assert resolved_task.result_data == result_data

    assert dependent.status == "ready"
    assert dependent.input_data["resume_id"] == "db-resume-101"
    assert dependent.input_data["generated_resume_url"] == (
        "https://example.com/resume.pdf"
    )
    assert dependent.input_data["resume_version"] == 2


def test_human_retry_preserves_existing_input_data(
    db_session,
    workflow_id,
):
    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="check_learning_progress",
        status="needs_human",
        attempt_count=3,
        max_attempts=3,
        input_data={
            "student_id": "STU-1001",
            "existing_setting": True,
        },
    )

    db_session.add(task)
    db_session.commit()

    resolved_task = resolve_task_for_retry(
        db=db_session,
        task_id=task.id,
        resolution_notes="Updated missing configuration",
        updated_input_data={"new_setting": "corrected"},
    )

    assert resolved_task.input_data == {
        "student_id": "STU-1001",
        "existing_setting": True,
        "new_setting": "corrected",
    }


def test_cannot_resolve_task_that_does_not_need_human(
    db_session,
    workflow_id,
):
    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="check_learning_progress",
        status="pending",
    )

    db_session.add(task)
    db_session.commit()

    with pytest.raises(ValueError, match="Only tasks"):
        resolve_task_for_retry(
            db=db_session,
            task_id=task.id,
            resolution_notes="Trying to resolve a pending task",
        )


def test_human_resolution_requires_notes(
    db_session,
    workflow_id,
):
    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="check_learning_progress",
        status="needs_human",
    )

    db_session.add(task)
    db_session.commit()

    with pytest.raises(ValueError, match="Resolution notes"):
        resolve_task_for_retry(
            db=db_session,
            task_id=task.id,
            resolution_notes=" ",
        )
