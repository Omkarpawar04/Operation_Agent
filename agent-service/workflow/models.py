from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import uuid4

from workflow.stages import StudentStage
from workflow.states import WorkflowStatus


@dataclass
class StudentWorkflow:

    student_id: str

    workflow_id: str = field(
        default_factory=lambda: str(uuid4())
    )

    current_stage: StudentStage = StudentStage.LEARNING

    status: WorkflowStatus = WorkflowStatus.ACTIVE

    created_at: datetime = field(
        default_factory=lambda: datetime.now(timezone.utc)
    )

    updated_at: datetime = field(
        default_factory=lambda: datetime.now(timezone.utc)
    )