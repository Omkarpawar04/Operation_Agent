from workflow.models import StudentWorkflow
from workflow.stages import StudentStage
from workflow.states import WorkflowStatus


def get_next_action(student: StudentWorkflow) -> str:

    if student.status != WorkflowStatus.ACTIVE:
        return "no_action"

    if student.current_stage == StudentStage.LEARNING:
        return "check_learning_progress"

    if student.current_stage == StudentStage.COMMUNICATION:
        return "check_communication_readiness"

    if student.current_stage == StudentStage.TECHNICAL_MOCKS:
        return "check_technical_mock_results"

    if student.current_stage == StudentStage.FINAL_MOCK:
        return "evaluate_final_mock"

    if student.current_stage == StudentStage.JOB_READY:
        return "start_placement_process"

    if student.current_stage == StudentStage.PLACED:
        return "no_action"

    return "unknown_stage"