
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

import main
import services.background_worker as background_worker

from db.models import (
    AgentTaskDB,
    AssessmentAttemptDB,
    StudentWorkflowDB,
)
from datetime import datetime, timezone


WORKFLOW_ID = UUID("5b2d7604-cfaf-4f69-b33c-16d50156a429")


def test_worker_automatically_processes_final_mock_success(
    db_session,
    monkeypatch,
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

        # API callback uses the test database.
        monkeypatch.setattr(
            main,
            "SessionLocal",
            TestSessionLocal,
        )

        # Background worker uses the same test database.
        monkeypatch.setattr(
            background_worker,
            "SessionLocal",
            TestSessionLocal,
        )

        # No real trainer events are needed for this test.
        monkeypatch.setattr(
            background_worker,
            "process_pending_events",
            lambda: None,
        )

        # Isolate progression recovery from task execution.
        monkeypatch.setattr(
            background_worker,
            "get_workflows_with_tasks",
            lambda db: [],
        )

        client = TestClient(main.app)

        response = client.post(
            "/assessments/result",
            json={
                "task_id": str(test_task.id),
                "result": {
                    "trainer_decision": "SUCCESS",
                    "trainer_id": "TEST-TRAINER-001",
                    "session_id": "TEST-WORKER-SESSION",
                    "overall_score": 8.5,
                    "trainer_notes": "Approved by trainer",
                },
            },
        )

        assert response.status_code == 200

        db.expire_all()

        saved_task = db.get(AgentTaskDB, test_task.id)
        assert saved_task.progression_status == "pending"

        # Run the real background worker cycle.
        # No manual progression call.
        background_worker.run_worker_once(
        progression_workflow_id=workflow.id
        )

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

        assert actual_stage == "job_ready"

        updated_task = db.get(AgentTaskDB, test_task.id)

        assert updated_task.progression_status == "processed"

        placement_task = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == "start_placement_process",
            )
        ).scalars().all()

        created_placement_tasks = [
            task for task in placement_task
            if task.id not in original_task_ids
        ]

        assert len(created_placement_tasks) == 1

        print("\nWORKER PROGRESSION SUCCESS")
        print("WORKFLOW STAGE:", actual_stage)
        print(
            "PROGRESSION STATUS:",
            updated_task.progression_status,
        )
        print(
            "PLACEMENT TASK:",
            created_placement_tasks[0].status,
        )

    finally:
        db.expire_all()

        created_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id
            )
        ).scalars().all()

        created_ids = [
            task.id for task in created_tasks
            if task.id not in original_task_ids
        ]

        if created_ids:
            db.query(AssessmentAttemptDB).filter(
                AssessmentAttemptDB.task_id.in_(created_ids)
            ).delete(synchronize_session=False)

            db.query(AgentTaskDB).filter(
                AgentTaskDB.id.in_(created_ids)
            ).delete(synchronize_session=False)

        workflow = db.get(StudentWorkflowDB, WORKFLOW_ID)
        workflow.current_stage = original_stage

        db.commit()



def test_worker_automatically_processes_final_mock_improvement(
    db_session,
    monkeypatch,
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

        monkeypatch.setattr(
            background_worker,
            "SessionLocal",
            TestSessionLocal,
        )

        monkeypatch.setattr(
            background_worker,
            "process_pending_events",
            lambda: None,
        )

        monkeypatch.setattr(
            background_worker,
            "get_workflows_with_tasks",
            lambda db: [],
        )

        client = TestClient(main.app)

        response = client.post(
            "/assessments/result",
            json={
                "task_id": str(test_task.id),
                "result": {
                    "trainer_decision": "NEEDS_IMPROVEMENT",
                    "trainer_id": "TEST-TRAINER-001",
                    "session_id": "TEST-WORKER-IMPROVEMENT",
                    "overall_score": 5.8,
                    "trainer_notes": "Needs technical improvement",
                },
            },
        )

        assert response.status_code == 200

        db.expire_all()

        saved_task = db.get(AgentTaskDB, test_task.id)
        assert saved_task.progression_status == "pending"

        # Let the real background worker process the result.
        background_worker.run_worker_once(
            progression_workflow_id=workflow.id
        )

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

        assert actual_stage == "final_mock"

        updated_task = db.get(AgentTaskDB, test_task.id)
        assert updated_task.progression_status == "processed"

        reassessment_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == "evaluate_final_mock",
            )
        ).scalars().all()

        created_tasks = [
            task for task in reassessment_tasks
            if task.id not in original_task_ids
            and task.id != test_task.id
        ]

        assert len(created_tasks) == 1

        next_task = created_tasks[0]

        assert next_task.status == "blocked"
        assert next_task.input_data["booking_status"] == "pending"
        assert next_task.input_data["assessment_attempt_number"] == 2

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

        print("\nWORKER IMPROVEMENT PROGRESSION SUCCESS")
        print("WORKFLOW STAGE:", actual_stage)
        print("PROGRESSION STATUS:", updated_task.progression_status)
        print("REASSESSMENT STATUS:", next_task.status)
        print("BOOKING STATUS:", next_task.input_data["booking_status"])
        print("NEXT ATTEMPT:", next_task.input_data["assessment_attempt_number"])

    finally:
        db.expire_all()

        created_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id
            )
        ).scalars().all()

        created_ids = [
            task.id for task in created_tasks
            if task.id not in original_task_ids
        ]

        if created_ids:
            db.query(AssessmentAttemptDB).filter(
                AssessmentAttemptDB.task_id.in_(created_ids)
            ).delete(synchronize_session=False)

            db.query(AgentTaskDB).filter(
                AgentTaskDB.id.in_(created_ids)
            ).delete(synchronize_session=False)

        workflow = db.get(StudentWorkflowDB, WORKFLOW_ID)
        workflow.current_stage = original_stage

        db.commit()
