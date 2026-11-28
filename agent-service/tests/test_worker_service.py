from uuid import uuid4
import pytest
from sqlalchemy import insert, select

from services.task_service import handle_task_failure

from db.models import AgentTaskDB
from db.base import students_table
from db.models import (
    StudentWorkflowDB,
    AgentTaskDB,
    AgentTaskDependencyDB
)

from services.dependency_service import add_task_dependency
from services.worker_service import (claim_next_task,renew_task_lease,execute_claimed_task,)
from datetime import datetime, timezone, timedelta


def test_worker_claims_independent_pending_task(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="pending"
    )

    db_session.add(task)
    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is not None
    assert claimed_task.id == task.id
    assert claimed_task.status == "running"

    # Verify lease timestamps.
    assert claimed_task.claimed_at is not None
    assert claimed_task.heartbeat_at is not None
    assert claimed_task.lease_expires_at is not None

    # Verify the initial lease duration is approximately 5 minutes.
    lease_duration = (
        claimed_task.lease_expires_at - claimed_task.claimed_at
    )

    assert timedelta(minutes=4, seconds=59) <= lease_duration
    assert lease_duration <= timedelta(minutes=5, seconds=1)



def test_worker_does_not_claim_task_with_pending_dependency(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    prerequisite = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="pending"
    )

    dependent_task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="start_communication_assessment",
        status="pending"
    )

    db_session.add_all([prerequisite, dependent_task])
    db_session.flush()

    add_task_dependency(
        db_session,
        dependent_task.id,
        prerequisite.id
    )

    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is not None
    assert claimed_task.id == prerequisite.id
    assert claimed_task.status == "running"

    dependent = db_session.get(
        AgentTaskDB,
        dependent_task.id
    )

    assert dependent.status == "pending"


def test_worker_processes_independent_task_while_other_waits(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    prerequisite = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="prerequisite_task",
        status="pending"
    )

    dependent_task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="dependent_task",
        status="pending"
    )

    independent_task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="independent_task",
        status="pending"
    )

    db_session.add_all([
        prerequisite,
        dependent_task,
        independent_task
    ])
    db_session.flush()

    add_task_dependency(
        db_session,
        dependent_task.id,
        prerequisite.id
    )

    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is not None
    assert claimed_task.id == prerequisite.id

    # Finish the prerequisite to make the dependent task eligible.
    claimed_task.status = "succeeded"
    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is not None
    assert claimed_task.id == dependent_task.id

    independent = db_session.get(
        AgentTaskDB,
        independent_task.id
    )

    assert independent.status == "ready"



def test_worker_claims_task_after_retry_time(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="retry_task",
        status="retry_wait",
        next_retry_at=datetime.now(timezone.utc) - timedelta(minutes=1)
    )

    db_session.add(task)
    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is not None
    assert claimed_task.id == task.id
    assert claimed_task.status == "running"



def test_worker_does_not_claim_task_before_retry_time(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="future_retry_task",
        status="retry_wait",
        next_retry_at=datetime.now(timezone.utc) + timedelta(minutes=5)
    )

    db_session.add(task)
    db_session.commit()

    claimed_task = claim_next_task(
        db=db_session,
        workflow_id=workflow.id
    )

    assert claimed_task is None

    unchanged_task = db_session.get(AgentTaskDB, task.id)

    assert unchanged_task.status == "retry_wait"


def test_worker_renews_running_task_lease(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="running",
        claimed_at=datetime.now(timezone.utc),
        heartbeat_at=datetime.now(timezone.utc),
        lease_expires_at=datetime.now(timezone.utc) + timedelta(minutes=5)
    )

    db_session.add(task)
    db_session.commit()

    old_heartbeat = task.heartbeat_at

    result = renew_task_lease(
        db=db_session,
        task_id=task.id
    )

    db_session.refresh(task)

    assert result is True
    assert task.heartbeat_at >= old_heartbeat
    assert task.lease_expires_at is not None
    assert task.lease_expires_at > old_heartbeat


def test_worker_moves_failed_task_to_retry_wait(
    db_session,
    monkeypatch,
):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="running",
        attempt_count=0,
        max_attempts=3,
    )

    db_session.add(task)
    db_session.commit()

    def mock_execute_task(*args, **kwargs):
        raise RuntimeError("Simulated execution failure")

    monkeypatch.setattr(
        "services.worker_service.execute_task",
        mock_execute_task,
    )

    result = execute_claimed_task(
        db=db_session,
        task=task,
    )

    db_session.refresh(task)

    assert result["status"] == "retry_wait"
    assert task.status == "retry_wait"
    assert task.attempt_count == 1
    assert task.error_message == "Simulated execution failure"
    assert task.next_retry_at is not None

    assert task.claimed_at is None
    assert task.heartbeat_at is None
    assert task.lease_expires_at is None

def test_worker_moves_task_to_needs_human_after_max_attempts(
    db_session,
    monkeypatch,
):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="running",
        attempt_count=2,
        max_attempts=3,
    )

    db_session.add(task)
    db_session.commit()

    def mock_execute_task(*args, **kwargs):
        raise RuntimeError("Repeated execution failure")

    monkeypatch.setattr(
        "services.worker_service.execute_task",
        mock_execute_task,
    )

    result = execute_claimed_task(
        db=db_session,
        task=task,
    )

    db_session.refresh(task)

    assert result["status"] == "needs_human"
    assert task.status == "needs_human"
    assert task.attempt_count == 3
    assert task.next_retry_at is None
    assert task.error_message == "Repeated execution failure"


def test_failure_handler_rejects_task_not_running(db_session, workflow_id):
    from services.task_service import handle_task_failure
    from db.models import AgentTaskDB

    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="test_failure_handling",
        status="needs_human",
        attempt_count=3,
        max_attempts=3,
    )

    db_session.add(task)
    db_session.commit()
    db_session.refresh(task)

    with pytest.raises(ValueError, match="must be running"):
        handle_task_failure(
            db=db_session,
            task_id=task.id,
            error_message="Repeated failure",
        )

    db_session.refresh(task)

    assert task.status == "needs_human"
    assert task.attempt_count == 3
