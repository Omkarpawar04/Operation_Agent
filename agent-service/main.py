
from uuid import UUID

from fastapi import FastAPI, HTTPException
from services.job_application_service import (
    create_job_application_pipeline_tasks,
)
from pydantic import BaseModel

from database import SessionLocal
from services.workflow_service import get_or_create_workflow

from workflow.models import StudentWorkflow
from workflow.stages import StudentStage
from workflow.states import WorkflowStatus

from services.event_service import create_event

from agent.orchestrator import process_student

from db.models import AgentTaskDB, AssessmentAttemptDB, StudentWorkflowDB
from sqlalchemy import select

from sqlalchemy import text, select

from sqlalchemy import select, func
from services.progression_service import _classify_final_mock_result

from agent.result_handler import classify_task_result, TaskOutcome

from services.human_intervention_service import (
    resolve_task_for_retry,
    resolve_task_as_completed,
)

from db.models import AgentExecutionLog

app = FastAPI(
    title="Central Placement Agent",
    description="AI-powered student placement workflow orchestration service",
    version="1.0.0"
)


# Request model
class StudentRequest(BaseModel):
    student_id: UUID


class TopicCompletedRequest(BaseModel):
    batch_id: UUID
    module_id: UUID
    completed_by: UUID | None = None

class AssessmentResultRequest(BaseModel):
    task_id: UUID
    result: dict

class JobApplicationRequest(BaseModel):
    student_id: UUID
    job_id: UUID
    job_details: dict
    student_profile: dict | None = None

class HumanRetryRequest(BaseModel):
    resolution_notes: str
    updated_input_data: dict | None = None
    resolved_by: str | None = None


class HumanResolveRequest(BaseModel):
    result_data: dict
    resolution_notes: str
    resolved_by: str | None = None

@app.get("/")
def home():
    return {
        "message": "Central Placement Agent is running",
        "status": "active"
    }


@app.get("/health")
def health_check():
    return {
        "service": "central-placement-agent",
        "status": "healthy"
    }


# Process a student's placement workflow
@app.post("/students/process")
def process_student_workflow(request: StudentRequest):

    db = SessionLocal()

    try:
        # Step 1: Retrieve or create the workflow in PostgreSQL
        db_workflow = get_or_create_workflow(
            db=db,
            student_id=request.student_id
        )

        db.commit()
        db.refresh(db_workflow)

        # Step 2: Convert database model into workflow object
        student = StudentWorkflow(
            student_id=str(db_workflow.student_id),
            workflow_id=str(db_workflow.id),
            current_stage=StudentStage(db_workflow.current_stage),
            status=WorkflowStatus(db_workflow.status),
            created_at=db_workflow.created_at,
            updated_at=db_workflow.updated_at
        )

        # Step 3: Ask the orchestrator for the next action
        result = process_student(student, db=db)

        return result

    except ValueError as error:
        raise HTTPException(
            status_code=404,
            detail=str(error)
        )

    finally:
        db.close()


@app.post("/events/topic-completed")
def receive_topic_completed_event(request: TopicCompletedRequest):

    db = SessionLocal()

    try:
        event = create_event(
            db=db,
            event_type="topic_completed",
            batch_id=request.batch_id,
            module_id=request.module_id,
            completed_by=request.completed_by
        )

        return {
            "success": True,
            "message": "Topic completion event received",
            "event_id": str(event.id),
            "processed": event.processed
        }

    finally:
        db.close()


@app.post("/assessments/result")
def receive_assessment_result(request: AssessmentResultRequest):
    db = SessionLocal()

    try:
        task = db.execute(
            select(AgentTaskDB)
            .where(AgentTaskDB.id == request.task_id)
            .with_for_update()
        ).scalar_one_or_none()

        if task is None:
            raise HTTPException(
                status_code=404,
                detail="Assessment task not found"
            )

        allowed_tasks = {
            "check_communication_readiness",
            "check_technical_mock_results",
            "evaluate_final_mock",
        }

        if task.task_type not in allowed_tasks:
            raise HTTPException(
                status_code=400,
                detail="Unsupported assessment task"
            )

        if task.status != "succeeded":
            raise HTTPException(
                status_code=409,
                detail="Assessment task has not completed execution"
            )

        # A callback is accepted only while awaiting its result.
        if task.progression_status != "waiting":
            raise HTTPException(
                status_code=409,
                detail="Task is not waiting for an assessment result"
            )

        if not isinstance(request.result, dict) or not request.result:
            raise HTTPException(
                status_code=422,
                detail="Assessment result must be a non-empty JSON object"
            )

        # Only valid assessment decisions count as attempts.
        if task.task_type == "evaluate_final_mock":
            outcome = _classify_final_mock_result(request.result)
        else:
            outcome = classify_task_result(request.result)
            
        if outcome not in {
            TaskOutcome.PASSED,
            TaskOutcome.NOT_PASSED
        }:
            raise HTTPException(
                status_code=422,
                detail="Result does not contain a valid assessment decision"
            )

        # Prevent duplicate assessment submissions for this task.
        existing_attempt = db.execute(
            select(AssessmentAttemptDB).where(
                AssessmentAttemptDB.task_id == task.id
            )
        ).scalar_one_or_none()

        if existing_attempt is not None:
            raise HTTPException(
                status_code=409,
                detail="An assessment result has already been recorded"
            )
        workflow = db.execute(
            select(StudentWorkflowDB)
            .where(StudentWorkflowDB.id == task.workflow_id)
            .with_for_update()
        ).scalar_one_or_none()

        if workflow is None:
            raise HTTPException(
            status_code=404,
            detail="Student workflow not found"
            )
        # Count valid attempts for this workflow and assessment stage.
        previous_attempts = db.execute(
            select(func.count(AssessmentAttemptDB.id)).where(
                AssessmentAttemptDB.workflow_id == task.workflow_id,
                AssessmentAttemptDB.task_type == task.task_type
            )
        ).scalar_one()

        attempt_number = previous_attempts + 1

        attempt = AssessmentAttemptDB(
            workflow_id=task.workflow_id,
            task_id=task.id,
            task_type=task.task_type,
            attempt_number=attempt_number,
            outcome=outcome.value,
            result_data=request.result
        )

        db.add(attempt)

        task.result_data = request.result
        task.progression_status = "pending"
        task.progression_error = None

        db.commit()

        return {
            "success": True,
            "message": "Assessment result recorded",
            "task_id": str(task.id),
            "attempt_number": attempt_number,
            "outcome": outcome.value,
            "progression_status": "pending"
        }

    except HTTPException:
        db.rollback()
        raise

    except Exception as error:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Failed to save assessment result: {str(error)}"
        )

    finally:
        db.close()





@app.post("/jobs/apply")
def create_job_application(request: JobApplicationRequest):
    db = SessionLocal()

    try:
        # 1. Validate selected job details.
        job_details = dict(request.job_details)
        job_details["job_id"] = str(request.job_id)

        job_title = job_details.get("title")
        portal = job_details.get("portal")
        job_url = job_details.get("url")

        if not job_title or not portal:
            raise HTTPException(
                status_code=422,
                detail="Job title and portal are required."
            )

        # 2. Register the selected job in our database.
        db.execute(
            text("""
                INSERT INTO job_postings (
                    id,
                    title,
                    portal,
                    location,
                    url,
                    created_at
                )
                VALUES (
                    :job_id,
                    :title,
                    :portal,
                    :location,
                    :url,
                    NOW()
                )
                ON CONFLICT (id) DO NOTHING
            """),
            {
                "job_id": request.job_id,
                "title": job_title,
                "portal": portal,
                "location": job_details.get("location"),
                "url": job_url,
            },
        )

        # 3. Verify the registered job.
        registered_job = db.execute(
            text("""
                SELECT id, title, portal, url
                FROM job_postings
                WHERE id = :job_id
            """),
            {"job_id": request.job_id},
        ).mappings().first()

        if registered_job is None:
            raise RuntimeError(
                "Selected job could not be registered."
            )

        if (
            registered_job["title"] != job_title
            or registered_job["portal"] != portal
        ):
            raise HTTPException(
                status_code=409,
                detail="Job ID already exists with different job details."
            )

        # 4. Get or create the student's workflow.
        workflow = get_or_create_workflow(
            db=db,
            student_id=request.student_id,
        )

        # 5. Prepare student profile.
        student_profile = request.student_profile or {
            "student_id": str(request.student_id),
        }

        student_profile["student_id"] = str(request.student_id)

        # 6. Prepare selected job.
        selected_job = {
            "job_id": str(request.job_id),
            "eligible": True,
            "job_details": job_details,
        }

        # 7. Create resume optimization and application tasks.
        pipeline_tasks = create_job_application_pipeline_tasks(
            db=db,
            workflow_id=workflow.id,
            student_profile=student_profile,
            matching_jobs=[selected_job],
        )

        # 8. Prevent new pipelines for placed students.
        if not pipeline_tasks:
            current_status = db.execute(
                select(StudentWorkflowDB.status).where(
                    StudentWorkflowDB.id == workflow.id
                )
            ).scalar_one()

            if current_status == "placed":
                raise HTTPException(
                    status_code=409,
                    detail={
                        "success": False,
                        "message": (
                            "Student is already placed. "
                            "No new job application pipeline can be created."
                        ),
                        "workflow_status": "placed",
                    },
                )

        # 9. Retrieve tasks for this selected job.
        tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type.in_([
                    "optimize_resume_for_job",
                    "submit_job_application",
                ]),
                AgentTaskDB.input_data["job_id"].astext
                == str(request.job_id),
            )
        ).scalars().all()

        task_map = {
            task.task_type: task
            for task in tasks
        }

        resume_task = task_map.get("optimize_resume_for_job")
        application_task = task_map.get("submit_job_application")

        if resume_task is None or application_task is None:
            raise RuntimeError(
                "Could not create the complete job application pipeline."
            )

        # 10. Return pipeline information.
        return {
            "success": True,
            "message": "Job application pipeline created.",
            "student_id": str(request.student_id),
            "job_id": str(request.job_id),
            "job_title": job_title,
            "workflow_id": str(workflow.id),
            "tasks": {
                "resume_optimization": {
                    "task_id": str(resume_task.id),
                    "status": resume_task.status,
                },
                "job_application": {
                    "task_id": str(application_task.id),
                    "status": application_task.status,
                },
            },
            "application_status": "pending",
            "portal_submission": "not_started",
        }

    except HTTPException:
        db.rollback()
        raise

    except ValueError as error:
        db.rollback()
        raise HTTPException(
            status_code=422,
            detail=str(error),
        )

    except Exception as error:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Failed to create job application pipeline: {str(error)}",
        )

    finally:
        db.close()



@app.get("/students/{student_id}/applications/{application_id}/resume")
def get_submitted_application_resume(
    student_id: UUID,
    application_id: UUID,
):
    db = SessionLocal()

    try:
        result = db.execute(
            text("""
                SELECT
                    a.id AS application_id,
                    a.student_id,
                    a.job_posting_id,
                    a.resume_id,
                    a.status AS application_status,
                    a.portal,
                    r.version AS resume_version,
                    r.file_url,
                    r.content AS resume_content,
                    r.created_at AS resume_created_at,
                    j.title AS job_title
                FROM applications a
                JOIN resumes r
                    ON r.id = a.resume_id
                JOIN job_postings j
                    ON j.id = a.job_posting_id
                WHERE a.id = :application_id
                  AND a.student_id = :student_id
                LIMIT 1
            """),
            {
                "application_id": application_id,
                "student_id": student_id,
            },
        ).mappings().first()

        if result is None:
            raise HTTPException(
                status_code=404,
                detail="Application or submitted resume not found.",
            )

        resume_content = result["resume_content"] or {}

        return {
            "success": True,
            "application": {
                "application_id": str(result["application_id"]),
                "job_title": result["job_title"],
                "application_status": result["application_status"],
                "portal": result["portal"],
            },
            "resume": {
                "resume_id": str(result["resume_id"]),
                "version": result["resume_version"],
                "pdf_url": resume_content.get("pdf_url"),
                "docx_url": resume_content.get("docx_url"),
                "file_url": result["file_url"],
                "created_at": result["resume_created_at"],
            },
        }

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to retrieve submitted resume: {str(error)}",
        )

    finally:
        db.close()




def human_service_error_status(error: ValueError) -> int:
    message = str(error)

    if message == "Task not found":
        return 404

    if "Only tasks with status" in message:
        return 409

    return 422


@app.get("/admin/tasks/needs-human")
def get_tasks_needing_human_intervention(limit: int = 100):
    if limit < 1 or limit > 500:
        raise HTTPException(
            status_code=422,
            detail="Limit must be between 1 and 500",
        )

    db = SessionLocal()

    try:
        tasks = db.execute(
            select(AgentTaskDB)
            .where(AgentTaskDB.status == "needs_human")
            .order_by(AgentTaskDB.updated_at.asc())
            .limit(limit)
        ).scalars().all()

        return {
            "success": True,
            "count": len(tasks),
            "tasks": [
                {
                    "task_id": str(task.id),
                    "workflow_id": str(task.workflow_id),
                    "task_type": task.task_type,
                    "status": task.status,
                    "attempt_count": task.attempt_count,
                    "max_attempts": task.max_attempts,
                    "input_data": task.input_data,
                    "error_message": task.error_message,
                    "created_at": task.created_at,
                    "updated_at": task.updated_at,
                }
                for task in tasks
            ],
        }

    finally:
        db.close()


@app.get("/admin/tasks/{task_id}/history")
def get_task_execution_history(task_id: UUID):
    db = SessionLocal()

    try:
        task = db.get(AgentTaskDB, task_id)

        if task is None:
            raise HTTPException(
                status_code=404,
                detail="Task not found",
            )

        logs = db.execute(
            select(AgentExecutionLog)
            .where(AgentExecutionLog.task_id == task_id)
            .order_by(AgentExecutionLog.created_at.asc())
        ).scalars().all()

        return {
            "success": True,
            "task_id": str(task.id),
            "task_type": task.task_type,
            "current_status": task.status,
            "history": [
                {
                    "log_id": str(log.id),
                    "action": log.action,
                    "status": log.status,
                    "details": log.details,
                    "created_at": log.created_at,
                }
                for log in logs
            ],
        }

    finally:
        db.close()


@app.post("/admin/tasks/{task_id}/retry")
def retry_task_after_human_intervention(
    task_id: UUID,
    request: HumanRetryRequest,
):
    db = SessionLocal()

    try:
        task = resolve_task_for_retry(
            db=db,
            task_id=task_id,
            resolution_notes=request.resolution_notes,
            updated_input_data=request.updated_input_data,
            resolved_by=request.resolved_by,
        )

        return {
            "success": True,
            "message": "Human-approved task retry recorded.",
            "task_id": str(task.id),
            "status": task.status,
            "attempt_count": task.attempt_count,
        }

    except ValueError as error:
        db.rollback()

        raise HTTPException(
            status_code=human_service_error_status(error),
            detail=str(error),
        )

    except Exception as error:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Failed to approve task retry.",
        )

    finally:
        db.close()


@app.post("/admin/tasks/{task_id}/resolve")
def resolve_task_after_human_verification(
    task_id: UUID,
    request: HumanResolveRequest,
):
    db = SessionLocal()

    try:
        task = resolve_task_as_completed(
            db=db,
            task_id=task_id,
            result_data=request.result_data,
            resolution_notes=request.resolution_notes,
            resolved_by=request.resolved_by,
        )

        return {
            "success": True,
            "message": "Task completion verified by human.",
            "task_id": str(task.id),
            "status": task.status,
            "result_data": task.result_data,
        }

    except ValueError as error:
        db.rollback()

        raise HTTPException(
            status_code=human_service_error_status(error),
            detail=str(error),
        )

    except Exception:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Failed to resolve task.",
        )

    finally:
        db.close()
