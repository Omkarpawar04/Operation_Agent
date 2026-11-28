import threading

from database import SessionLocal

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import AgentTaskDB, AgentExecutionLog

from agent.task_executor import execute_task

from services.task_service import handle_task_failure, log_task_execution

from datetime import datetime, timezone, timedelta
from sqlalchemy import or_, and_
from services.dependency_service import promote_ready_tasks


def claim_next_task(
    db: Session,
    workflow_id
) -> AgentTaskDB | None:

    current_time = datetime.now(timezone.utc)

    # 1. Promote pending tasks whose dependencies have succeeded.
    promote_ready_tasks(
        db=db,
        workflow_id=workflow_id
    )

    # 2. Select only READY tasks or tasks whose retry time has arrived.
    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            or_(
                AgentTaskDB.status == "ready",
                and_(
                    AgentTaskDB.status == "retry_wait",
                    AgentTaskDB.next_retry_at <= current_time
                )
            )
        )
        .order_by(AgentTaskDB.created_at.asc())
        .limit(1)
        .with_for_update(skip_locked=True)
    )

    task = db.execute(statement).scalar_one_or_none()

    if task is None:
        db.commit()
        return None

    # 3. Claim the task.
    task.status = "running"

    task.claimed_at = current_time
    task.heartbeat_at = current_time
    task.lease_expires_at = current_time + timedelta(minutes=5)

    log = AgentExecutionLog(
        task_id=task.id,
        action="task_claimed",
        status="running",
        details="Worker claimed a ready or retryable task"
    )

    db.add(log)
    db.commit()
    db.refresh(task)

    return task





def execute_claimed_task(db: Session, task: AgentTaskDB) -> dict:

    if task is None:
        raise ValueError("Task does not exist")

    if task.status != "running":
        raise ValueError(
            f"Task must be running before execution. Current status: {task.status}"
        )

    stop_event = threading.Event()

    heartbeat_thread = threading.Thread(
        target=run_heartbeat,
        args=(task.id, stop_event),
        daemon=True
    )

    heartbeat_thread.start()

    try:
        result = execute_task(
            task_type=task.task_type,
            input_data=task.input_data,
            db=db
        )

        task.status = "succeeded"
        task.result_data = result
        task.error_message = None

        # Clear lease after successful execution.
        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        log = AgentExecutionLog(
            task_id=task.id,
            action="task_completed",
            status="succeeded",
            details="Task executed successfully"
        )

        db.add(log)
        db.commit()
        db.refresh(task)

        return {
            "task_id": str(task.id),
            "task_type": task.task_type,
            "status": task.status,
            "result": task.result_data
        }

    except Exception as error:
        db.rollback()

        updated_task = handle_task_failure(
            db=db,
            task_id=task.id,
            error_message=str(error),
            retry_delay_minutes=5
        )

        log_task_execution(
            db=db,
            task_id=updated_task.id,
            action="task_execution_failed",
            status=updated_task.status,
            details=str(error)
        )

        return {
            "task_id": str(updated_task.id),
            "status": updated_task.status,
            "attempt_count": updated_task.attempt_count,
            "error": str(error)
        }

    finally:
        # Stop heartbeat regardless of success or failure.
        stop_event.set()
        heartbeat_thread.join(timeout=5)

def renew_task_lease(
    db: Session,
    task_id
) -> bool:
    """
    Extend the lease of a currently running task.
    """

    current_time = datetime.now(timezone.utc)

    task = db.execute(
        select(AgentTaskDB)
        .where(
            AgentTaskDB.id == task_id,
            AgentTaskDB.status == "running"
        )
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        return False

    task.heartbeat_at = current_time
    task.lease_expires_at = current_time + timedelta(minutes=5)

    db.commit()

    return True

def run_heartbeat(task_id, stop_event):
    """
    Periodically renew a running task's lease.
    Uses a separate database session.
    """

    while not stop_event.wait(60):
        db = SessionLocal()

        try:
            renewed = renew_task_lease(
                db=db,
                task_id=task_id
            )

            if not renewed:
                # Task is no longer running.
                break

        except Exception as error:
            db.rollback()
            print(f"Heartbeat failed for task {task_id}: {error}")

        finally:
            db.close()