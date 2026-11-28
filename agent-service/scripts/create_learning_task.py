
from sqlalchemy import select
from uuid import UUID

from database import SessionLocal
from db.models import StudentWorkflowDB
from services.task_service import create_task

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

    task = create_task(
        db=db,
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        input_data={
            "student_id": str(STUDENT_ID)
        }
    )

    print("NEW TASK ID:", task.id)
    print("TASK TYPE:", task.task_type)
    print("TASK STATUS:", task.status)

finally:
    db.close()
