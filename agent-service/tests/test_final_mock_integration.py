
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

import main
from db.models import (
    AgentTaskDB,
    AssessmentAttemptDB,
    StudentWorkflowDB,
)
from services.progression_service import process_task_progression


WORKFLOW_ID = UUID("5b2d7604-cfaf-4f69-b33c-16d50156a429")


@pytest.mark.parametrize(
    ("decision", "score", "expected_stage", "expected_task"),
    [
        ("SUCCESS", 8.2, "job_ready", "start_placement_process"),
        ("NEEDS_IMPROVEMENT", 5.8, "final_mock", "evaluate_final_mock"),
    ],
)
def test_final_mock_callback_to_progression(
    db_session,
    monkeypatch,
    decision,
    score,
    expected_stage,
    expected_task,
):
    db = db_session

    workflow = db.get(StudentWorkflowDB, WORKFLOW_ID)
    assert workflow is not None

    original_stage = workflow.current_stage

    original_task_ids = set(
        db.execute(
            select(AgentTaskDB.id).where(
                AgentTaskDB.workflow_id == workflow.id
            )
        ).scalars().all()
    )

    test_task = None

    try:
        workflow.current_stage = "final_mock"
        db.commit()

        test_task = AgentTaskDB(
            workflow_id=workflow.id,
            task_type="evaluate_final_mock",
            status="succeeded",
            progression_status="waiting",
            input_data={
                "student_id": str(workflow.student_id)
            },
            result_data={
                "status": "waiting_for_assessment"
            },
        )

        db.add(test_task)
        db.commit()
        db.refresh(test_task)

        TestSessionLocal = sessionmaker(
            bind=db.get_bind(),
            autoflush=False,
            autocommit=False,
        )

        monkeypatch.setattr(
            main,
            "SessionLocal",
            TestSessionLocal,
        )

        client = TestClient(main.app)

        callback_response = client.post(
            "/assessments/result",
            json={
                "task_id": str(test_task.id),
                "result": {
                    "trainer_decision": decision,
                    "trainer_id": "TEST-TRAINER-001",
                    "session_id": f"TEST-{decision}",
                    "overall_score": score,
                    "trainer_notes": "Integration test feedback",
                },
            },
        )

        assert callback_response.status_code == 200
        assert callback_response.json()["success"] is True

        db.expire_all()

        saved_task = db.get(AgentTaskDB, test_task.id)

        assert saved_task.progression_status == "pending"

        # Process the result just as the background worker does.
        progression_result = process_task_progression(
            db,
            test_task.id,
        )

        print("\nDECISION:", decision)
        print("PROGRESSION RESULT:", progression_result)

        db.expire_all()

        updated_workflow = db.get(
            StudentWorkflowDB,
            workflow.id,
        )

        actual_stage = (
            updated_workflow.current_stage.value
            if hasattr(updated_workflow.current_stage, "value")
            else updated_workflow.current_stage
        )

        assert actual_stage == expected_stage

        next_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == expected_task,
            )
        ).scalars().all()

        created_tasks = [
            task for task in next_tasks
            if task.id not in original_task_ids
            and task.id != test_task.id
        ]

        assert len(created_tasks) == 1

        next_task = created_tasks[0]

        if decision == "SUCCESS":
            assert next_task.status in {"pending", "ready"}
            assert progression_result["status"] == "progression_processed"

        else:
            assert next_task.status == "blocked"
            assert next_task.input_data["booking_status"] == "pending"

            assert progression_result["action"] == "await_trainer_booking"

            print("REASSESSMENT WINDOW:")
            print(next_task.input_data["earliest_schedule_at"])
            print(next_task.input_data["latest_schedule_at"])

        print("WORKFLOW STAGE:", actual_stage)
        print("NEXT TASK:", next_task.task_type)
        print("NEXT TASK STATUS:", next_task.status)

    finally:
        # Remove only records created by this test.
        db.expire_all()

        created_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id
            )
        ).scalars().all()

        created_task_ids = [
            task.id for task in created_tasks
            if task.id not in original_task_ids
        ]

        if created_task_ids:
            db.query(AssessmentAttemptDB).filter(
                AssessmentAttemptDB.task_id.in_(created_task_ids)
            ).delete(synchronize_session=False)

            db.query(AgentTaskDB).filter(
                AgentTaskDB.id.in_(created_task_ids)
            ).delete(synchronize_session=False)

        workflow = db.get(StudentWorkflowDB, WORKFLOW_ID)
        workflow.current_stage = original_stage

        db.commit()
