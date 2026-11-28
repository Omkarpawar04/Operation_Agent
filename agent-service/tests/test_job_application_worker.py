
# tests/test_job_application_worker.py

from uuid import uuid4

import pytest
from sqlalchemy import text, select

from db.models import StudentWorkflowDB, AgentTaskDB

from services.job_application_service import create_job_resume_tasks
from services.task_service import get_pending_tasks

from sqlalchemy import select

from db.models import AgentTaskDB
from services.worker_service import (
    transfer_resume_result_to_application_tasks,
)
from services.job_application_service import (
    create_job_application_pipeline_tasks,
)


@pytest.fixture
def workflow(db_session):
    student_id = uuid4()

    db_session.execute(
        text("INSERT INTO students (id) VALUES (:student_id)"),
        {"student_id": student_id},
    )

    workflow = StudentWorkflowDB(
        student_id=student_id,
        current_stage="job_ready",
        status="active",
    )

    db_session.add(workflow)
    db_session.commit()
    db_session.refresh(workflow)

    return workflow


@pytest.fixture
def student_profile():
    return {
        "student_id": str(uuid4()),
        "name": "Test Student",
        "skills": ["Python", "SQL", "React"],
        "experience": "Fresher",
    }


def test_worker_retrieves_all_three_job_tasks(
    db_session,
    workflow,
    student_profile,
):
    jobs = [
        {
            "job_id": "JOB-101",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-101",
                "title": "Python Backend Developer",
                "description": "Develop backend APIs using Python.",
            },
        },
        {
            "job_id": "JOB-102",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-102",
                "title": "React Frontend Developer",
                "description": "Build frontend applications using React.",
            },
        },
        {
            "job_id": "JOB-103",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-103",
                "title": "Data Engineer",
                "description": "Build data pipelines using Python and Spark.",
            },
        },
    ]

    # Arrange: Create three job-specific tasks.
    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=jobs,
    )

    # Act: Retrieve pending tasks for the worker.
    pending_tasks = get_pending_tasks(
        db=db_session,
        workflow_id=workflow.id,
    )

    # Assert: All three tasks are retrieved.
    assert len(pending_tasks) == 3

    tasks_by_job_id = {
        task.input_data["job_id"]: task
        for task in pending_tasks
    }

    assert set(tasks_by_job_id.keys()) == {
        "JOB-101",
        "JOB-102",
        "JOB-103",
    }

    # Verify each task contains the correct job information.
    for job in jobs:
        task = tasks_by_job_id[job["job_id"]]

        assert task.task_type == "optimize_resume_for_job"
        assert task.status == "pending"

        assert (
            task.input_data["job_details"]["description"]
            == job["job_details"]["description"]
        )

        assert (
            task.input_data["job_details"]["title"]
            == job["job_details"]["title"]
        )


def test_worker_does_not_retrieve_other_workflow_tasks(
    db_session,
    workflow,
    student_profile,
):
    jobs = [
        {
            "job_id": "JOB-201",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-201",
                "title": "Python Developer",
                "description": "Python development.",
            },
        }
    ]

    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=jobs,
    )

    other_workflow_id = uuid4()

    pending_tasks = get_pending_tasks(
        db=db_session,
        workflow_id=other_workflow_id,
    )

    assert pending_tasks == []


def test_worker_does_not_retrieve_completed_tasks(
    db_session,
    workflow,
    student_profile,
):
    jobs = [
        {
            "job_id": "JOB-301",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-301",
                "title": "Data Engineer",
                "description": "Build data pipelines.",
            },
        }
    ]

    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=jobs,
    )

    task = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalar_one()

    task.status = "succeeded"
    db_session.commit()

    pending_tasks = get_pending_tasks(
        db=db_session,
        workflow_id=workflow.id,
    )

    assert pending_tasks == []



def test_resume_result_is_transferred_to_application_task(
    db_session, workflow
):
    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=[
            {
                "job_id": "JOB-501",
                "eligible": True,
                "job_details": {"title": "Python Developer"},
            }
        ],
    )

    resume_task = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalar_one()

    application_task = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "submit_job_application",
        )
    ).scalar_one()

    resume_task.result_data = {
    "resume_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    "resume_version": 2,
    "generated_resume_id": "optimizer-123",
    "pdf_url": "https://example.com/resume.pdf",
    "docx_url": "https://example.com/resume.docx",
    "original_resume_id": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
}

    transferred = transfer_resume_result_to_application_tasks(
        db=db_session,
        resume_task=resume_task,
    )

    db_session.commit()
    db_session.refresh(application_task)

    assert transferred == 1

    application_input = application_task.input_data

    assert application_input["resume_id"] == (
        "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
    )

    assert application_input["generated_resume_id"] == "optimizer-123"

    assert application_input["generated_resume_url"] == (
        "https://example.com/resume.pdf"
    )

    assert application_input["resume_version"] == 2

    assert application_input["original_resume_id"] == (
        "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
    )

    assert application_input["resume_result"]["generated_resume_id"] == (
        "optimizer-123"
    )

    

    
