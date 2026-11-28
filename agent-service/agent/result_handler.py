
from enum import Enum
from typing import Any


class TaskOutcome(str, Enum):
    PASSED = "passed"
    NOT_PASSED = "not_passed"
    WAITING = "waiting"
    EXECUTION_FAILED = "execution_failed"
    COMPLETED_UNEVALUATED = "completed_unevaluated"
    INVALID_RESULT = "invalid_result"


WAITING_STATUSES = {
    "waiting_for_topics",
    "waiting_for_assessment",
    "waiting_for_data",
    "waiting_for_module",
    "waiting_for_batch",
}

FAILED_STATUSES = {
    "not_eligible",
    "needs_improvement",
    "assessment_failed",
    "not_passed",
}

PASSED_STATUSES = {
    "eligible",
    "passed",
}




def classify_task_result(result: Any) -> TaskOutcome:
    if not isinstance(result, dict):
        return TaskOutcome.INVALID_RESULT

    status = result.get("status")
    eligible = result.get("eligible")
    success = result.get("success")

    # Reject invalid eligibility values instead of treating strings
    # such as "true" or "false" as Boolean values.
    if eligible is not None and not isinstance(eligible, bool):
        return TaskOutcome.INVALID_RESULT

    # A waiting response must not simultaneously claim an assessment result.
    if status in WAITING_STATUSES:
        if eligible is not None:
            return TaskOutcome.INVALID_RESULT
        return TaskOutcome.WAITING

    # Execution failures do not count as assessment attempts.
    if success is False:
        if eligible is not None or status in PASSED_STATUSES | FAILED_STATUSES:
            return TaskOutcome.INVALID_RESULT
        return TaskOutcome.EXECUTION_FAILED

    # Reject contradictory pass/fail information.
    if eligible is True and status in FAILED_STATUSES:
        return TaskOutcome.INVALID_RESULT

    if eligible is False and status in PASSED_STATUSES:
        return TaskOutcome.INVALID_RESULT

    # A valid assessment result.
    if eligible is True or status in PASSED_STATUSES:
        return TaskOutcome.PASSED

    if eligible is False or status in FAILED_STATUSES:
        return TaskOutcome.NOT_PASSED

    # The task executed, but no assessment decision was supplied.
    if success is True:
        return TaskOutcome.COMPLETED_UNEVALUATED

    return TaskOutcome.INVALID_RESULT
