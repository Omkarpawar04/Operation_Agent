
from uuid import UUID

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from database import SessionLocal
from services.workflow_service import get_or_create_workflow

from workflow.models import StudentWorkflow
from workflow.stages import StudentStage
from workflow.states import WorkflowStatus

from services.event_service import create_event

from agent.orchestrator import process_student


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