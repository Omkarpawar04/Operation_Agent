
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.base import students_table
from db.models import StudentWorkflowDB


def get_or_create_workflow(
    db: Session,
    student_id: UUID
) -> StudentWorkflowDB:

    # Step 1: Check whether the student exists
    student = db.execute(
        select(students_table.c.id).where(
            students_table.c.id == student_id
        )
    ).scalar_one_or_none()

    if student is None:
        raise ValueError("Student does not exist in the database")

    # Step 2: Check whether a workflow already exists
    workflow = db.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.student_id == student_id
        )
    ).scalar_one_or_none()

    # Step 3: Return the existing workflow
    if workflow:
        return workflow

    # Step 4: Create a new workflow if one doesn't exist
    workflow = StudentWorkflowDB(
        student_id=student_id,
        current_stage="learning",
        status="active"
    )

    db.add(workflow)
    db.commit()
    db.refresh(workflow)

    return workflow
