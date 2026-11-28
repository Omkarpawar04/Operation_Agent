from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update, func, or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from db.models import (
    AgentTaskDB,
    StudentWorkflowDB,
    AgentAIRecommendationDB,
)

from ai.decision_service import DecisionService

ASSESSMENT_TASKS = {
    "check_communication_readiness",
    "check_technical_mock_results",
    "evaluate_final_mock",
}



def analyze_completed_assessment(
    db: Session,
    task_id,
) -> dict:

    task = db.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.id == task_id
        )
    ).scalar_one_or_none()

    if task is None:
        raise ValueError("Task not found")

    if task.status != "succeeded":
        return {"status": "task_not_succeeded"}

    if task.task_type not in ASSESSMENT_TASKS:
        return {"status": "not_an_assessment_task"}

    assessment_result = task.result_data or {}

    if not isinstance(assessment_result, dict) or not assessment_result:
        return {"status": "assessment_result_missing"}

    workflow = db.execute(
        select(StudentWorkflowDB).where(
            StudentWorkflowDB.id == task.workflow_id
        )
    ).scalar_one_or_none()

    if workflow is None:
        raise ValueError("Student workflow not found")

    # STEP 1: Try creating a new processing record.
    claim_id = db.execute(
        insert(AgentAIRecommendationDB)
        .values(
            task_id=task.id,
            status="processing",
            model_name="gemini-3.5-flash",
        )
        .on_conflict_do_nothing(
            index_elements=["task_id"]
        )
        .returning(AgentAIRecommendationDB.id)
    ).scalar_one_or_none()

    db.commit()

    # STEP 2: Handle an existing recommendation record.
    if claim_id is None:

        recommendation = db.execute(
            select(AgentAIRecommendationDB).where(
                AgentAIRecommendationDB.task_id == task.id
            )
        ).scalar_one()

        # Never regenerate a completed recommendation.
        if recommendation.status == "completed":
            return {
                "status": "already_analyzed",
                "recommendation": recommendation.recommendation_data,
            }

        stale_before = (
            datetime.now(timezone.utc) - timedelta(minutes=5)
        )

        # A recent processing record may belong to another worker.
        if recommendation.status == "processing":
            if (
                recommendation.updated_at
                and recommendation.updated_at > stale_before
            ):
                return {"status": "analysis_in_progress"}

        # STEP 3: Atomically claim a failed, pending,
        # or stale processing record.
        claim_id = db.execute(
            update(AgentAIRecommendationDB)
            .where(
                AgentAIRecommendationDB.task_id == task.id,
                or_(
                    AgentAIRecommendationDB.status.in_(
                        ["failed", "pending"]
                    ),
                    (
                        (AgentAIRecommendationDB.status == "processing")
                        & (
                            AgentAIRecommendationDB.updated_at
                            <= stale_before
                        )
                    ),
                ),
            )
            .values(
                status="processing",
                error_message=None,
                updated_at=func.now(),
            )
            .returning(AgentAIRecommendationDB.id)
        ).scalar_one_or_none()

        db.commit()

        if claim_id is None:
            return {"status": "analysis_in_progress"}

    # STEP 4: Call Gemini outside the database transaction.
    try:
        decision_service = DecisionService()

        result = decision_service.analyze_assessment(
            task_type=task.task_type,
            current_stage=workflow.current_stage,
            assessment_result=assessment_result,
        )

        # STEP 5: Save the recommendation.
        recommendation = db.execute(
            select(AgentAIRecommendationDB).where(
                AgentAIRecommendationDB.task_id == task.id
            )
        ).scalar_one()

        recommendation.status = "completed"
        recommendation.recommendation_data = result
        recommendation.model_name = decision_service.gemini.model
        recommendation.error_message = None

        db.commit()

        return {
            "status": "completed",
            "task_id": str(task.id),
            "recommendation": result,
        }

    except Exception as error:
        db.rollback()

        recommendation = db.execute(
            select(AgentAIRecommendationDB).where(
                AgentAIRecommendationDB.task_id == task.id
            )
        ).scalar_one_or_none()

        if recommendation is not None:
            recommendation.status = "failed"
            recommendation.error_message = str(error)
            db.commit()

        raise
