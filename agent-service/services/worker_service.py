
from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import AgentTaskDB, AgentExecutionLog

from agent.task_executor import execute_task

from services.task_service import handle_task_failure, log_task_execution

from datetime import datetime, timezone
from sqlalchemy import or_, and_


def claim_next_task(
    db: Session,
    workflow_id
) -> AgentTaskDB | None:

    current_time = datetime.now(timezone.utc)

    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            or_(
                AgentTaskDB.status == "pending",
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
        return None

    task.status = "running"

    log = AgentExecutionLog(
        task_id=task.id,
        action="task_claimed",
        status="running",
        details="Worker claimed a pending or retryable task"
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

    try:
        result = execute_task(
            task_type=task.task_type,
            input_data=task.input_data
        )

        task.status = "succeeded"
        task.result_data = result
        task.error_message = None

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

