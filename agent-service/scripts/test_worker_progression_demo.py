
from sqlalchemy import select

from database import SessionLocal
from db.models import StudentWorkflowDB

from services.task_service import create_task
from services.worker_service import (
    claim_next_task,
    execute_claimed_task,
)

STUDENT_ID = "4d392da1-9f4d-44f5-84e3-42c7fb838d14"

db = SessionLocal()

try:
    # 1. Find our synthetic student's workflow.
    workflow = db.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.student_id == STUDENT_ID
        )
    ).scalar_one()

    print("CURRENT STAGE:", workflow.current_stage)

    # 2. Create one fresh communication task.
    task = create_task(
        db=db,
        workflow_id=workflow.id,
        task_type="check_communication_readiness",
        input_data={
            "student_id": str(workflow.student_id)
        },
    )

    print("CREATED TASK:", task.id)
    print("INITIAL STATUS:", task.status)

    # 3. Claim the task using the real worker service.
    claimed_task = claim_next_task(
        db=db,
        workflow_id=workflow.id,
    )

    if claimed_task is None:
        raise RuntimeError("Worker could not claim the new task")

    print("CLAIMED TASK:", claimed_task.id)

    # 4. Execute through the real worker execution function.
    result = execute_claimed_task(
        db=db,
        task=claimed_task,
    )

    print("WORKER RESULT:", result)

    # 5. Verify the final workflow stage.
    db.refresh(workflow)
    print("FINAL STAGE:", workflow.current_stage)

finally:
    db.close()
