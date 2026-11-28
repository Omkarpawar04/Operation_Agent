
from services.task_service import reactivate_waiting_placement_task
from services.worker_service import claim_next_task, execute_claimed_task
from test_placement_task_reactivation import waiting_placement_task

def test_worker_revalidates_updated_placement_profile(
    db_session,
    waiting_placement_task,
    monkeypatch,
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

    # Reactivate the existing waiting task.
    reactivate_waiting_placement_task(
        db=db_session,
        workflow_id=data["workflow_id"],
        updated_profile=updated_profile,
    )

    # Avoid starting the real heartbeat thread.
    monkeypatch.setattr(
        "services.worker_service.run_heartbeat",
        lambda task_id, stop_event: None,
    )

    # Worker claims the reactivated task.
    task = claim_next_task(
        db=db_session,
        workflow_id=data["workflow_id"],
    )

    assert task is not None
    assert task.status == "running"

    # Execute and process progression.
    execute_claimed_task(db=db_session, task=task)

    db_session.refresh(task)

    assert task.status == "succeeded"
    assert task.result_data["is_complete"] is True
    assert task.result_data["status"] == "eligible"
    assert task.progression_status == "processed"

    # Verify that job-fetching work has been queued.
    from sqlalchemy import select
    from db.models import AgentTaskDB

    next_task = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == data["workflow_id"],
            AgentTaskDB.task_type == "fetch_matching_jobs",
        )
    ).scalar_one_or_none()

    assert next_task is not None
    assert next_task.status == "pending"
