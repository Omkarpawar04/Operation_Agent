from sqlalchemy import select

from db.models import AgentTaskDB, StudentWorkflowDB
from services.job_application_service import (
    create_job_application_pipeline_tasks,
)

from sqlalchemy.orm import sessionmaker

from db.models import AgentTaskDB, StudentWorkflowDB
from services import background_worker

from services.workflow_service import advance_persisted_workflow
from workflow.stages import StudentStage


def test_placed_student_does_not_get_new_application_tasks(
    db_session,
    workflow_id,
):
    workflow = db_session.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.id == workflow_id
        )
    ).scalar_one()

    workflow.status = "placed"
    db_session.flush()

    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-PLACED-001",
            "eligible": True,
            "match_score": 95,
            "job_details": {
                "job_id": "JOB-PLACED-001",
                "title": "Python Developer",
            },
        }
    ]

    result = create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow_id,
        student_profile=student_profile,
        matching_jobs=matching_jobs,
    )

    assert result == []

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow_id,
            AgentTaskDB.task_type.in_([
                "optimize_resume_for_job",
                "submit_job_application",
            ]),
        )
    ).scalars().all()

    assert tasks == []


def test_placing_student_does_not_modify_existing_task_statuses(
    db_session,
    workflow_id,
):
    workflow = db_session.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.id == workflow_id
        )
    ).scalar_one()

    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-EXISTING-001",
            "eligible": True,
            "match_score": 95,
            "job_details": {
                "job_id": "JOB-EXISTING-001",
                "title": "Python Developer",
            },
        }
    ]

    result = create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow_id,
        student_profile=student_profile,
        matching_jobs=matching_jobs,
    )

    assert len(result) == 1

    resume_task_id = result[0]["resume_task_id"]
    application_task_id = result[0]["application_task_id"]

    resume_task = db_session.get(AgentTaskDB, resume_task_id)
    application_task = db_session.get(AgentTaskDB, application_task_id)

    # Simulate an application task already in progress.
    application_task.status = "running"

    original_statuses = {
        str(resume_task.id): resume_task.status,
        str(application_task.id): application_task.status,
    }

    # Mark the student as placed.
    workflow.status = "placed"
    db_session.flush()

    # Existing task statuses must remain unchanged.
    db_session.expire_all()

    resume_task = db_session.get(AgentTaskDB, resume_task_id)
    application_task = db_session.get(AgentTaskDB, application_task_id)

    assert resume_task.status == original_statuses[str(resume_task_id)]
    assert application_task.status == original_statuses[str(application_task_id)]


def test_worker_processes_existing_task_for_placed_student(
    db_session,
    workflow_id,
    monkeypatch,
):
    workflow = db_session.get(StudentWorkflowDB, workflow_id)

    workflow.status = "placed"

    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="test_existing_task",
        status="ready",
        input_data={},
    )

    db_session.add(task)
    db_session.flush()

    task_id = task.id

    # Use the same test transaction for the worker's session.
    test_session_factory = sessionmaker(
        bind=db_session.connection(),
        join_transaction_mode="create_savepoint",
    )

    monkeypatch.setattr(
        background_worker,
        "SessionLocal",
        test_session_factory,
    )

    monkeypatch.setattr(
        background_worker,
        "process_pending_events",
        lambda: None,
    )

    monkeypatch.setattr(
        background_worker,
        "process_pending_progressions",
        lambda *args, **kwargs: None,
    )

    monkeypatch.setattr(
    background_worker,
    "get_workflows_with_tasks",
    lambda db: [workflow_id],
    )

    executed_tasks = []

    def fake_execute_claimed_task(db, task):
        executed_tasks.append(task.id)

        task.status = "succeeded"
        db.commit()

        return {"status": "succeeded"}

    monkeypatch.setattr(
        background_worker,
        "execute_claimed_task",
        fake_execute_claimed_task,
    )

    background_worker.run_worker_once()

    assert task_id in executed_tasks

def test_advance_to_placed_updates_stage_and_status(
    db_session,
    workflow_id,
):
    workflow = advance_persisted_workflow(
        db=db_session,
        workflow_id=workflow_id,
        next_stage=StudentStage.PLACED,
    )

    assert workflow.current_stage == "placed"
    assert workflow.status == "placed"
