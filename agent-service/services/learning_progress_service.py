
from sqlalchemy import select, text, func
from sqlalchemy.orm import Session

from db.models import LearningProgressThresholdDB
import uuid
from datetime import datetime, timezone

from db.models import (
    LearningProgressThresholdDB,
    StudentTopicCompletionDB
)


# Default threshold when a course has no custom configuration
DEFAULT_REQUIRED_TOPICS = 5


def get_course_threshold(db: Session, course_id):
    """
    Retrieve the required topic-completion threshold
    for a course.

    If no custom threshold exists, use the default.
    """

    threshold = db.execute(
        select(LearningProgressThresholdDB).where(
            LearningProgressThresholdDB.course_id == course_id
        )
    ).scalar_one_or_none()

    if threshold:
        return threshold.required_topics

    return DEFAULT_REQUIRED_TOPICS


def get_student_course(db: Session, student_id):
    """
    Find the course assigned to a student
    through their current batch.

    Returns:
        Course UUID if available.
        None if the student has no batch or course.
    """

    result = db.execute(
        text("""
            SELECT b.course_id
            FROM students s
            LEFT JOIN batches b ON b.id = s.batch_id
            WHERE s.id = :student_id
        """),
        {"student_id": student_id}
    ).scalar_one_or_none()

    return result


def get_student_learning_context(db: Session, student_id):
    """
    Identify the student's batch and course.

    Returns the appropriate waiting status
    when batch or course information is missing.
    """

    result = db.execute(
        text("""
            SELECT
                s.id AS student_id,
                s.batch_id,
                b.course_id
            FROM students s
            LEFT JOIN batches b ON b.id = s.batch_id
            WHERE s.id = :student_id
        """),
        {"student_id": student_id}
    ).mappings().one_or_none()

    if not result:
        return {
            "status": "student_not_found"
        }

    if result["batch_id"] is None:
        return {
            "status": "waiting_for_batch",
            "student_id": str(result["student_id"])
        }

    if result["course_id"] is None:
        return {
            "status": "waiting_for_course",
            "student_id": str(result["student_id"]),
            "batch_id": str(result["batch_id"])
        }

    return {
        "status": "ready_for_evaluation",
        "student_id": str(result["student_id"]),
        "batch_id": str(result["batch_id"]),
        "course_id": str(result["course_id"])
    }



def record_topic_completion(
    db: Session,
    student_id,
    batch_id,
    module_id,
    event_id
):
    """
    Record a completed topic for one student.

    The database unique constraint prevents
    duplicate student-module completions.
    """

    existing = db.execute(
        select(StudentTopicCompletionDB).where(
            StudentTopicCompletionDB.student_id == student_id,
            StudentTopicCompletionDB.module_id == module_id
        )
    ).scalar_one_or_none()

    if existing:
        return {
            "success": True,
            "message": "Topic already completed",
            "completion_id": str(existing.id),
            "duplicate": True
        }

    completion = StudentTopicCompletionDB(
        id=uuid.uuid4(),
        student_id=student_id,
        batch_id=batch_id,
        module_id=module_id,
        event_id=event_id,
        completed_at=datetime.now(timezone.utc)
    )

    try:
        db.add(completion)
        db.commit()
        db.refresh(completion)

        return {
            "success": True,
            "message": "Topic completion recorded",
            "completion_id": str(completion.id),
            "duplicate": False
        }

    except Exception:
        db.rollback()
        raise

def get_student_progress(db: Session, student_id, batch_id):
    """
    Count completed topics for one student
    in their current batch.
    """

    completed_topics = db.execute(
        select(
            func.count(StudentTopicCompletionDB.id)
        ).where(
            StudentTopicCompletionDB.student_id == student_id,
            StudentTopicCompletionDB.batch_id == batch_id
        )
    ).scalar_one()

    return {
        "student_id": str(student_id),
        "batch_id": str(batch_id),
        "completed_topics": completed_topics
    }



def evaluate_learning_progress(db: Session, student_id):
    """
    Evaluate whether a student has completed
    the required number of topics.
    """

    # Step 1: Identify student's batch and course
    context = get_student_learning_context(db, student_id)

    if context["status"] != "ready_for_evaluation":
        return context

    batch_id = context["batch_id"]
    course_id = context["course_id"]

    # Step 2: Get required topic threshold
    required_topics = get_course_threshold(db, course_id)

    # Step 3: Count student's completed topics
    progress = get_student_progress(
        db,
        student_id,
        batch_id
    )

    completed_topics = progress["completed_topics"]

    # Step 4: Evaluate eligibility
    if completed_topics >= required_topics:
        status = "eligible"
    else:
        status = "waiting_for_topics"

    return {
        "success": True,
        "status": status,
        "student_id": str(student_id),
        "batch_id": batch_id,
        "course_id": course_id,
        "completed_topics": completed_topics,
        "required_topics": required_topics,
        "remaining_topics": max(
            required_topics - completed_topics,
            0
        )
    }