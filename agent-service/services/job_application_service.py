
from uuid import UUID

from sqlalchemy.orm import Session

from services.task_service import create_task
from sqlalchemy import select
from db.models import AgentTaskDB
from services.dependency_service import add_task_dependency
from db.models import (
    AgentTaskDB,
    AgentTaskDependencyDB,
    StudentWorkflowDB,
)

DAILY_APPLICATION_LIMIT = 5
MINIMUM_MATCH_SCORE = 70

def create_job_resume_tasks(
    db: Session,
    workflow_id: UUID,
    student_profile: dict,
    matching_jobs: list[dict],
) -> list[dict]:
    """
    Create one resume-optimization task per eligible job.
    Each job gets its own task and deduplication key.
    """

    workflow = db.execute(
    select(StudentWorkflowDB)
    .where(StudentWorkflowDB.id == workflow_id)
    .with_for_update()
).scalar_one_or_none()

    if workflow is None:
        raise ValueError("Student workflow not found")

    if workflow.status == "placed":
        return []

    if not isinstance(student_profile, dict):
        raise ValueError("Student profile must be a dictionary")

    if not isinstance(matching_jobs, list):
        raise ValueError("Matching jobs must be a list")

    created_tasks = []

    for matched_job in matching_jobs:
        job_details = matched_job.get("job_details")

        if not isinstance(job_details, dict):
            raise ValueError("Complete job details are required")

        job_id = matched_job.get("job_id") or job_details.get("job_id")

        if not job_id:
            raise ValueError("Job ID is required for resume optimization")

        if not matched_job.get("eligible"):
            continue

        task = create_task(
            db=db,
            workflow_id=workflow_id,
            task_type="optimize_resume_for_job",
            input_data={
                "student_id": str(
                    student_profile.get("student_id", "")
                ),
                "job_id": str(job_id),
                "job_details": job_details,
                "student_profile": student_profile,
            },
            deduplication_key=str(job_id),
        )

        created_tasks.append({
            "task_id": str(task.id),
            "task_type": task.task_type,
            "job_id": str(job_id),
            "status": task.status,
        })

    return created_tasks


def _get_or_create_job_task(
    db: Session,
    workflow_id: UUID,
    task_type: str,
    job_id: str,
    input_data: dict,
) -> AgentTaskDB:

    existing = db.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow_id,
            AgentTaskDB.task_type == task_type,
            AgentTaskDB.input_data["deduplication_key"].astext == job_id,
        )
    ).scalar_one_or_none()

    if existing:
        return existing

    return create_task(
        db=db,
        workflow_id=workflow_id,
        task_type=task_type,
        input_data=input_data,
        deduplication_key=job_id,
        commit=False,
    )




def create_job_application_pipeline_tasks(
    db: Session,
    workflow_id: UUID,
    student_profile: dict,
    matching_jobs: list[dict],
) -> list[dict]:

    if not isinstance(student_profile, dict):
        raise ValueError("Student profile must be a dictionary")

    if not isinstance(matching_jobs, list):
        raise ValueError("Matching jobs must be a list")

    student_id = student_profile.get("student_id")

    if not student_id:
        raise ValueError("Student ID is required")

    try:
        workflow = db.execute(
            select(StudentWorkflowDB)
            .where(StudentWorkflowDB.id == workflow_id)
            .with_for_update()
        ).scalar_one_or_none()

        if workflow is None:
            raise ValueError("Student workflow not found")

        if workflow.status == "placed":
            return []

        eligible_jobs = sorted(
            [
                job for job in matching_jobs
                if job.get("eligible") is True
            ],
            key=lambda job: float(job.get("match_score") or 0),
            reverse=True,
        )

        selected_jobs = eligible_jobs[:DAILY_APPLICATION_LIMIT]

        pipeline_tasks = []

        for matched_job in selected_jobs:

            job_details = matched_job.get("job_details")

            if not isinstance(job_details, dict):
                raise ValueError("Job details are required")

            job_id = matched_job.get("job_id") or job_details.get("job_id")

            if not job_id:
                raise ValueError("Job ID is required")

            job_id = str(job_id)

            common_input = {
                "student_id": str(student_id),
                "job_id": job_id,
                "job_details": job_details,
                "student_profile": student_profile,
            }

            resume_task = _get_or_create_job_task(
                db=db,
                workflow_id=workflow_id,
                task_type="optimize_resume_for_job",
                job_id=job_id,
                input_data=common_input,
            )

            application_input = {
                **common_input,
                "resume_task_id": str(resume_task.id),
            }

            application_task = _get_or_create_job_task(
                db=db,
                workflow_id=workflow_id,
                task_type="submit_job_application",
                job_id=job_id,
                input_data=application_input,
            )

            if application_task.status == "pending":
                add_task_dependency(
                    db=db,
                    task_id=application_task.id,
                    depends_on_task_id=resume_task.id,
                )

            pipeline_tasks.append({
                "job_id": job_id,
                "resume_task_id": str(resume_task.id),
                "resume_task_status": resume_task.status,
                "application_task_id": str(application_task.id),
                "application_task_status": application_task.status,
            })

        # Commit the complete batch once.
        db.commit()
        

        return pipeline_tasks

    except Exception:
        db.rollback()
        raise
