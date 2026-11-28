
from uuid import UUID
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import AgentTaskDB, AgentExecutionLog
from services.dependency_service import promote_ready_tasks


def _get_task_for_resolution(
    db: Session,
    task_id: UUID,
) -> AgentTaskDB:
    task = db.execute(
        select(AgentTaskDB)
        .where(AgentTaskDB.id == task_id)
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        raise ValueError("Task not found")

    if task.status != "needs_human":
        raise ValueError(
            f"Only tasks with status 'needs_human' can be resolved. "
            f"Current status: {task.status}"
        )

    return task


def _record_resolution(
    db: Session,
    task: AgentTaskDB,
    action: str,
    status: str,
    notes: str,
    resolved_by: str | None,
) -> None:
    details = f"Resolution notes: {notes}"

    if resolved_by:
        details += f" | Resolved by: {resolved_by}"

    db.add(
        AgentExecutionLog(
            task_id=task.id,
            action=action,
            status=status,
            details=details,
        )
    )


def resolve_task_for_retry(
    db: Session,
    task_id: UUID,
    resolution_notes: str,
    updated_input_data: dict | None = None,
    resolved_by: str | None = None,
) -> AgentTaskDB:
    """
    Resolve a task by allowing the worker to execute it again.

    Human corrections can be supplied through updated_input_data.
    The retry counter is reset because a new human-approved retry
    cycle is beginning.
    """

    if not resolution_notes or not resolution_notes.strip():
        raise ValueError("Resolution notes are required")

    if updated_input_data is not None and not isinstance(
        updated_input_data, dict
    ):
        raise ValueError("updated_input_data must be a dictionary")

    try:
        task = _get_task_for_resolution(db, task_id)

        # Preserve existing task input and apply human corrections.
        task.input_data = {
            **(task.input_data or {}),
            **(updated_input_data or {}),
        }

        task.status = "pending"
        task.attempt_count = 0
        task.next_retry_at = None
        task.error_message = None

        # Clear any stale worker lease.
        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        db.flush()

        # Re-evaluate dependencies before making the task claimable.
        promote_ready_tasks(
            db=db,
            workflow_id=task.workflow_id,
        )

        db.flush()

        _record_resolution(
            db=db,
            task=task,
            action="human_retry_approved",
            status=task.status,
            notes=resolution_notes.strip(),
            resolved_by=resolved_by,
        )

        db.commit()
        db.refresh(task)

        return task

    except Exception:
        db.rollback()
        raise


def resolve_task_as_completed(
    db: Session,
    task_id: UUID,
    result_data: dict,
    resolution_notes: str,
    resolved_by: str | None = None,
) -> AgentTaskDB:
    """
    Mark a task successful after a human verifies its result.

    For resume optimization tasks, the verified resume result is
    transferred to dependent application tasks before dependencies
    are promoted.
    """

    if not isinstance(result_data, dict) or not result_data:
        raise ValueError("A non-empty result_data dictionary is required")

    if not resolution_notes or not resolution_notes.strip():
        raise ValueError("Resolution notes are required")

    try:
        task = _get_task_for_resolution(db, task_id)

        task.result_data = result_data
        task.status = "succeeded"
        task.error_message = None
        task.next_retry_at = None

        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        db.flush()

        # Reuse the worker's existing resume handoff logic.
        if task.task_type == "optimize_resume_for_job":
            from services.worker_service import (
                transfer_resume_result_to_application_tasks,
            )

            transfer_resume_result_to_application_tasks(
                db=db,
                resume_task=task,
            )

        # A successful prerequisite may unblock dependent tasks.
        promote_ready_tasks(
            db=db,
            workflow_id=task.workflow_id,
        )

        db.flush()

        _record_resolution(
            db=db,
            task=task,
            action="human_completion_verified",
            status="succeeded",
            notes=resolution_notes.strip(),
            resolved_by=resolved_by,
        )

        db.commit()
        db.refresh(task)

        return task

    except Exception:
        db.rollback()
        raise
