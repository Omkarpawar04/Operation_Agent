
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

import main
from db.models import AgentTaskDB, AssessmentAttemptDB, StudentWorkflowDB


WORKFLOW_ID = UUID("5b2d7604-cfaf-4f69-b33c-16d50156a429")


@pytest.mark.parametrize(
    ("decision", "score", "expected_outcome"),
    [
        ("SUCCESS", 8.2, "passed"),
        ("NEEDS_IMPROVEMENT", 5.8, "not_passed"),
    ],
)
def test_final_mock_callback(
    db_session,
    monkeypatch,
    decision,
    score,
    expected_outcome,
):
    db = db_session

    workflow = db.get(StudentWorkflowDB, WORKFLOW_ID)
    assert workflow is not None, "Test workflow not found"

    test_task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="evaluate_final_mock",
        status="succeeded",
        progression_status="waiting",
        input_data={"student_id": str(workflow.student_id)},
        result_data={
            "status": "waiting_for_assessment"
        },
    )

    db.add(test_task)
    db.commit()
    db.refresh(test_task)

    # Redirect the API endpoint to the test database.
    TestSessionLocal = sessionmaker(
        bind=db.get_bind(),
        autoflush=False,
        autocommit=False,
    )
    monkeypatch.setattr(main, "SessionLocal", TestSessionLocal)

    result = {
        "trainer_decision": decision,
        "trainer_id": "TEST-TRAINER-001",
        "session_id": f"TEST-SESSION-{decision}",
        "overall_score": score,
        "trainer_notes": "Test trainer feedback",
    }

    try:
        client = TestClient(main.app)

        response = client.post(
            "/assessments/result",
            json={
                "task_id": str(test_task.id),
                "result": result,
            },
        )

        assert response.status_code == 200, response.text

        response_data = response.json()

        assert response_data["success"] is True
        assert response_data["outcome"] == expected_outcome
        assert response_data["attempt_number"] >= 1
        assert response_data["progression_status"] == "pending"

        db.expire_all()

        saved_task = db.get(AgentTaskDB, test_task.id)
        assert saved_task.progression_status == "pending"
        assert saved_task.result_data == result

        attempt = db.execute(
            select(AssessmentAttemptDB).where(
                AssessmentAttemptDB.task_id == test_task.id
            )
        ).scalar_one()

        assert attempt.outcome == expected_outcome

        print("\nCALLBACK RESULT:", response_data)
        print("SAVED ATTEMPT:", attempt.outcome)

    finally:
        # Delete only records created by this test.
        db.query(AssessmentAttemptDB).filter(
            AssessmentAttemptDB.task_id == test_task.id
        ).delete(synchronize_session=False)

        db.delete(test_task)
        db.commit()
