
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session


class DuplicateApplicationError(Exception):
    pass


def prepare_application_submission(
    db: Session,
    student_id: UUID,
    job_posting_id: UUID,
    resume_id: UUID,
) -> dict:
    """
    Validate the student, job and JD-specific resume.
    Lock the student row to prevent concurrent duplicate submissions.
    """

    student = db.execute(
        text("""
            SELECT id
            FROM students
            WHERE id = :student_id
            FOR UPDATE
        """),
        {"student_id": student_id},
    ).mappings().first()

    if not student:
        raise ValueError("Student does not exist.")

    job = db.execute(
        text("""
            SELECT id, title, portal, url
            FROM job_postings
            WHERE id = :job_id
        """),
        {"job_id": job_posting_id},
    ).mappings().first()

    if not job:
        raise ValueError("Job posting does not exist.")

    resume = db.execute(
        text("""
            SELECT id, student_id, content, file_url
            FROM resumes
            WHERE id = :resume_id
        """),
        {"resume_id": resume_id},
    ).mappings().first()

    if not resume:
        raise ValueError("Generated resume does not exist.")

    if resume["student_id"] != student_id:
        raise ValueError("Resume does not belong to this student.")

    resume_content = resume["content"] or {}

    if str(resume_content.get("job_id")) != str(job_posting_id):
        raise ValueError(
            "Resume was not generated for this specific job posting."
        )

    existing_application = db.execute(
        text("""
            SELECT id, status
            FROM applications
            WHERE student_id = :student_id
              AND job_posting_id = :job_id
            LIMIT 1
        """),
        {
            "student_id": student_id,
            "job_id": job_posting_id,
        },
    ).mappings().first()

    if existing_application:
        raise DuplicateApplicationError(
            f"Student has already applied to this job. "
            f"Application ID: {existing_application['id']}"
        )

    return {
        "student_id": str(student_id),
        "job_id": str(job_posting_id),
        "resume_id": str(resume_id),
        "job_title": job["title"],
        "portal": job["portal"],
        "job_url": job["url"],
        "resume_url": resume["file_url"],
    }


def record_confirmed_application(
    db: Session,
    student_id: UUID,
    job_posting_id: UUID,
    resume_id: UUID,
    portal: str,
) -> dict:
    """
    Persist an application only after portal confirmation.
    The caller/worker controls the transaction and commit.
    """

    application_id = uuid4()

    db.execute(
        text("""
            INSERT INTO applications (
                id,
                student_id,
                job_posting_id,
                drive_id,
                resume_id,
                portal,
                status,
                tracked_by,
                applied_at,
                status_at
            )
            VALUES (
                :id,
                :student_id,
                :job_id,
                NULL,
                :resume_id,
                :portal,
                'applied',
                'central_placement_agent',
                NOW(),
                NOW()
            )
        """),
        {
            "id": application_id,
            "student_id": student_id,
            "job_id": job_posting_id,
            "resume_id": resume_id,
            "portal": portal,
        },
    )

    return {
        "application_id": str(application_id),
        "student_id": str(student_id),
        "job_id": str(job_posting_id),
        "resume_id": str(resume_id),
        "status": "applied",
        "portal": portal,
    }
