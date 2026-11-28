
from uuid import UUID
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.base import students_table
from db.models import StudentWorkflowDB

from workflow.stages import StudentStage
from workflow.states import WorkflowStatus
from workflow.transitions import can_transition



def get_or_create_workflow(
    db: Session,
    student_id: UUID,
) -> StudentWorkflowDB:

    # Step 1: Check whether the student exists.
    student = db.execute(
        select(students_table.c.id).where(
            students_table.c.id == student_id
        )
    ).scalar_one_or_none()

    if student is None:
        raise ValueError("Student does not exist in the database")

    # Step 2: Check whether a workflow already exists.
    workflow = db.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.student_id == student_id
        )
    ).scalar_one_or_none()

    # Step 3: Return the existing workflow.
    if workflow:
        return workflow

    # Step 4: Create a new workflow if one doesn't exist.
    workflow = StudentWorkflowDB(
        student_id=student_id,
        current_stage="learning",
        status="active",
    )

    db.add(workflow)
    db.flush()

    return workflow




def advance_persisted_workflow(
    db: Session,
    workflow_id: UUID,
    next_stage: StudentStage
) -> StudentWorkflowDB:

    # 1. Lock and retrieve the persisted workflow.
    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(StudentWorkflowDB.id == workflow_id)
        .with_for_update()
    ).scalar_one_or_none()

    if workflow is None:
        raise ValueError("Workflow not found")

    # 2. Validate workflow status.
    current_status = WorkflowStatus(workflow.status)

    if current_status != WorkflowStatus.ACTIVE:
        raise ValueError("Workflow is not active")

    # 3. Convert the current database stage to its enum.
    current_stage = StudentStage(workflow.current_stage)

    # 4. Validate the permitted transition.
    if not can_transition(current_stage, next_stage):
        raise ValueError(
            f"Invalid transition: {current_stage.value} "
            f"to {next_stage.value}"
        )

    # 5. Update the persisted workflow stage.
    workflow.current_stage = next_stage.value

    # 6. If the student is placed, update workflow status too.
    if next_stage == StudentStage.PLACED:
        workflow.status = WorkflowStatus.PLACED.value

    workflow.updated_at = datetime.now(timezone.utc)

    # 7. Commit the database update.
    try:
        db.commit()
        db.refresh(workflow)
    except Exception:
        db.rollback()
        raise

    return workflow
