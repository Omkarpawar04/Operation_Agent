from workflow.models import StudentWorkflow
from workflow.stages import StudentStage
from workflow.states import WorkflowStatus


ALLOWED_TRANSITIONS = {
    StudentStage.LEARNING: StudentStage.COMMUNICATION,

    StudentStage.COMMUNICATION: StudentStage.TECHNICAL_MOCKS,

    StudentStage.TECHNICAL_MOCKS: StudentStage.FINAL_MOCK,

    StudentStage.FINAL_MOCK: StudentStage.JOB_READY,

    StudentStage.JOB_READY: StudentStage.PLACED,

    StudentStage.PLACED: None,
}


def can_transition(
    current_stage: StudentStage,
    next_stage: StudentStage,
) -> bool:

    return ALLOWED_TRANSITIONS.get(current_stage) == next_stage


def advance_stage(
    student: StudentWorkflow,
    next_stage: StudentStage,
) -> StudentWorkflow:

    if student.status != WorkflowStatus.ACTIVE:
        raise ValueError("Workflow is not active")

    if not can_transition(student.current_stage, next_stage):
        raise ValueError(
            f"Invalid transition: {student.current_stage.value} "
            f"to {next_stage.value}"
        )

    student.current_stage = next_stage
    from datetime import datetime, timezone
    student.updated_at = datetime.now(timezone.utc)

    return student