import threading

from database import SessionLocal

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import (
    AgentTaskDB,
    AgentExecutionLog,
    AgentTaskDependencyDB,
)
from agent.task_executor import execute_task

from services.task_service import handle_task_failure, log_task_execution

from datetime import datetime, timezone, timedelta
from sqlalchemy import or_, and_
from services.dependency_service import promote_ready_tasks
from services.progression_service import process_task_progression
from services.job_application_service import (
    create_job_application_pipeline_tasks,
)

from services.resume_repository import OriginalResumeNotFoundError

def claim_next_task(
    db: Session,
    workflow_id
) -> AgentTaskDB | None:

    current_time = datetime.now(timezone.utc)

    # 1. Promote pending tasks whose dependencies have succeeded.
    promote_ready_tasks(
        db=db,
        workflow_id=workflow_id
    )

    # 2. Select only READY tasks or tasks whose retry time has arrived.
    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow_id,
            or_(
                AgentTaskDB.status == "ready",
                and_(
                    AgentTaskDB.status == "retry_wait",
                    AgentTaskDB.next_retry_at <= current_time
                )
            )
        )
        .order_by(AgentTaskDB.created_at.asc())
        .limit(1)
        .with_for_update(skip_locked=True)
    )

    task = db.execute(statement).scalar_one_or_none()

    if task is None:
        db.commit()
        return None

    # 3. Claim the task.
    task.status = "running"

    task.claimed_at = current_time
    task.heartbeat_at = current_time
    task.lease_expires_at = current_time + timedelta(minutes=5)

    log = AgentExecutionLog(
        task_id=task.id,
        action="task_claimed",
        status="running",
        details="Worker claimed a ready or retryable task"
    )

    db.add(log)
    db.commit()
    db.refresh(task)

    return task



def transfer_resume_result_to_application_tasks(
    db: Session,
    resume_task: AgentTaskDB,
) -> int:
    """
    Transfer the saved JD-specific resume to dependent
    application tasks.
    """

    if resume_task.task_type != "optimize_resume_for_job":
        return 0

    resume_result = resume_task.result_data or {}

    # The database resume ID is mandatory.
    resume_id = resume_result.get("resume_id")

    # A generated file URL is mandatory.
    resume_url = (
        resume_result.get("pdf_url")
        or resume_result.get("docx_url")
    )

    if not resume_id:
        raise ValueError(
            "Resume optimization result is missing database resume_id."
        )

    if not resume_url:
        raise ValueError(
            "Resume optimization result is missing generated resume URL."
        )

    dependent_tasks = db.execute(
        select(AgentTaskDB)
        .join(
            AgentTaskDependencyDB,
            AgentTaskDependencyDB.task_id == AgentTaskDB.id,
        )
        .where(
            AgentTaskDependencyDB.depends_on_task_id == resume_task.id,
            AgentTaskDB.task_type == "submit_job_application",
        )
        .with_for_update()
    ).scalars().all()

    transferred_count = 0

    for application_task in dependent_tasks:
        application_input = dict(application_task.input_data or {})

        # Keep the complete optimization result for reference.
        application_input["resume_result"] = resume_result

        # Our database resume record, not the optimizer ID.
        application_input["resume_id"] = resume_id

        # External optimizer ID, useful for tracing.
        application_input["generated_resume_id"] = (
            resume_result.get("generated_resume_id")
        )

        application_input["generated_resume_url"] = resume_url

        application_input["resume_version"] = (
            resume_result.get("resume_version")
        )

        application_input["original_resume_id"] = (
            resume_result.get("original_resume_id")
        )

        application_task.input_data = application_input

        transferred_count += 1

    return transferred_count




def execute_claimed_task(db: Session, task: AgentTaskDB) -> dict:

    if task is None:
        raise ValueError("Task does not exist")

    if task.status != "running":
        raise ValueError(
            f"Task must be running before execution. Current status: {task.status}"
        )

    stop_event = threading.Event()

    heartbeat_thread = threading.Thread(
        target=run_heartbeat,
        args=(task.id, stop_event),
        daemon=True
    )

    heartbeat_thread.start()

    
    try:
        # 1. Execute the task
        result = execute_task(
            task_type=task.task_type,
            input_data=task.input_data,
            db=db
        )

        # 2. Save successful execution result
        task.status = "succeeded"
        task.result_data = result
        task.error_message = None
        task.next_retry_at = None

        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        # Transfer optimized resume result to dependent application tasks
        transferred_applications = 0

        if task.task_type == "optimize_resume_for_job":
            transferred_applications = (
                transfer_resume_result_to_application_tasks(
                    db=db,
                    resume_task=task,
                )
            )

        log = AgentExecutionLog(
            task_id=task.id,
            action="task_completed",
            status="succeeded",
            details="Task executed successfully"
        )

        db.add(log)
        db.commit()
        db.refresh(task)

        if transferred_applications:
            print(
                f"Resume result transferred to "
                f"{transferred_applications} application task(s)"
            )

        # 3. Create job-specific tasks after matching
        pipeline_result = None

        if task.task_type == "fetch_matching_jobs":
            pipeline_result = create_job_application_pipeline_tasks(
                db=db,
                workflow_id=task.workflow_id,
                student_profile=task.input_data.get("student_profile", {}),
                matching_jobs=task.result_data.get("matching_jobs", []),
            )

        # 4. Handle workflow progression
        progression_result = None

        if task.task_type in {
            "optimize_resume_for_job",
            "submit_job_application",
        }:
            task.progression_status = "processed"

            progression_result = {
                "status": "not_required",
                "reason": (
                    "Job-specific resume optimization"
                    if task.task_type == "optimize_resume_for_job"
                    else "Job-specific application submission"
                )
            }

            db.commit()

        else:
            try:
                progression_result = process_task_progression(
                    db=db,
                    task_id=task.id
                )

                print("Progression result:", progression_result)

            except Exception as error:
                db.rollback()

                print(
                    f"Error occurred while processing task progression "
                    f"for {task.id}: {error}"
                )

        # 5. Return execution response
        return {
            "task_id": str(task.id),
            "task_type": task.task_type,
            "status": task.status,
            "result": task.result_data,
            "progression": progression_result,
            "job_application_pipeline": pipeline_result,
            "transferred_applications": transferred_applications,
        }



    except OriginalResumeNotFoundError as error:
        db.rollback()

        task.status = "blocked"
        task.error_message = str(error)
        task.next_retry_at = None

        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        db.add(
            AgentExecutionLog(
                task_id=task.id,
                action="original_resume_missing",
                status="blocked",
                details=str(error),
            )
        )

        db.commit()
        db.refresh(task)

        return {
            "task_id": str(task.id),
            "task_type": task.task_type,
            "status": task.status,
            "reason": "original_resume_missing",
            "message": str(error),
        }

    except Exception as error:
        db.rollback()

        updated_task = handle_task_failure(
            db=db,
            task_id=task.id,
            error_message=str(error),
            retry_delay_minutes=5
        )

        log_task_execution(
            db=db,
            task_id=updated_task.id,
            action="task_execution_failed",
            status=updated_task.status,
            details=str(error)
        )

        return {
            "task_id": str(updated_task.id),
            "status": updated_task.status,
            "attempt_count": updated_task.attempt_count,
            "error": str(error)
        }

    finally:
        stop_event.set()
        heartbeat_thread.join(timeout=5)



def renew_task_lease(
    db: Session,
    task_id
) -> bool:
    """
    Extend the lease of a currently running task.
    """

    current_time = datetime.now(timezone.utc)

    task = db.execute(
        select(AgentTaskDB)
        .where(
            AgentTaskDB.id == task_id,
            AgentTaskDB.status == "running"
        )
        .with_for_update()
    ).scalar_one_or_none()

    if task is None:
        return False

    task.heartbeat_at = current_time
    task.lease_expires_at = current_time + timedelta(minutes=5)

    db.commit()

    return True

def run_heartbeat(task_id, stop_event):
    """
    Periodically renew a running task's lease.
    Uses a separate database session.
    """

    while not stop_event.wait(60):
        db = SessionLocal()

        try:
            renewed = renew_task_lease(
                db=db,
                task_id=task_id
            )

            if not renewed:
                # Task is no longer running.
                break

        except Exception as error:
            db.rollback()
            print(f"Heartbeat failed for task {task_id}: {error}")

        finally:
            db.close()