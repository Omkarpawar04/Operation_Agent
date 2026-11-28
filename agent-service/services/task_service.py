
from uuid import UUID

from sqlalchemy.orm import Session

from db.models import AgentTaskDB

from sqlalchemy import select

from datetime import datetime, timezone, timedelta

from db.models import AgentExecutionLog





def create_task(
    db: Session,
    workflow_id: UUID,
    task_type: str,
    input_data: dict | None = None,
    max_attempts: int = 3,
    deduplication_key: str | None = None,
    commit: bool = True,
) -> AgentTaskDB:

    active_statuses = [
        "pending",
        "ready",
        "running",
        "retry_wait",
        "blocked",
        "needs_human",
    ]

    query = select(AgentTaskDB).where(
        AgentTaskDB.workflow_id == workflow_id,
        AgentTaskDB.task_type == task_type,
        AgentTaskDB.status.in_(active_statuses),
    )

    if deduplication_key:
        query = query.where(
            AgentTaskDB.input_data["deduplication_key"].astext
            == deduplication_key
        )

    existing_task = db.execute(query).scalar_one_or_none()

    if existing_task:
        return existing_task

    task_input = dict(input_data or {})

    if deduplication_key:
        task_input["deduplication_key"] = deduplication_key

    task = AgentTaskDB(
        workflow_id=workflow_id,
        task_type=task_type,
        status="pending",
        attempt_count=0,
        max_attempts=max_attempts,
        input_data=task_input,
    )

    db.add(task)
    db.flush()

    if commit:
        db.commit()
        db.refresh(task)

    return task




def get_pending_tasks(
    db: Session,
    workflow_id: UUID
) -> list[AgentTaskDB]:

    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            AgentTaskDB.status == "pending"
        )
        .order_by(AgentTaskDB.created_at.asc())
    )

    return list(db.execute(statement).scalars().all())


def update_task_status(
    db: Session,
    task_id: UUID,
    new_status: str
) -> AgentTaskDB:

    task = db.get(AgentTaskDB, task_id)

    if task is None:
        raise ValueError("Task not found")

    task.status = new_status

    db.commit()
    db.refresh(task)

    return task



def handle_task_failure(
    db: Session,
    task_id: UUID,
    error_message: str,
    retry_delay_minutes: int = 5
) -> AgentTaskDB:

    task = (
        db.query(AgentTaskDB)
        .filter(AgentTaskDB.id == task_id)
        .with_for_update()
        .first()
    )

    if task is None:
        raise ValueError("Task not found")

    # Prevent duplicate failure handling.
    if task.status != "running":
        raise ValueError(
            f"Cannot handle failure for task with status '{task.status}'. "
            "Task must be running."
        )

    task.attempt_count += 1
    task.error_message = error_message

    task.claimed_at = None
    task.heartbeat_at = None
    task.lease_expires_at = None

    if task.attempt_count < task.max_attempts:
        task.status = "retry_wait"
        task.next_retry_at = (
            datetime.now(timezone.utc)
            + timedelta(minutes=retry_delay_minutes)
        )
    else:
        task.status = "needs_human"
        task.next_retry_at = None

    db.commit()
    db.refresh(task)

    return task



def log_task_execution(
    db: Session,
    task_id: UUID,
    action: str,
    status: str,
    details: str | None = None
) -> AgentExecutionLog:

    log = AgentExecutionLog(
        task_id=task_id,
        action=action,
        status=status,
        details=details
    )

    db.add(log)
    db.commit()
    db.refresh(log)

    return log



def get_retryable_tasks(
    db: Session,
    workflow_id: UUID
) -> list[AgentTaskDB]:

    current_time = datetime.now(timezone.utc)

    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            AgentTaskDB.status == "retry_wait",
            AgentTaskDB.next_retry_at <= current_time
        )
        .order_by(AgentTaskDB.next_retry_at.asc())
    )

    return list(db.execute(statement).scalars().all())



def complete_task(
    db: Session,
    task_id: UUID,
    result_data: dict | None = None
) -> AgentTaskDB:

    task = db.get(AgentTaskDB, task_id)

    if task is None:
        raise ValueError("Task not found")

    task.status = "succeeded"
    task.result_data = result_data
    task.error_message = None
    task.next_retry_at = None

    db.commit()
    db.refresh(task)

    # Record successful execution
    log_task_execution(
        db=db,
        task_id=task.id,
        action="task_completed",
        status="succeeded",
        details="Task completed successfully"
    )

    return task



def reactivate_waiting_placement_task(
    db: Session,
    workflow_id: UUID,
    updated_profile: dict
) -> AgentTaskDB:

    task = db.execute(
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            AgentTaskDB.task_type == "start_placement_process",
            AgentTaskDB.status == "succeeded",
            AgentTaskDB.progression_status == "waiting",
        )
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        raise ValueError("Waiting placement task not found")

    task.input_data = {
        **(task.input_data or {}),
        "student_profile": updated_profile,
    }

    task.progression_status = "pending"
    task.progression_error = None
    task.status = "ready"
    task.next_retry_at = None

    db.commit()
    db.refresh(task)

    return task
