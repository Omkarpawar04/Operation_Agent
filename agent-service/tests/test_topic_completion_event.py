
from uuid import uuid4

from sqlalchemy import select, text

from db.models import (
    AgentEventDB,
    AgentTaskDB,
    StudentWorkflowDB,
    LearningProgressThresholdDB,
    StudentTopicCompletionDB,
)
from services.event_service import process_batch_event


def create_learning_test_data(db):
    student_id = uuid4()
    course_id = uuid4()
    batch_id = uuid4()

    # Create course and batch.
    db.execute(
        text("INSERT INTO courses (id) VALUES (:id)"),
        {"id": course_id},
    )

    db.execute(
        text("""
            INSERT INTO batches (id, course_id)
            VALUES (:id, :course_id)
        """),
        {"id": batch_id, "course_id": course_id},
    )

    # Create student assigned to batch.
    db.execute(
        text("""
            INSERT INTO students (id, batch_id)
            VALUES (:id, :batch_id)
        """),
        {"id": student_id, "batch_id": batch_id},
    )

    # Configure five required topics.
    db.add(
        LearningProgressThresholdDB(
            course_id=course_id,
            required_topics=5,
        )
    )

    workflow = StudentWorkflowDB(
        student_id=student_id,
        current_stage="learning",
        status="active",
    )
    db.add(workflow)
    db.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="succeeded",
        progression_status="waiting",
        input_data={"student_id": str(student_id)},
        result_data={
            "success": True,
            "status": "waiting_for_topics",
            "student_id": str(student_id),
            "task_type": "check_learning_progress",
        },
    )
    db.add(task)
    db.flush()

    return student_id, batch_id, workflow, task


def create_and_process_topic_event(db, batch_id):
    module_id = uuid4()

    event = AgentEventDB(
        event_type="topic_completed",
        batch_id=batch_id,
        module_id=module_id,
        processed=False,
    )

    db.add(event)
    db.commit()

    result = process_batch_event(db, event.id)

    db.refresh(event)

    assert event.processed is True
    assert result["success"] is True

    return result


def test_topic_completion_below_threshold_keeps_student_learning(
    db_session,
):
    db = db_session

    try:
        student_id, batch_id, workflow, task = (
            create_learning_test_data(db)
        )

        # Complete four topics.
        for _ in range(4):
            create_and_process_topic_event(db, batch_id)

        db.refresh(workflow)
        db.refresh(task)

        assert workflow.current_stage == "learning"
        assert task.status == "succeeded"
        assert task.progression_status == "waiting"
        assert task.result_data["status"] == "waiting_for_topics"
        assert task.result_data["completed_topics"] == 4
        assert task.result_data["required_topics"] == 5

    finally:
        db.rollback()


def test_fifth_topic_advances_student_to_communication(
    db_session,
):
    db = db_session

    try:
        student_id, batch_id, workflow, task = (
            create_learning_test_data(db)
        )

        # Complete five topics.
        for _ in range(5):
            create_and_process_topic_event(db, batch_id)

        db.refresh(workflow)
        db.refresh(task)

        assert workflow.current_stage == "communication"
        assert workflow.status == "active"

        assert task.status == "succeeded"
        assert task.progression_status == "processed"
        assert task.result_data["status"] == "eligible"
        assert task.result_data["completed_topics"] == 5

        # Verify exactly one communication task exists.
        communication_tasks = db.execute(
            select(AgentTaskDB).where(
                AgentTaskDB.workflow_id == workflow.id,
                AgentTaskDB.task_type == "check_communication_readiness",
            )
        ).scalars().all()

        assert len(communication_tasks) == 1

    finally:
        db.rollback()




def test_duplicate_topic_event_does_not_increase_completion_count(
    db_session,
):
    db = db_session

    try:
        student_id, batch_id, workflow, task = (
            create_learning_test_data(db)
        )

        module_id = uuid4()

        # Create two separate events for the same completed topic.
        event1 = AgentEventDB(
            event_type="topic_completed",
            batch_id=batch_id,
            module_id=module_id,
            processed=False,
        )

        event2 = AgentEventDB(
            event_type="topic_completed",
            batch_id=batch_id,
            module_id=module_id,
            processed=False,
        )

        db.add_all([event1, event2])
        db.commit()

        # Process both events.
        result1 = process_batch_event(db, event1.id)
        result2 = process_batch_event(db, event2.id)

        db.refresh(workflow)
        db.refresh(task)
        db.refresh(event1)
        db.refresh(event2)

        # Both events should be processed successfully.
        assert result1["success"] is True
        assert result2["success"] is True
        assert event1.processed is True
        assert event2.processed is True

        # Only one completion record should exist.
        completions = db.execute(
            select(StudentTopicCompletionDB).where(
                StudentTopicCompletionDB.student_id == student_id,
                StudentTopicCompletionDB.module_id == module_id,
            )
        ).scalars().all()

        assert len(completions) == 1

        # The completed topic count must remain one.
        assert task.result_data["completed_topics"] == 1
        assert task.result_data["status"] == "waiting_for_topics"

        # Student must remain in the learning stage.
        assert workflow.current_stage == "learning"

    finally:
        db.rollback()
