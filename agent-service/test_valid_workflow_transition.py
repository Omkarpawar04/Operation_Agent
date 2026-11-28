
from uuid import uuid4
from sqlalchemy import text

from database import SessionLocal
from db.models import StudentWorkflowDB
from workflow.stages import StudentStage
from services.workflow_service import advance_persisted_workflow

db = SessionLocal()

try:
    # Generate a separate synthetic student ID
    student_id = uuid4()
    workflow_id = uuid4()

    # Create the synthetic student
    db.execute(
        text("INSERT INTO students (id) VALUES (:student_id)"),
        {"student_id": student_id}
    )

    # Create a workflow starting at learning
    workflow = StudentWorkflowDB(
        id=workflow_id,
        student_id=student_id,
        current_stage="learning",
        status="active"
    )

    db.add(workflow)
    db.commit()

    print("TEST STUDENT:", student_id)
    print("BEFORE:", workflow.current_stage)

    # Test the valid transition
    updated_workflow = advance_persisted_workflow(
        db=db,
        workflow_id=workflow_id,
        next_stage=StudentStage.COMMUNICATION
    )

    print("AFTER:", updated_workflow.current_stage)

finally:
    db.close()
