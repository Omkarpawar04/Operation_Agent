from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import AgentEventDB
from sqlalchemy import select, text

from services.workflow_service import get_or_create_workflow

def create_event(
    db: Session,
    event_type: str,
    batch_id,
    module_id,
    completed_by=None
):
    # Check whether this event already exists
    existing_event = db.execute(
        select(AgentEventDB).where(
            AgentEventDB.event_type == event_type,
            AgentEventDB.batch_id == batch_id,
            AgentEventDB.module_id == module_id
        )
    ).scalar_one_or_none()

    if existing_event:
        return existing_event

    # Create a new event
    event = AgentEventDB(
        event_type=event_type,
        batch_id=batch_id,
        module_id=module_id,
        completed_by=completed_by,
        processed=False
    )

    db.add(event)
    db.commit()
    db.refresh(event)

    return event

def get_unprocessed_events(db: Session, limit: int = 100):
    events = db.execute(
        select(AgentEventDB)
        .where(AgentEventDB.processed.is_(False))
        .order_by(AgentEventDB.created_at.asc())
        .limit(limit)
    ).scalars().all()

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
        {"batch_id": batch_id}
    )

    return [row.id for row in result]

def initialize_batch_student_workflows(db: Session, batch_id):
    students = get_students_in_batch(db, batch_id)

    workflows = []

    for student_id in students:
        workflow = get_or_create_workflow(db, student_id)
        workflows.append(workflow)

    return workflows

def process_batch_event(db: Session, event_id):
    event = db.get(AgentEventDB, event_id)

    if not event:
        return {"success": False, "message": "Event not found"}

    if event.processed:
        return {"success": True, "message": "Event already processed"}

    workflows = initialize_batch_student_workflows(
        db,
        event.batch_id
    )

    if not workflows:
        return {
            "success": False,
            "message": "No students assigned to this batch"
        }

    mark_event_processed(db, event.id)

    return {
        "success": True,
        "message": "Batch event processed",
        "students_processed": len(workflows)
    }