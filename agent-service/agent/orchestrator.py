
from uuid import UUID

from agent.planner import get_next_action

from workflow.models import StudentWorkflow
from workflow.states import TaskStatus

from services.task_service import create_task


def process_student(
    student: StudentWorkflow,
    db=None,
    task_status: TaskStatus | None = None,
    attempt: int = 1,
) -> dict:

    # Step 1: Check the student's workflow status
    if task_status is None:

        next_action = get_next_action(student)

        if next_action == "no_action":
            return {
                "student_id": student.student_id,
                "workflow_status": student.status.value,
                "current_stage": student.current_stage.value,
                "next_action": next_action,
            }

        if db is None:
            raise ValueError("Database session is required")

        # Step 2: Create or retrieve the task
        task = create_task(
            db=db,
            workflow_id=UUID(student.workflow_id),
            task_type=next_action,
            input_data={
                "student_id": student.student_id
            }
        )

        return {
            "student_id": student.student_id,
            "workflow_status": student.status.value,
            "current_stage": student.current_stage.value,
            "next_action": next_action,
            "task_id": str(task.id),
            "task_status": task.status,
        }

    # Step 3: Handle the result of an executed task
    from agent.executor import handle_task_result

    decision = handle_task_result(
        status=task_status,
        attempt=attempt,
    )

    return {
        "student_id": student.student_id,
        "current_stage": student.current_stage.value,
        "task_status": task_status.value,
        "agent_decision": decision,
    }
