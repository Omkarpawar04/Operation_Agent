
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import sessionmaker

import main
from db.models import AgentTaskDB, StudentWorkflowDB


def test_placed_student_cannot_create_job_application_pipeline(
    db_session,
    workflow_id,
    monkeypatch,
):
    # 1. Get the existing test workflow.
    workflow = db_session.get(StudentWorkflowDB, workflow_id)

    assert workflow is not None

    # 2. Mark the student as placed.
    workflow.status = "placed"
    workflow.current_stage = "placed"
    db_session.flush()

    student_id = workflow.student_id

    # 3. Create a session factory using the test database connection.
    TestSessionLocal = sessionmaker(
        bind=db_session.connection(),
        autoflush=False,
        autocommit=False,
        join_transaction_mode="create_savepoint",
    )

    monkeypatch.setattr(main, "SessionLocal", TestSessionLocal)

    # 4. Ensure the job_postings table exists for the endpoint.
    db_session.execute(
        text("""
            CREATE TABLE IF NOT EXISTS job_postings (
                id UUID PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                portal VARCHAR(100) NOT NULL,
                location TEXT,
                url TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            )
        """)
    )

    # 5. Record the existing task count.
    existing_task_count = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow_id
        )
    ).scalars().all()

    task_count_before = len(existing_task_count)

    # 6. Prepare an application request.
    payload = {
        "student_id": str(student_id),
        "job_id": str(uuid4()),
        "job_details": {
            "title": "Python Developer",
            "portal": "LinkedIn",
            "url": "https://example.com/job",
            "location": "Pune",
        },
        "student_profile": {
            "student_id": str(student_id),
        },
    }

    # 7. Call the API.
    client = TestClient(main.app)

    response = client.post(
        "/jobs/apply",
        json=payload,
    )

    # 8. Verify the API response.
    assert response.status_code == 409

    response_data = response.json()

    assert response_data["detail"]["workflow_status"] == "placed"

    # 9. Verify no new tasks were created.
    tasks_after = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow_id
        )
    ).scalars().all()

    assert len(tasks_after) == task_count_before

    # 10. Verify the workflow remains placed.
    db_session.refresh(workflow)

    assert workflow.status == "placed"
