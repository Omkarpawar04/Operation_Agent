
from uuid import uuid4

import pytest
from sqlalchemy import select, insert

from db.base import students_table

from db.models import (
    AgentTaskDB,
    AgentTaskDependencyDB,
    StudentWorkflowDB,
)
from services.dependency_service import (
    add_task_dependency,
    get_task_readiness,
    promote_ready_tasks,
)

def test_task_cannot_depend_on_itself():
    task_id = uuid4()

    with pytest.raises(
        ValueError,
        match="A task cannot depend on itself"
    ):
        add_task_dependency(
            db=None,
            task_id=task_id,
            depends_on_task_id=task_id
        )



def test_duplicate_dependency_is_not_created(db_session):
    student_id = uuid4()


    db_session.execute(
        insert(students_table).values(id=student_id))
    
    workflow = StudentWorkflowDB(
    student_id=student_id,
    current_stage="learning",
    status="active"
)
    db_session.add(workflow)
    db_session.flush()

    task = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_learning_progress",
        status="pending"
    )

    prerequisite = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="check_student_profile",
        status="pending"
    )

    db_session.add_all([task, prerequisite])
    db_session.flush()

    first = add_task_dependency(
        db_session,
        task.id,
        prerequisite.id
    )

    second = add_task_dependency(
        db_session,
        task.id,
        prerequisite.id
    )

    dependencies = db_session.execute(
        select(AgentTaskDependencyDB).where(
            AgentTaskDependencyDB.task_id == task.id
        )
    ).scalars().all()

    assert first.id == second.id
    assert len(dependencies) == 1



def test_tasks_from_different_workflows_cannot_be_connected(db_session):
    student_ids = [uuid4(), uuid4()]

    for student_id in student_ids:
        db_session.execute(
            insert(students_table).values(id=student_id)
        )

    workflow_one = StudentWorkflowDB(student_id=student_ids[0])
    workflow_two = StudentWorkflowDB(student_id=student_ids[1])

    db_session.add_all([workflow_one, workflow_two])
    db_session.flush()

    task_one = AgentTaskDB(
        workflow_id=workflow_one.id,
        task_type="check_learning_progress",
        status="pending"
    )

    task_two = AgentTaskDB(
        workflow_id=workflow_two.id,
        task_type="check_student_profile",
        status="pending"
    )

    db_session.add_all([task_one, task_two])
    db_session.flush()

    with pytest.raises(
        ValueError,
        match="Tasks from different workflows cannot be connected"
    ):
        add_task_dependency(
            db_session,
            task_one.id,
            task_two.id
        )



def test_circular_dependency_is_rejected(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task_a = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_a",
        status="pending"
    )

    task_b = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_b",
        status="pending"
    )

    task_c = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_c",
        status="pending"
    )

    db_session.add_all([task_a, task_b, task_c])
    db_session.flush()

    add_task_dependency(db_session, task_b.id, task_a.id)
    add_task_dependency(db_session, task_c.id, task_b.id)

    with pytest.raises(
        ValueError,
        match="Circular task dependency detected"
    ):
        add_task_dependency(db_session, task_a.id, task_c.id)




def test_task_waits_until_all_dependencies_succeed(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task_a = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_a",
        status="pending"
    )

    task_b = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_b",
        status="pending"
    )

    task_c = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_c",
        status="pending"
    )

    db_session.add_all([task_a, task_b, task_c])
    db_session.flush()

    add_task_dependency(db_session, task_c.id, task_a.id)
    add_task_dependency(db_session, task_c.id, task_b.id)

    readiness = get_task_readiness(db_session, task_c.id)

    assert readiness["is_ready"] is False
    assert len(readiness["waiting_for"]) == 2

    task_a.status = "succeeded"
    db_session.flush()

    readiness = get_task_readiness(db_session, task_c.id)

    assert readiness["is_ready"] is False
    assert len(readiness["waiting_for"]) == 1

    task_b.status = "succeeded"
    db_session.flush()

    readiness = get_task_readiness(db_session, task_c.id)

    assert readiness["is_ready"] is True
    assert readiness["waiting_for"] == []



def test_promote_ready_tasks(db_session):
    student_id = uuid4()

    db_session.execute(
        insert(students_table).values(id=student_id)
    )

    workflow = StudentWorkflowDB(student_id=student_id)
    db_session.add(workflow)
    db_session.flush()

    task_a = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_a",
        status="pending"
    )

    task_b = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_b",
        status="pending"
    )

    task_c = AgentTaskDB(
        workflow_id=workflow.id,
        task_type="task_c",
        status="pending"
    )

    db_session.add_all([task_a, task_b, task_c])
    db_session.flush()

    add_task_dependency(db_session, task_c.id, task_a.id)

    promoted = promote_ready_tasks(db_session, workflow.id)

    assert set(promoted) == {task_a.id, task_b.id}
    assert task_a.status == "ready"
    assert task_b.status == "ready"
    assert task_c.status == "pending"

    task_a.status = "succeeded"
    task_c.status = "pending"
    db_session.flush()

    promoted = promote_ready_tasks(db_session, workflow.id)

    assert task_c.id in promoted
    assert task_c.status == "ready"


@pytest.fixture
def task_pair(db_session, workflow_id):
    prerequisite = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="optimize_resume_for_job",
        status="pending",
        attempt_count=0,
        max_attempts=3,
        input_data={},
    )

    dependent = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="submit_job_application",
        status="pending",
        attempt_count=0,
        max_attempts=3,
        input_data={},
    )

    db_session.add_all([prerequisite, dependent])
    db_session.flush()

    add_task_dependency(
        db_session,
        task_id=dependent.id,
        depends_on_task_id=prerequisite.id,
    )

    db_session.flush()

    return prerequisite, dependent


def test_pending_prerequisite_keeps_dependent_pending(
    db_session, task_pair
):
    prerequisite, dependent = task_pair

    readiness = get_task_readiness(db_session, dependent.id)

    assert readiness["is_ready"] is False
    assert readiness["is_blocked"] is False

    promote_ready_tasks(db_session, prerequisite.workflow_id)

    assert dependent.status == "pending"


def test_retry_wait_prerequisite_keeps_dependent_pending(
    db_session, task_pair
):
    prerequisite, dependent = task_pair
    prerequisite.status = "retry_wait"

    promote_ready_tasks(db_session, prerequisite.workflow_id)

    assert dependent.status == "pending"


def test_succeeded_prerequisite_promotes_dependent(
    db_session, task_pair
):
    prerequisite, dependent = task_pair
    prerequisite.status = "succeeded"

    promoted = promote_ready_tasks(
        db_session,
        prerequisite.workflow_id,
    )

    assert dependent.status == "ready"
    assert dependent.id in promoted


def test_needs_human_prerequisite_blocks_dependent(
    db_session, task_pair
):
    prerequisite, dependent = task_pair
    prerequisite.status = "needs_human"
    prerequisite.error_message = "Resume optimization failed."

    promote_ready_tasks(db_session, prerequisite.workflow_id)

    assert dependent.status == "blocked"
    assert "needs_human" in dependent.error_message
    assert "Resume optimization failed." in dependent.error_message


def test_blocking_propagates_through_task_chain(
    db_session, workflow_id
):
    first = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="first_task",
        status="needs_human",
        error_message="First task failed.",
        input_data={},
    )

    second = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="second_task",
        status="pending",
        input_data={},
    )

    third = AgentTaskDB(
        workflow_id=workflow_id,
        task_type="third_task",
        status="pending",
        input_data={},
    )

    db_session.add_all([first, second, third])
    db_session.flush()

    add_task_dependency(db_session, second.id, first.id)
    add_task_dependency(db_session, third.id, second.id)

    promote_ready_tasks(db_session, workflow_id)

    assert second.status == "blocked"
    assert third.status == "blocked"


def test_blocked_dependent_recovers_after_prerequisite_succeeds(
    db_session, task_pair
):
    prerequisite, dependent = task_pair

    prerequisite.status = "needs_human"
    prerequisite.error_message = "Resume requires correction."

    promote_ready_tasks(db_session, prerequisite.workflow_id)

    assert dependent.status == "blocked"

    # Simulate a human resolving the resume issue.
    prerequisite.status = "succeeded"
    prerequisite.error_message = None
    prerequisite.result_data = {
        "resume_id": str(uuid4()),
        "pdf_url": "https://example.com/resume.pdf",
    }

    promoted = promote_ready_tasks(
        db_session,
        prerequisite.workflow_id,
    )

    assert dependent.status == "ready"
    assert dependent.id in promoted
    assert dependent.error_message is None
