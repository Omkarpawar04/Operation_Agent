
from uuid import uuid4

from sqlalchemy import select, text

from db.models import (
    AgentEventDB,
    AgentTaskDB,
    StudentWorkflowDB,
)
from services.event_service import process_batch_event


def test_batch_assignment_resumes_waiting_learning_task(db_session):
    db = db_session

    student_id = uuid4()
    course_id = uuid4()
    batch_id = uuid4()
    module_id = uuid4()

    workflow = None
    task = None
    event = None

    try:
        # 1. Create course.
        db.execute(
            text("INSERT INTO courses (id) VALUES (:id)"),
            {"id": course_id},
        )

        # 2. Create batch.
        db.execute(
            text("""
                INSERT INTO batches (id, course_id)
                VALUES (:id, :course_id)
            """),
            {
                "id": batch_id,
                "course_id": course_id,
            },
        )

        # 3. Create student initially without a batch.
        db.execute(
            text("""
                INSERT INTO students (id, batch_id)
                VALUES (:id, NULL)
            """),
            {"id": student_id},
        )

        # 4. Create student's learning workflow.
        workflow = StudentWorkflowDB(
            student_id=student_id,
            current_stage="learning",
            status="active",
        )
        db.add(workflow)
        db.flush()

        # 5. Create existing learning task in waiting state.
        task = AgentTaskDB(
            workflow_id=workflow.id,
            task_type="check_learning_progress",
            status="succeeded",
            progression_status="waiting",
            input_data={
                "student_id": str(student_id),
            },
            result_data={
                "success": False,
                "status": "waiting_for_batch",
                "student_id": str(student_id),
                "task_type": "check_learning_progress",
            },
        )
        db.add(task)
        db.flush()

        original_task_id = task.id

        # 6. ERP assigns the student to the batch.
        db.execute(
            text("""
                UPDATE students
                SET batch_id = :batch_id
                WHERE id = :student_id
            """),
            {
                "batch_id": batch_id,
                "student_id": student_id,
            },
        )

        # 7. Create batch assignment event.
        event = AgentEventDB(
            event_type="batch_assigned",
            batch_id=batch_id,
            module_id=module_id,
            processed=False,
        )
        db.add(event)
        db.commit()

        # 8. Process the batch event.
        result = process_batch_event(db, event.id)

        db.refresh(task)
        db.refresh(event)

        print("\nBATCH EVENT RESULT:", result)
        print("TASK STATUS:", task.status)
        print("PROGRESSION STATUS:", task.progression_status)
        print("NEW RESULT:", task.result_data)

        # 9. Verify event processing.
        assert result["success"] is True
        assert result["students_processed"] == 1
        assert result["learning_tasks_resumed"] == 1
        assert event.processed is True

        # 10. Verify existing task was re-evaluated.
        assert task.id == original_task_id
        assert task.status == "succeeded"
        assert task.progression_status == "waiting"
        assert task.progression_error is None

        # Batch and course exist, but student has completed
        # zero topics. Therefore, learning must still be pending.
        assert task.result_data["status"] == "waiting_for_topics"
        assert task.result_data["completed_topics"] == 0
        assert task.result_data["required_topics"] == 5

        # 11. Verify no duplicate learning task was created.
        learning_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == "check_learning_progress",
            )
        ).scalars().all()

        assert len(learning_tasks) == 1

    finally:
        db.rollback()
