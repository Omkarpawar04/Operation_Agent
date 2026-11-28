
from uuid import UUID

from sqlalchemy import select

from database import SessionLocal
from db.models import StudentWorkflowDB
from workflow.stages import StudentStage
from services.workflow_service import advance_persisted_workflow


STUDENT_ID = UUID("4d392da1-9f4d-44f5-84e3-42c7fb838d14")

db = SessionLocal()

try:
    workflow = db.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.student_id == STUDENT_ID
        )
    ).scalar_one_or_none()

    if workflow is None:
        raise ValueError(
            f"No workflow found for student {STUDENT_ID}"
        )

    print("BEFORE:", workflow.current_stage)

    try:
        advance_persisted_workflow(
            db=db,
            workflow_id=workflow.id,
            next_stage=StudentStage.TECHNICAL_MOCKS,
        )

        print("ERROR: Invalid transition was accepted")

    except ValueError as error:
        print("EXPECTED REJECTION:", error)

    db.refresh(workflow)

    print("AFTER:", workflow.current_stage)

finally:
    db.close()
