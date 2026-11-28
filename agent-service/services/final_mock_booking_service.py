
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import (
    AgentTaskDB,
    AgentExecutionLog,
    StudentWorkflowDB,
)


def confirm_final_mock_booking(
    db: Session,
    task_id: UUID,
    booking_id: str,
    trainer_id: str,
    scheduled_at: datetime,
    confirmed_by: str,
) -> dict:
    """
    Confirm a trainer booking and activate the blocked
    Final Mock reassessment task.

    This function assumes that the caller has already
    verified the booking with the booking system.
    """

    if not booking_id.strip():
        raise ValueError("Booking ID is required.")

    if not trainer_id.strip():
        raise ValueError("Trainer ID is required.")

    if not confirmed_by.strip():
        raise ValueError("Confirmation user is required.")

    if scheduled_at.tzinfo is None or scheduled_at.utcoffset() is None:
        raise ValueError("scheduled_at must include a timezone.")

    # Lock the task to prevent concurrent confirmations.
    task = db.execute(
        select(AgentTaskDB)
        .where(AgentTaskDB.id == task_id)
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        raise ValueError("Final Mock reassessment task not found.")

    if task.task_type != "evaluate_final_mock":
        raise ValueError("This is not a Final Mock task.")

    if task.status != "blocked":
        raise ValueError(
            f"Task must be blocked before booking confirmation. "
            f"Current status: {task.status}"
        )

    input_data = dict(task.input_data or {})

    if input_data.get("booking_status") != "pending":
        raise ValueError("Task does not have a pending booking.")

    # Lock and verify the associated workflow.
    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(StudentWorkflowDB.id == task.workflow_id)
        .with_for_update()
    ).scalar_one_or_none()

    if workflow is None:
        raise ValueError("Associated student workflow not found.")

    if workflow.current_stage != "final_mock":
        raise ValueError(
            "Student must be in the Final Mock stage."
        )

    # Validate the scheduling window created by progression_service.
    earliest_value = input_data.get("earliest_schedule_at")
    latest_value = input_data.get("latest_schedule_at")

    if not earliest_value or not latest_value:
        raise ValueError("Task scheduling window is missing.")

    earliest = datetime.fromisoformat(earliest_value)
    latest = datetime.fromisoformat(latest_value)

    if earliest.tzinfo is None or latest.tzinfo is None:
        raise ValueError("Scheduling window must include timezones.")

    scheduled_utc = scheduled_at.astimezone(timezone.utc)

    if not (
        earliest.astimezone(timezone.utc)
        <= scheduled_utc
        <= latest.astimezone(timezone.utc)
    ):
        raise ValueError(
            "Trainer booking is outside the permitted "
            "5–6 day scheduling window."
        )

    # Save booking information and activate the task.
    input_data.update({
        "booking_status": "confirmed",
        "booking_id": booking_id,
        "trainer_id": trainer_id,
        "scheduled_at": scheduled_at.isoformat(),
        "confirmed_by": confirmed_by,
        "booking_confirmed_at": datetime.now(
            timezone.utc
        ).isoformat(),
    })

    task.input_data = input_data
    task.status = "ready"
    task.next_retry_at = None

    # Add the execution log in the same transaction.
    db.add(
        AgentExecutionLog(
            task_id=task.id,
            action="final_mock_booking_confirmed",
            status="success",
            details=(
                f"Booking {booking_id} confirmed for trainer "
                f"{trainer_id}. Confirmed by {confirmed_by}."
            ),
        )
    )

    try:
        db.commit()
        db.refresh(task)

    except Exception:
        db.rollback()
        raise

    return {
        "status": "booking_confirmed",
        "task_id": str(task.id),
        "task_status": task.status,
        "booking_id": booking_id,
        "trainer_id": trainer_id,
        "scheduled_at": scheduled_at.isoformat(),
        "message": (
            "Final Mock booking confirmed. "
            "Reassessment task is ready for execution."
        ),
    }
