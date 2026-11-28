
from datetime import datetime, timezone, timedelta
from sqlalchemy import select, text, or_
from sqlalchemy.orm import Session
from uuid import uuid4
from db.models import AgentEventDB, AgentTaskDB

from services.workflow_service import get_or_create_workflow
from services.learning_progress_service import (
    evaluate_learning_progress,
    record_topic_completion,
)
from services.progression_service import process_task_progression


def create_event(
    db: Session,
    event_type: str,
    batch_id,
    module_id,
    completed_by=None,
):
    existing_event = db.execute(
        select(AgentEventDB).where(
            AgentEventDB.event_type == event_type,
            AgentEventDB.batch_id == batch_id,
            AgentEventDB.module_id == module_id,
        )
    ).scalar_one_or_none()

    if existing_event:
        return existing_event

    event = AgentEventDB(
        event_type=event_type,
        batch_id=batch_id,
        module_id=module_id,
        completed_by=completed_by,
        processed=False,
    )

    db.add(event)
    db.commit()
    db.refresh(event)

    return event



def get_unprocessed_events(
    db: Session,
    limit: int = 100,
    claim_timeout_minutes: int = 5,
):
    """
    Atomically claim unprocessed events.

    SKIP LOCKED prevents multiple workers from
    claiming the same event simultaneously.

    Stale claims are eligible for recovery.
    """

    now = datetime.now(timezone.utc)
    stale_before = now - timedelta(
        minutes=claim_timeout_minutes
    )

    events = db.execute(
        select(AgentEventDB)
        .where(
            AgentEventDB.processed.is_(False),
            or_(
                AgentEventDB.processing.is_(False),
                AgentEventDB.claimed_at < stale_before,
                AgentEventDB.claimed_at.is_(None),
            ),
        )
        .order_by(AgentEventDB.created_at.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
    ).scalars().all()

    for event in events:
        event.processing = True
        event.claimed_at = now

    # Commit the claims before returning.
    db.commit()

    return events



def mark_event_processed(db: Session, event_id):
    event = db.get(AgentEventDB, event_id)

    if not event:
        return None

    event.processed = True
    db.commit()
    db.refresh(event)

    return event


def get_students_in_batch(db: Session, batch_id):
    result = db.execute(
        text("""
            SELECT id
            FROM students
            WHERE batch_id = :batch_id
        """),
        {"batch_id": batch_id},
    )

    return [row.id for row in result]


def initialize_batch_student_workflows(db: Session, batch_id):
    students = get_students_in_batch(db, batch_id)

    workflows = []

    for student_id in students:
        workflow = get_or_create_workflow(db, student_id)
        workflows.append(workflow)

    return workflows


def resume_waiting_learning_tasks(
    db: Session,
    workflow,
    expected_waiting_status: str,
):
    """
    Re-evaluate existing learning tasks waiting for
    a specific external condition.
    """

    tasks = db.execute(
        select(AgentTaskDB)
        .where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "check_learning_progress",
            AgentTaskDB.status == "succeeded",
            AgentTaskDB.progression_status == "waiting",
        )
        .order_by(AgentTaskDB.created_at.desc())
        .with_for_update()
    ).scalars().all()

    resumed_count = 0

    for task in tasks:
        result_data = task.result_data or {}

        if result_data.get("status") != expected_waiting_status:
            continue

        fresh_result = evaluate_learning_progress(
            db=db,
            student_id=workflow.student_id,
        )

        if fresh_result.get("status") in {
            "waiting_for_batch",
            "waiting_for_course",
        }:
            continue

        task.result_data = {
            "success": fresh_result.get("success", False),
            "task_type": "check_learning_progress",
            **fresh_result,
        }

        task.progression_status = "pending"
        task.progression_error = None
        task.error_message = None
        task.next_retry_at = None

        db.commit()

        process_task_progression(db, task.id)

        resumed_count += 1

    return resumed_count



def process_batch_assignment_event(db: Session, event):
    try:
        workflows = initialize_batch_student_workflows(
            db,
            event.batch_id,
        )

        if not workflows:
            return {
                "success": False,
                "message": "No students assigned to this batch",
            }

        # Persist all newly created workflows together.
        db.commit()

    except Exception:
        db.rollback()
        raise

    resumed_tasks = 0

    for workflow in workflows:
        resumed_tasks += resume_waiting_learning_tasks(
            db,
            workflow,
            expected_waiting_status="waiting_for_batch",
        )

    return {
        "success": True,
        "message": "Batch assignment event processed",
        "students_processed": len(workflows),
        "learning_tasks_resumed": resumed_tasks,
    }



def process_topic_completed_event(db: Session, event):
    students = get_students_in_batch(
        db,
        event.batch_id,
    )

    if not students:
        return {
            "success": False,
            "message": "No students assigned to this batch",
        }

    workflows = []

    try:
        # Phase 1: Record topic completion for every student.
        # All records belong to one database transaction.
        for student_id in students:

            record_topic_completion(
                db=db,
                student_id=student_id,
                batch_id=event.batch_id,
                module_id=event.module_id,
                event_id=event.id,
            )

            workflow = get_or_create_workflow(
                db,
                student_id,
            )

            workflows.append(workflow)

        # Save all student completion records and workflows together.
        db.commit()

    except Exception:
        db.rollback()
        raise

    # Phase 2: Process each student's progression independently.
    resumed_tasks = 0

    for workflow in workflows:
        resumed_tasks += resume_waiting_learning_tasks(
            db,
            workflow,
            expected_waiting_status="waiting_for_topics",
        )

    return {
        "success": True,
        "message": "Topic completion event processed",
        "students_processed": len(students),
        "learning_tasks_resumed": resumed_tasks,
    }




def process_batch_event(db: Session, event_id):
    """
    Process a claimed event and release its claim
    after successful processing.
    """

    event = db.execute(
        select(AgentEventDB)
        .where(AgentEventDB.id == event_id)
        .with_for_update()
    ).scalar_one_or_none()

    if not event:
        return {
            "success": False,
            "message": "Event not found",
        }

    if event.processed:
        return {
            "success": True,
            "message": "Event already processed",
        }

    try:
        if event.event_type == "batch_assigned":
            result = process_batch_assignment_event(db, event)

        elif event.event_type == "topic_completed":
            result = process_topic_completed_event(db, event)

        else:
            raise ValueError(
                f"Unsupported event type: {event.event_type}"
            )

        if not result.get("success"):
            event.processing = False
            event.claimed_at = None
            db.commit()
            return result

        event.processed = True
        event.processing = False
        event.claimed_at = None

        db.commit()

        return result

    except Exception:
        db.rollback()

        # Release the claim so another worker can retry.
        failed_event = db.get(AgentEventDB, event_id)

        if failed_event and not failed_event.processed:
            failed_event.processing = False
            failed_event.claimed_at = None
            db.commit()

        raise

