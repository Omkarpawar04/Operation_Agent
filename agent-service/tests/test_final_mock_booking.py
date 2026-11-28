
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import text

from db.models import AgentTaskDB, StudentWorkflowDB
from services.final_mock_booking_service import (
    confirm_final_mock_booking,
)
from services.worker_service import (
    claim_next_task,
    execute_claimed_task,
)


@pytest.fixture
def blocked_final_mock_task(db_session):
    db = db_session

    student_id = uuid4()
    workflow_id = uuid4()
    task_id = uuid4()

    earliest = datetime.now(timezone.utc) + timedelta(days=5)
    latest = datetime.now(timezone.utc) + timedelta(days=6)

    try:
        # Create an isolated student in the existing students table.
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
            current_stage="final_mock",
            status="active",
        )

        task = AgentTaskDB(
            id=task_id,
            workflow_id=workflow_id,
            task_type="evaluate_final_mock",
            status="blocked",
            progression_status="pending",
            input_data={
                "student_id": str(student_id),
                "booking_status": "pending",
                "assessment_attempt_number": 2,
                "earliest_schedule_at": earliest.isoformat(),
                "latest_schedule_at": latest.isoformat(),
            },
        )

        db.add(workflow)
        db.flush()
        db.add(task)
        db.commit()

        yield {
            "task_id": task_id,
            "workflow_id": workflow_id,
            "student_id": student_id,
            "scheduled_at": earliest + (latest - earliest) / 2,
        }

    finally:
        # Delete only records created by this fixture.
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


def test_valid_booking_changes_blocked_task_to_ready(
    db_session,
    blocked_final_mock_task,
):
    data = blocked_final_mock_task

    result = confirm_final_mock_booking(
        db=db_session,
        task_id=data["task_id"],
        booking_id="TEST-BOOKING-001",
        trainer_id="TEST-TRAINER-001",
        scheduled_at=data["scheduled_at"],
        confirmed_by="TEST-OPS-001",
    )

    task = db_session.get(AgentTaskDB, data["task_id"])

    assert result["status"] == "booking_confirmed"
    assert task.status == "ready"
    assert task.input_data["booking_status"] == "confirmed"
    assert task.input_data["booking_id"] == "TEST-BOOKING-001"
    assert task.input_data["trainer_id"] == "TEST-TRAINER-001"

    print("\nVALID BOOKING RESULT:", result)


def test_booking_outside_window_is_rejected(
    db_session,
    blocked_final_mock_task,
):
    data = blocked_final_mock_task

    invalid_date = data["scheduled_at"] + timedelta(days=3)

    with pytest.raises(ValueError, match="outside the permitted"):
        confirm_final_mock_booking(
            db=db_session,
            task_id=data["task_id"],
            booking_id="TEST-BOOKING-002",
            trainer_id="TEST-TRAINER-001",
            scheduled_at=invalid_date,
            confirmed_by="TEST-OPS-001",
        )

    task = db_session.get(AgentTaskDB, data["task_id"])

    assert task.status == "blocked"
    assert task.input_data["booking_status"] == "pending"

    print("\nINVALID BOOKING CORRECTLY REJECTED")


def test_duplicate_booking_confirmation_is_rejected(
    db_session,
    blocked_final_mock_task,
):
    data = blocked_final_mock_task

    arguments = {
        "db": db_session,
        "task_id": data["task_id"],
        "booking_id": "TEST-BOOKING-003",
        "trainer_id": "TEST-TRAINER-001",
        "scheduled_at": data["scheduled_at"],
        "confirmed_by": "TEST-OPS-001",
    }

    confirm_final_mock_booking(**arguments)

    with pytest.raises(ValueError, match="must be blocked"):
        confirm_final_mock_booking(**arguments)

    task = db_session.get(AgentTaskDB, data["task_id"])

    assert task.status == "ready"
    assert task.input_data["booking_id"] == "TEST-BOOKING-003"

    print("\nDUPLICATE CONFIRMATION CORRECTLY REJECTED")



def test_confirmed_booking_is_picked_up_by_worker(
    db_session,
    blocked_final_mock_task,
    monkeypatch,
):
    data = blocked_final_mock_task

    # Confirm the trainer booking.
    confirm_final_mock_booking(
        db=db_session,
        task_id=data["task_id"],
        booking_id="TEST-WORKER-BOOKING",
        trainer_id="TEST-TRAINER-001",
        scheduled_at=data["scheduled_at"],
        confirmed_by="TEST-OPS-001",
    )

    # Prevent the heartbeat thread from opening an application DB session.
    monkeypatch.setattr(
        "services.worker_service.run_heartbeat",
        lambda task_id, stop_event: None,
    )

    # Worker claims the newly ready task.
    task = claim_next_task(
        db=db_session,
        workflow_id=data["workflow_id"],
    )

    assert task is not None
    assert task.id == data["task_id"]
    assert task.status == "running"

    # Execute the claimed task.
    execute_claimed_task(
        db=db_session,
        task=task,
    )

    db_session.refresh(task)

    assert task.status == "succeeded"
    assert task.result_data["status"] == "waiting_for_assessment"
    assert task.progression_status == "waiting"

    print("\nWORKER CLAIMED:", task.id)
    print("TASK STATUS:", task.status)
    print("RESULT:", task.result_data)
    print("PROGRESSION:", task.progression_status)
