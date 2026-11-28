
from uuid import uuid4

import pytest
from sqlalchemy import select, text

from db.models import AgentTaskDB, StudentWorkflowDB
from services.task_service import reactivate_waiting_placement_task


@pytest.fixture
def waiting_placement_task(db_session):
    db = db_session

    student_id = uuid4()
    workflow_id = uuid4()
    task_id = uuid4()

    try:
        db.execute(
            text("""
                INSERT INTO students (id, batch_id)
                VALUES (:student_id, NULL)
            """),
            {"student_id": student_id},
        )

        workflow = StudentWorkflowDB(
            id=workflow_id,
            student_id=student_id,
            current_stage="job_ready",
            status="active",
        )

        task = AgentTaskDB(
            id=task_id,
            workflow_id=workflow_id,
            task_type="start_placement_process",
            status="succeeded",
            progression_status="waiting",
            input_data={
                "student_id": str(student_id),
                "student_profile": {"skills": ["Python"]},
            },
            result_data={
                "status": "waiting_for_data",
                "placement_status": "profile_incomplete",
            },
        )

        db.add(workflow)
        db.flush()
        db.add(task)
        db.commit()

        yield {
            "workflow_id": workflow_id,
            "task_id": task_id,
        }

    finally:
        db.rollback()

        db.execute(
            text("DELETE FROM agent_tasks WHERE workflow_id = :id"),
            {"id": workflow_id},
        )

        db.execute(
            text("DELETE FROM agent_student_workflows WHERE id = :id"),
            {"id": workflow_id},
        )

        db.execute(
            text("DELETE FROM students WHERE id = :id"),
            {"id": student_id},
        )

        db.commit()


def test_waiting_placement_task_is_reactivated(
    db_session,
    waiting_placement_task,
):
    data = waiting_placement_task

    updated_profile = {
        "skills": ["Python", "SQL"],
        "technical_knowledge": ["Django"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "5 LPA",
        "resume": {"resume_id": "RES-101"},
    }

    task = reactivate_waiting_placement_task(
        db=db_session,
        workflow_id=data["workflow_id"],
        updated_profile=updated_profile,
    )

    assert task.id == data["task_id"]
    assert task.status == "ready"
    assert task.progression_status == "pending"
    assert task.input_data["student_profile"] == updated_profile

    print("\nPLACEMENT TASK REACTIVATED:", task.id)


def test_reactivation_does_not_create_duplicate_task(
    db_session,
    waiting_placement_task,
):
    data = waiting_placement_task

    updated_profile = {
        "skills": ["Python", "SQL"],
        "technical_knowledge": ["Django"],
        "education": "MCA",
        "preferred_job_location": "Pune",
        "expected_salary": "5 LPA",
        "resume": {"resume_id": "RES-101"},
    }

    task = reactivate_waiting_placement_task(
        db=db_session,
        workflow_id=data["workflow_id"],
        updated_profile=updated_profile,
    )

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == data["workflow_id"],
            AgentTaskDB.task_type == "start_placement_process",
        )
    ).scalars().all()

    assert len(tasks) == 1
    assert tasks[0].id == task.id

    print("\nPLACEMENT TASK COUNT:", len(tasks))


def test_reactivation_fails_when_no_waiting_task_exists(
    db_session,
    waiting_placement_task,
):
    data = waiting_placement_task

    task = db_session.get(AgentTaskDB, data["task_id"])
    task.progression_status = "processed"
    db_session.commit()

    with pytest.raises(
        ValueError,
        match="Waiting placement task not found",
    ):
        reactivate_waiting_placement_task(
            db=db_session,
            workflow_id=data["workflow_id"],
            updated_profile={"skills": ["Python"]},
        )

    print("\nNON-WAITING TASK CORRECTLY REJECTED")
