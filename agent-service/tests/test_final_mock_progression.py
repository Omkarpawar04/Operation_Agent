
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select

from db.models import AgentTaskDB, StudentWorkflowDB
from services.progression_service import process_task_progression


WORKFLOW_ID = UUID("5b2d7604-cfaf-4f69-b33c-16d50156a429")

def test_final_mock_needs_improvement_creates_blocked_reassessment(
    db_session,
):
    db = db_session

    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(StudentWorkflowDB.id == WORKFLOW_ID)
        .with_for_update()
    ).scalar_one()

    original_stage = workflow.current_stage
    original_task_ids = set(
        db.execute(
            select(AgentTaskDB.id).where(
                AgentTaskDB.workflow_id == workflow.id
            )
        ).scalars().all()
    )

    test_task = None
    created_task_ids = []

    try:
        workflow.current_stage = "final_mock"
        db.commit()

        test_task = AgentTaskDB(
            workflow_id=workflow.id,
            task_type="evaluate_final_mock",
            status="succeeded",
            progression_status="pending",
            input_data={
                "student_id": str(workflow.student_id)
            },
            result_data={
                "trainer_decision": "NEEDS_IMPROVEMENT",
                "trainer_id": "TEST-TRAINER-001",
                "session_id": "TEST-SESSION-001",
                "overall_score": 5.8,
                "trainer_notes": (
                    "Needs improvement in technical knowledge."
                ),
            },
        )

        db.add(test_task)
        db.commit()
        db.refresh(test_task)

        result = process_task_progression(db, test_task.id)

        print("\nPROGRESSION RESULT:", result)

        all_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == "evaluate_final_mock",
            )
        ).scalars().all()

        next_tasks = [
            task
            for task in all_tasks
            if task.id != test_task.id
            and task.id not in original_task_ids
        ]

        assert len(next_tasks) == 1

        next_task = next_tasks[0]
        created_task_ids.append(next_task.id)

        assert next_task.status == "blocked"
        assert next_task.input_data["booking_status"] == "pending"

        earliest = datetime.fromisoformat(
            next_task.input_data["earliest_schedule_at"]
        )
        latest = datetime.fromisoformat(
            next_task.input_data["latest_schedule_at"]
        )

        now = datetime.now(timezone.utc)

        earliest_days = (earliest - now).total_seconds() / 86400
        latest_days = (latest - now).total_seconds() / 86400

        assert 4.99 <= earliest_days <= 5.01
        assert 5.99 <= latest_days <= 6.01

        print("NEXT TASK STATUS:", next_task.status)
        print("BOOKING STATUS:", next_task.input_data["booking_status"])
        print("EARLIEST:", earliest)
        print("LATEST:", latest)

    finally:
        # Restore the original workflow stage.
        workflow.current_stage = original_stage

        # Delete only tasks created by this test.
        if test_task is not None:
            db.flush()

            created_tasks = db.execute(
                select(AgentTaskDB).where(
                    AgentTaskDB.workflow_id == workflow.id
                )
            ).scalars().all()

            for task in created_tasks:
                if (
                    task.id == test_task.id
                    or task.id not in original_task_ids
                ):
                    db.delete(task)

        db.commit()


def test_waiting_for_batch_does_not_schedule_retry(db_session):
    db = db_session

    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(StudentWorkflowDB.id == WORKFLOW_ID)
        .with_for_update()
    ).scalar_one()

    original_stage = workflow.current_stage
    test_task = None

    try:
        workflow.current_stage = "learning"
        db.commit()

        test_task = AgentTaskDB(
            workflow_id=workflow.id,
            task_type="check_learning_progress",
            status="succeeded",
            progression_status="pending",
            input_data={
                "student_id": str(workflow.student_id)
            },
            result_data={
                "status": "waiting_for_batch",
                "success": False,
                "task_type": "check_learning_progress",
                "student_id": str(workflow.student_id),
            },
        )

        db.add(test_task)
        db.commit()
        db.refresh(test_task)

        result = process_task_progression(db, test_task.id)

        db.refresh(test_task)

        print("\nPROGRESSION RESULT:", result)
        print("TASK STATUS:", test_task.status)
        print("PROGRESSION STATUS:", test_task.progression_status)

        assert test_task.status == "succeeded"
        assert test_task.progression_status == "waiting"
        assert test_task.progression_error is None

    finally:
        workflow.current_stage = original_stage

        if test_task is not None:
            db.delete(test_task)

        db.commit()