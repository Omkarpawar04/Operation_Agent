
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import (
    AgentTaskDB,
    StudentWorkflowDB,
    AssessmentAttemptDB,
)

from agent.result_handler import (
    TaskOutcome,
    classify_task_result,
)

from services.task_service import create_task
from services.workflow_service import advance_persisted_workflow
from workflow.stages import StudentStage


# ---------------------------------------------------------
# STAGE PROGRESSION RULES
# ---------------------------------------------------------

STAGE_PROGRESSION = {
    "check_learning_progress": {
        "current_stage": StudentStage.LEARNING,
        "next_stage": StudentStage.COMMUNICATION,
        "next_task": "check_communication_readiness",
    },

    "check_communication_readiness": {
        "current_stage": StudentStage.COMMUNICATION,
        "next_stage": StudentStage.TECHNICAL_MOCKS,
        "next_task": "check_technical_mock_results",
    },

    "check_technical_mock_results": {
        "current_stage": StudentStage.TECHNICAL_MOCKS,
        "next_stage": StudentStage.FINAL_MOCK,
        "next_task": "evaluate_final_mock",
    },

    "evaluate_final_mock": {
        "current_stage": StudentStage.FINAL_MOCK,
        "next_stage": StudentStage.JOB_READY,
        "next_task": "start_placement_process",
    },
}


# ---------------------------------------------------------
# BASIC PROGRESSION HELPERS
# ---------------------------------------------------------

def _finish_progression(
    db: Session,
    task: AgentTaskDB,
    result: dict,
) -> dict:

    task.progression_status = "processed"
    task.progression_error = None

    db.commit()

    return result


def _require_human_review(
    db: Session,
    task: AgentTaskDB,
    result: dict,
) -> dict:

    task.progression_status = "needs_human"
    task.progression_error = result.get("message")

    db.commit()

    return result


def _wait_for_external_result(
    db: Session,
    task: AgentTaskDB,
    result: dict,
) -> dict:

    task.progression_status = "waiting"
    task.progression_error = None

    db.commit()

    return result


# ---------------------------------------------------------
# TECHNICAL EXECUTION RETRY
# ---------------------------------------------------------

def _schedule_execution_retry(
    db: Session,
    task: AgentTaskDB,
    message: str,
    retry_delay_minutes: int = 5,
) -> dict:

    # This counter is only for technical execution retries.
    # It is NOT the student's assessment attempt counter.

    task.attempt_count += 1
    task.error_message = message
    task.progression_error = message

    task.claimed_at = None
    task.heartbeat_at = None
    task.lease_expires_at = None

    if task.attempt_count < task.max_attempts:

        task.status = "retry_wait"
        task.progression_status = "retry_wait"

        task.next_retry_at = (
            datetime.now(timezone.utc)
            + timedelta(minutes=retry_delay_minutes)
        )

        result = {
            "status": "execution_retry_scheduled",
            "action": "retry_task",
            "attempt_count": task.attempt_count,
            "max_attempts": task.max_attempts,
            "current_stage": None,
            "retry_delay_minutes": retry_delay_minutes,
        }

    else:

        task.status = "needs_human"
        task.progression_status = "needs_human"
        task.next_retry_at = None

        result = {
            "status": "execution_retry_limit_reached",
            "action": "needs_human_review",
            "attempt_count": task.attempt_count,
            "max_attempts": task.max_attempts,
            "message": (
                "Technical execution failed repeatedly. "
                "Human intervention is required."
            ),
        }

    db.commit()

    return result


# ---------------------------------------------------------
# NORMAL DOWNSTREAM TASK CREATION
# ---------------------------------------------------------

def _get_or_create_next_task(
    db: Session,
    workflow: StudentWorkflowDB,
    task_type: str,
    input_data: dict | None = None,
) -> AgentTaskDB:

    reusable_statuses = [
        "pending", "ready", "running", "retry_wait",
        "blocked", "needs_human", "succeeded",
    ]

    existing_task = db.execute(
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == task_type,
            AgentTaskDB.status.in_(reusable_statuses),
        )
        .order_by(AgentTaskDB.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    task_input = {
        "student_id": str(workflow.student_id),
        **(input_data or {}),
    }

    if existing_task is not None:
        existing_task.input_data = {
            **(existing_task.input_data or {}),
            **task_input,
        }
        db.flush()
        return existing_task

    return create_task(
        db=db,
        workflow_id=workflow.id,
        task_type=task_type,
        input_data=task_input,
    )


# ---------------------------------------------------------
# ASSESSMENT HISTORY
# ---------------------------------------------------------

def _get_assessment_history(
    db: Session,
    task: AgentTaskDB,
) -> list[AssessmentAttemptDB]:

    return db.execute(
        select(AssessmentAttemptDB)
        .where(
            AssessmentAttemptDB.workflow_id == task.workflow_id,
            AssessmentAttemptDB.task_type == task.task_type,
        )
        .order_by(
            AssessmentAttemptDB.attempt_number.desc()
        )
    ).scalars().all()


def _create_blocked_final_mock_reassessment(
    db: Session,
    task: AgentTaskDB,
) -> tuple[AgentTaskDB, datetime, datetime]:
    """
    Create the next Final Mock task as blocked until a trainer
    booking is confirmed for the 5–6 day scheduling window.
    """

    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(StudentWorkflowDB.id == task.workflow_id)
        .with_for_update()
    ).scalar_one()

    history = _get_assessment_history(db, task)

    latest_attempt_number = max(
        (attempt.attempt_number for attempt in history),
        default=0,
    )

    current_attempt_saved = any(
        attempt.task_id == task.id
        for attempt in history
    )

    # The current failed attempt may already have been recorded
    # by the assessment-result callback.
    if current_attempt_saved:
        next_attempt_number = latest_attempt_number + 1
    else:
        next_attempt_number = latest_attempt_number + 2

    now = datetime.now(timezone.utc)
    earliest_schedule_at = now + timedelta(days=5)
    latest_schedule_at = now + timedelta(days=6)

    next_task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="evaluate_final_mock",
        status="blocked",
        input_data={
            "student_id": str(workflow.student_id),
            "previous_task_id": str(task.id),
            "assessment_attempt_number": next_attempt_number,
            "booking_status": "pending",
            "schedule_reason": "final_mock_needs_improvement",
            "earliest_schedule_at": earliest_schedule_at.isoformat(),
            "latest_schedule_at": latest_schedule_at.isoformat(),
        },
    )

    db.add(next_task)
    db.flush()

    return next_task, earliest_schedule_at, latest_schedule_at


def _classify_final_mock_result(result: dict) -> TaskOutcome:
    """
    Final Mock can only be approved through an explicit trainer decision.
    Generic fields such as eligible=True must never approve this stage.
    """
    # The worker is waiting for the trainer's scorecard.
    if result.get("status") == "waiting_for_assessment":
        return TaskOutcome.WAITING
    
    decision = result.get("trainer_decision")
    trainer_id = result.get("trainer_id")
    session_id = result.get("session_id")
    overall_score = result.get("overall_score")

    if decision not in {"SUCCESS", "NEEDS_IMPROVEMENT"}:
        return TaskOutcome.INVALID_RESULT

    if not trainer_id or not session_id:
        return TaskOutcome.INVALID_RESULT

    # bool is a subclass of int in Python, so reject it explicitly.
    if isinstance(overall_score, bool) or not isinstance(
        overall_score, (int, float)
    ):
        return TaskOutcome.INVALID_RESULT

    if not 0 <= overall_score <= 10:
        return TaskOutcome.INVALID_RESULT

    # A trainer cannot approve a score below the minimum threshold.
    if decision == "SUCCESS":
        if overall_score < 7:
            return TaskOutcome.INVALID_RESULT
        return TaskOutcome.PASSED

    return TaskOutcome.NOT_PASSED



def _evaluate_assessment_attempts(
    db: Session,
    task: AgentTaskDB,
) -> dict:

    history = _get_assessment_history(db, task)

    failed_attempts = sum(
        1
        for attempt in history
        if attempt.outcome == "not_passed"
    )

    # Count consecutive passes starting from the latest attempt.
    consecutive_passes = 0

    for attempt in history:

        if attempt.outcome == "passed":
            consecutive_passes += 1

        else:
            break

    return {
        "total_attempts": len(history),
        "failed_attempts": failed_attempts,
        "consecutive_passes": consecutive_passes,
    }


# ---------------------------------------------------------
# CREATE A FRESH REASSESSMENT TASK
# ---------------------------------------------------------

def _create_reassessment_task(
    db: Session,
    task: AgentTaskDB,
    attempt_number: int,
) -> AgentTaskDB:

    workflow = db.execute(
        select(StudentWorkflowDB)
        .where(
            StudentWorkflowDB.id == task.workflow_id
        )
    ).scalar_one()

    return create_task(
        db=db,
        workflow_id=workflow.id,
        task_type=task.task_type,
        input_data={
            "student_id": str(workflow.student_id),
            "previous_task_id": str(task.id),
            "assessment_attempt_number": attempt_number + 1,
        },
    )


# ---------------------------------------------------------
# PROCESS TASK PROGRESSION
# ---------------------------------------------------------
    

def process_task_progression(
    db: Session,
    task_id,
) -> dict:

    task = db.execute(
        select(AgentTaskDB)
        .where(AgentTaskDB.id == task_id)
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        raise ValueError("Task not found")

    if task.status != "succeeded":
        return {
            "status": "task_not_succeeded"
        }

    if task.progression_status == "processed":
        return {
            "status": "already_processed"
        }

    if task.progression_status == "needs_human":
        return {
            "status": "needs_human_review"
        }

    if task.progression_status == "waiting":
        return {
            "status": "waiting_for_external_result"
        }

    try:

        # -------------------------------------------------
        # 1. PLACEMENT PROFILE VALIDATION
        # -------------------------------------------------

        if task.task_type == "start_placement_process":

            if not isinstance(task.result_data, dict):
                return _require_human_review(
                    db,
                    task,
                    {
                        "status": "invalid_result",
                        "action": "needs_human_review",
                        "message": "Placement result must be a JSON object.",
                    },
                )

            outcome = classify_task_result(task.result_data)

            # Student profile is incomplete.
            if outcome == TaskOutcome.WAITING:

                return _wait_for_external_result(
                    db,
                    task,
                    {
                        "status": "profile_incomplete",
                        "action": "request_student_profile_update",
                        "missing_fields": task.result_data.get(
                            "missing_fields", []
                        ),
                        "message": (
                            "Student profile is incomplete. "
                            "Waiting for the student to update it."
                        ),
                    },
                )

            # Student profile is complete.
            if outcome == TaskOutcome.PASSED:

                workflow = db.execute(
                    select(StudentWorkflowDB)
                    .where(
                        StudentWorkflowDB.id == task.workflow_id
                    )
                    .with_for_update()
                ).scalar_one_or_none()

                if workflow is None:
                    raise ValueError("Student workflow not found")

                workflow_stage = (
                    workflow.current_stage.value
                    if hasattr(workflow.current_stage, "value")
                    else workflow.current_stage
                )

                if workflow_stage != StudentStage.JOB_READY.value:
                    return _require_human_review(
                        db,
                        task,
                        {
                            "status": "unexpected_workflow_stage",
                            "action": "needs_human_review",
                            "current_stage": workflow_stage,
                            "expected_stage": StudentStage.JOB_READY.value,
                        },
                    )

                next_task = _get_or_create_next_task(
                    db,
                    workflow,
                    task_type="fetch_matching_jobs",
                    input_data={
                    "student_profile": task.input_data.get("student_profile", {}),
                    },
                )

                return _finish_progression(
                    db,
                    task,
                    {
                        "status": "profile_validated",
                        "action": "fetch_jobs",
                        "current_stage": workflow_stage,
                        "next_task_id": str(next_task.id),
                        "next_task_type": next_task.task_type,
                        "next_task_status": next_task.status,
                        "message": (
                            "Student profile is complete. "
                            "Placement job matching can now begin."
                        ),
                    },
                )

            # Invalid profile result or execution failure.
            if outcome == TaskOutcome.EXECUTION_FAILED:
                return _schedule_execution_retry(
                    db=db,
                    task=task,
                    message=(
                        task.result_data.get("message")
                        or task.result_data.get("error")
                        or "Placement profile validation failed."
                    ),
                )

            return _require_human_review(
                db,
                task,
                {
                    "status": "invalid_placement_profile_result",
                    "action": "needs_human_review",
                    "outcome": outcome.value,
                    "message": (
                        "Placement profile validation returned "
                        "an invalid or unsupported result."
                    ),
                },
            )

        # -------------------------------------------------
        # 2. GET NORMAL STAGE PROGRESSION RULE
        # -------------------------------------------------

        rule = STAGE_PROGRESSION.get(task.task_type)

        if rule is None:
            return _finish_progression(
                db,
                task,
                {
                    "status": "no_progression_rule",
                    "task_type": task.task_type,
                },
            )

        # -------------------------------------------------
        # 3. VALIDATE RESULT
        # -------------------------------------------------

        if not isinstance(task.result_data, dict):

            return _require_human_review(
                db,
                task,
                {
                    "status": "invalid_result",
                    "action": "needs_human_review",
                    "message": "Task result must be a JSON object.",
                },
            )

        current_stage = rule["current_stage"].value
        next_stage = rule["next_stage"].value

        if task.task_type == "evaluate_final_mock":
            outcome = _classify_final_mock_result(task.result_data)
        else:
            outcome = classify_task_result(task.result_data)

        # -------------------------------------------------
        # 4. ASSESSMENT FAILED
        # -------------------------------------------------

        if outcome == TaskOutcome.NOT_PASSED:

            # FINAL MOCK: TRAINER-CONTROLLED REASSESSMENT

            if task.task_type == "evaluate_final_mock":

                next_task, earliest_at, latest_at = (
                    _create_blocked_final_mock_reassessment(
                        db=db,
                        task=task,
                    )
                )

                return _finish_progression(
                    db,
                    task,
                    {
                        "status": "final_mock_needs_improvement",
                        "action": "await_trainer_booking",
                        "current_stage": current_stage,
                        "next_task_id": str(next_task.id),
                        "next_task_type": next_task.task_type,
                        "next_task_status": next_task.status,
                        "assessment_attempt_number": (
                            next_task.input_data[
                                "assessment_attempt_number"
                            ]
                        ),
                        "earliest_schedule_at": earliest_at.isoformat(),
                        "latest_schedule_at": latest_at.isoformat(),
                        "message": (
                            "The trainer requested improvement. "
                            "The student remains in Final Mock. "
                            "A reassessment task has been created and "
                            "is waiting for a confirmed trainer booking."
                        ),
                    },
                )

            # COMMUNICATION / TECHNICAL MOCK:
            # THREE VALID FAILURES TRIGGER TRAINER ESCALATION

            assessment = _evaluate_assessment_attempts(
                db=db,
                task=task,
            )

            if assessment["failed_attempts"] >= 3:

                return _require_human_review(
                    db,
                    task,
                    {
                        "status": "assessment_failure_limit_reached",
                        "action": "trainer_review_required",
                        "current_stage": current_stage,
                        "failed_attempts": assessment["failed_attempts"],
                        "message": (
                            "The student has reached three valid failed "
                            "assessment attempts. Trainer intervention "
                            "is required."
                        ),
                    },
                )

            # CREATE NEXT ASSESSMENT TASK

            next_task = _create_reassessment_task(
                db=db,
                task=task,
                attempt_number=assessment["total_attempts"],
            )

            return _finish_progression(
                db,
                task,
                {
                    "status": "assessment_not_passed",
                    "action": "reassessment_scheduled",
                    "current_stage": current_stage,
                    "failed_attempts": assessment["failed_attempts"],
                    "next_task_id": str(next_task.id),
                    "next_task_type": next_task.task_type,
                    "next_task_status": next_task.status,
                    "message": (
                        "The assessment was not passed. "
                        "The student remains in the current stage "
                        "and must complete another assessment."
                    ),
                },
            )

        # -------------------------------------------------
        # 5. WAITING FOR EXTERNAL ASSESSMENT
        # -------------------------------------------------

        if outcome == TaskOutcome.WAITING:

            return _wait_for_external_result(
                db,
                task,
                {
                    "status": "waiting_for_progress",
                    "action": "wait_for_external_event",
                    "outcome": outcome.value,
                    "current_stage": current_stage,
                },
            )

        # -------------------------------------------------
        # 6. TECHNICAL EXECUTION FAILURE
        # -------------------------------------------------

        if outcome == TaskOutcome.EXECUTION_FAILED:

            result = _schedule_execution_retry(
                db=db,
                task=task,
                message=(
                    task.result_data.get("message")
                    or task.result_data.get("error")
                    or "Task execution failed."
                ),
            )

            result["current_stage"] = current_stage

            return result

        # -------------------------------------------------
        # 7. ASSESSMENT RESULT NOT AVAILABLE
        # -------------------------------------------------

        if outcome == TaskOutcome.COMPLETED_UNEVALUATED:

            return _wait_for_external_result(
                db,
                task,
                {
                    "status": "assessment_result_missing",
                    "action": "wait_for_assessment_result",
                    "outcome": outcome.value,
                    "current_stage": current_stage,
                },
            )

        # -------------------------------------------------
        # 8. INVALID RESULT
        # -------------------------------------------------

        if outcome == TaskOutcome.INVALID_RESULT:

            return _require_human_review(
                db,
                task,
                {
                    "status": "invalid_result",
                    "action": "needs_human_review",
                    "outcome": outcome.value,
                    "current_stage": current_stage,
                    "message": "The task returned an invalid result.",
                },
            )

        # -------------------------------------------------
        # 9. ONLY PASSED CAN ADVANCE
        # -------------------------------------------------

        if outcome != TaskOutcome.PASSED:

            return _require_human_review(
                db,
                task,
                {
                    "status": "unknown_outcome",
                    "action": "needs_human_review",
                    "message": "The task returned an unsupported outcome.",
                },
            )

        # -------------------------------------------------
        # 10. REQUIRE THREE CONSECUTIVE PASSES
        # -------------------------------------------------

        if task.task_type in {
            "check_communication_readiness",
            "check_technical_mock_results",
        }:

            assessment = _evaluate_assessment_attempts(
                db,
                task,
            )

            if assessment["consecutive_passes"] < 3:

                next_task = _create_reassessment_task(
                    db=db,
                    task=task,
                    attempt_number=assessment["total_attempts"],
                )

                return _finish_progression(
                    db,
                    task,
                    {
                        "status": "assessment_pass_recorded",
                        "action": "next_assessment_required",
                        "current_stage": current_stage,
                        "consecutive_passes": (
                            assessment["consecutive_passes"]
                        ),
                        "required_consecutive_passes": 3,
                        "next_task_id": str(next_task.id),
                        "next_task_type": next_task.task_type,
                        "next_task_status": next_task.status,
                    },
                )

        # -------------------------------------------------
        # 11. FETCH WORKFLOW
        # -------------------------------------------------

        workflow = db.execute(
            select(StudentWorkflowDB)
            .where(
                StudentWorkflowDB.id == task.workflow_id
            )
            .with_for_update()
        ).scalar_one_or_none()

        if workflow is None:
            raise ValueError("Student workflow not found")

        workflow_stage = (
            workflow.current_stage.value
            if hasattr(workflow.current_stage, "value")
            else workflow.current_stage
        )

        # -------------------------------------------------
        # 12. ADVANCE WORKFLOW
        # -------------------------------------------------

        if workflow_stage == current_stage:

            advance_persisted_workflow(
                db=db,
                workflow_id=workflow.id,
                next_stage=rule["next_stage"],
            )

        elif workflow_stage != next_stage:

            return _require_human_review(
                db,
                task,
                {
                    "status": "unexpected_workflow_stage",
                    "action": "needs_human_review",
                    "current_stage": workflow_stage,
                    "expected_stage": current_stage,
                    "expected_next_stage": next_stage,
                    "message": (
                        "Workflow stage does not match "
                        "the progression rule."
                    ),
                },
            )

        # -------------------------------------------------
        # 13. CREATE NEXT STAGE TASK
        # -------------------------------------------------

        db.refresh(workflow)

        next_task = _get_or_create_next_task(
            db=db,
            workflow=workflow,
            task_type=rule["next_task"],
        )

        return _finish_progression(
            db,
            task,
            {
                "status": "progression_processed",
                "outcome": outcome.value,
                "current_stage": next_stage,
                "next_task_id": str(next_task.id),
                "next_task_type": next_task.task_type,
                "next_task_status": next_task.status,
            },
        )

    except Exception as error:

        db.rollback()

        failed_task = db.execute(
            select(AgentTaskDB)
            .where(AgentTaskDB.id == task_id)
            .with_for_update()
        ).scalar_one_or_none()

        if failed_task is not None:

            failed_task.progression_status = "retry_wait"
            failed_task.progression_error = str(error)

            failed_task.next_retry_at = (
                datetime.now(timezone.utc)
                + timedelta(minutes=5)
            )

            db.commit()

        raise



# ---------------------------------------------------------
# BACKWARD-COMPATIBLE FUNCTION
# ---------------------------------------------------------

def process_learning_progression(
    db: Session,
    task_id,
) -> dict:

    return process_task_progression(
        db=db,
        task_id=task_id,
    )
