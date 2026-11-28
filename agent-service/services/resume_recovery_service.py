
from copy import deepcopy
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from db.models import AgentTaskDB
from services.dependency_service import get_task_readiness


def reactivate_resume_optimization_task(
    db: Session,
    student_id: UUID,
    original_resume: dict,
) -> dict:
    """
    Reactivate blocked resume optimization tasks after
    the ERP provides the student's original resume reference.

    The ERP remains responsible for providing the resume.
    """

    resume_id = original_resume.get("resume_id")
    file_url = original_resume.get("file_url")

    if not resume_id or not file_url:
        raise ValueError(
            "original_resume must contain resume_id and file_url"
        )

    try:
        resume_uuid = UUID(str(resume_id))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("Invalid original resume ID.")

    # Verify that the original resume belongs to this student.
    resume = db.execute(
        text("""
            SELECT id, student_id, version, file_url
            FROM resumes
            WHERE id = :resume_id
              AND student_id = :student_id
              AND file_url = :file_url
              AND COALESCE(content->>'source', '')
                  <> 'central_placement_agent'
        """),
        {
            "resume_id": resume_uuid,
            "student_id": student_id,
            "file_url": file_url,
        },
    ).mappings().first()

    if resume is None:
        raise ValueError(
            "Original resume not found or does not belong "
            "to this student."
        )

    # Find all blocked resume optimization tasks.
    statement = (
        select(AgentTaskDB)
        .where(
            AgentTaskDB.task_type == "optimize_resume_for_job",
            AgentTaskDB.status == "blocked",
        )
        .order_by(AgentTaskDB.created_at.asc())
        .with_for_update()
    )

    tasks = db.execute(statement).scalars().all()

    recovered_tasks = []
    still_blocked_tasks = []

    for task in tasks:
        input_data = task.input_data or {}

        if str(input_data.get("student_id")) != str(student_id):
            continue

        # Only recover tasks blocked due to a missing original resume.
        if not (
            task.error_message
            and "No original resume file found" in task.error_message
        ):
            continue

        updated_input = deepcopy(input_data)

        updated_input["original_resume"] = {
            "resume_id": str(resume["id"]),
            "student_id": str(student_id),
            "file_url": resume["file_url"],
            "version": resume["version"],
        }

        task.input_data = updated_input

        task.error_message = None
        task.next_retry_at = None
        task.claimed_at = None
        task.heartbeat_at = None
        task.lease_expires_at = None

        readiness = get_task_readiness(db, task.id)

        if readiness["is_blocked"]:
            task.status = "blocked"
            task.error_message = (
                "Task blocked because a prerequisite cannot proceed."
            )
            still_blocked_tasks.append(str(task.id))

        elif readiness["is_ready"]:
            task.status = "ready"
            recovered_tasks.append(str(task.id))

        else:
            task.status = "pending"
            recovered_tasks.append(str(task.id))

    if not recovered_tasks and not still_blocked_tasks:
        raise ValueError(
            "No recoverable missing-resume tasks found "
            f"for student {student_id}"
        )

    db.commit()

    return {
        "student_id": str(student_id),
        "resume_id": str(resume_uuid),
        "recovered_tasks": recovered_tasks,
        "still_blocked_tasks": still_blocked_tasks,
        "recovered_count": len(recovered_tasks),
        "message": "Resume recovery processed successfully.",
    }
