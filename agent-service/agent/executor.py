from workflow.states import TaskStatus


def handle_task_result(
    status: TaskStatus,
    attempt: int,
    max_retries: int = 3,
) -> str:

    if status == TaskStatus.SUCCEEDED:
        return "proceed_to_next_task"

    if status == TaskStatus.FAILED:

        if attempt < max_retries:
            return "retry_task"

        return "needs_human_intervention"

    if status == TaskStatus.BLOCKED:
        return "wait_for_dependency"

    if status == TaskStatus.NEEDS_HUMAN:
        return "wait_for_administrator"

    if status == TaskStatus.RETRY_WAIT:
        return "wait_until_retry_time"

    return "no_action"