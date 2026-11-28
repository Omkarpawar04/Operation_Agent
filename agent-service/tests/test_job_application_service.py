
import pytest
from uuid import uuid4
from sqlalchemy import text, select, func

from db.models import StudentWorkflowDB, AgentTaskDB
from services.job_application_service import create_job_resume_tasks

from sqlalchemy import select

from db.models import AgentTaskDB, AgentTaskDependencyDB
from services.job_application_service import (
    create_job_application_pipeline_tasks,
)



@pytest.fixture
def workflow(db_session):
    from uuid import uuid4
    from sqlalchemy import text

    student_id = uuid4()

    # Insert a temporary student into the test database.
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


def create_test_jobs():
    return [
        {
            "job_id": "JOB-101",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-101",
                "title": "Python Backend Developer",
                "description": "Develop backend APIs using Python.",
                "required_skills": ["Python", "FastAPI"],
            },
        },
        {
            "job_id": "JOB-102",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-102",
                "title": "React Frontend Developer",
                "description": "Build frontend applications using React.",
                "required_skills": ["React", "JavaScript"],
            },
        },
        {
            "job_id": "JOB-103",
            "eligible": True,
            "job_details": {
                "job_id": "JOB-103",
                "title": "Data Engineer",
                "description": "Build data pipelines using Python and Spark.",
                "required_skills": ["Python", "Spark", "SQL"],
            },
        },
    ]


def test_three_different_jobs_create_three_separate_tasks(
    db_session,
    workflow,
    student_profile,
):
    jobs = create_test_jobs()

    result = create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=jobs,
    )

    assert len(result) == 3

    task_ids = [task["task_id"] for task in result]

    assert len(set(task_ids)) == 3

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalars().all()

    assert len(tasks) == 3


def test_each_task_retains_its_own_job_id_and_description(
    db_session,
    workflow,
    student_profile,
):
    jobs = create_test_jobs()

    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=jobs,
    )

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalars().all()

    tasks_by_job_id = {
        task.input_data["job_id"]: task
        for task in tasks
    }

    assert len(tasks_by_job_id) == 3

    for job in jobs:
        job_id = job["job_id"]

        assert job_id in tasks_by_job_id

        task = tasks_by_job_id[job_id]

        assert task.input_data["job_details"] == job["job_details"]

        assert (
            task.input_data["job_details"]["description"]
            == job["job_details"]["description"]
        )


def test_repeating_same_job_does_not_create_duplicate_active_task(
    db_session,
    workflow,
    student_profile,
):
    jobs = create_test_jobs()

    first_result = create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=[jobs[0]],
    )

    second_result = create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=[jobs[0]],
    )

    assert len(first_result) == 1
    assert len(second_result) == 1

    # Both calls should return the same existing task.
    assert first_result[0]["task_id"] == second_result[0]["task_id"]

    task_count = db_session.execute(
        select(func.count(AgentTaskDB.id)).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
            AgentTaskDB.status.in_([
                "pending",
                "ready",
                "running",
                "retry_wait",
                "blocked",
                "needs_human",
            ]),
        )
    ).scalar_one()

    assert task_count == 1


def test_duplicate_job_does_not_overwrite_original_job_description(
    db_session,
    workflow,
    student_profile,
):
    original_job = create_test_jobs()[0]

    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=[original_job],
    )

    modified_job = {
        **original_job,
        "job_details": {
            **original_job["job_details"],
            "description": "Modified job description",
        },
    }

    create_job_resume_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=[modified_job],
    )

    task = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalar_one()

    assert (
        task.input_data["job_details"]["description"]
        == original_job["job_details"]["description"]
    )


def test_pipeline_creates_resume_and_application_tasks(
    db_session, workflow
):
    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python", "SQL"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-101",
            "eligible": True,
            "job_details": {"title": "Python Developer"},
        },
        {
            "job_id": "JOB-102",
            "eligible": True,
            "job_details": {"title": "Data Analyst"},
        },
        {
            "job_id": "JOB-103",
            "eligible": True,
            "job_details": {"title": "Backend Developer"},
        },
    ]

    create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=matching_jobs,
    )

    resume_tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "optimize_resume_for_job",
        )
    ).scalars().all()

    application_tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id,
            AgentTaskDB.task_type == "submit_job_application",
        )
    ).scalars().all()

    dependencies = db_session.execute(
    select(AgentTaskDependencyDB).where(
        AgentTaskDependencyDB.task_id.in_(
            [task.id for task in application_tasks]
        )
    )
).scalars().all()

    assert len(resume_tasks) == 3
    assert len(application_tasks) == 3
    assert len(dependencies) == 3


def test_application_task_depends_on_its_resume_task(
    db_session, workflow
):
    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-201",
            "eligible": True,
            "job_details": {"title": "Python Developer"},
        }
    ]

    create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=matching_jobs,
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

    dependency = db_session.execute(
        select(AgentTaskDependencyDB).where(
            AgentTaskDependencyDB.task_id == application_task.id,
            AgentTaskDependencyDB.depends_on_task_id == resume_task.id,
        )
    ).scalar_one_or_none()

    assert dependency is not None


def test_pipeline_skips_ineligible_jobs(db_session, workflow):
    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-301",
            "eligible": True,
            "job_details": {"title": "Python Developer"},
        },
        {
            "job_id": "JOB-302",
            "eligible": False,
            "job_details": {"title": "Senior Architect"},
        },
    ]

    create_job_application_pipeline_tasks(
        db=db_session,
        workflow_id=workflow.id,
        student_profile=student_profile,
        matching_jobs=matching_jobs,
    )

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id
        )
    ).scalars().all()

    assert len(tasks) == 2
    assert all(
        task.input_data.get("job_id") == "JOB-301"
        for task in tasks
    )


def test_pipeline_does_not_create_duplicate_tasks(
    db_session, workflow
):
    student_profile = {
        "student_id": str(workflow.student_id),
        "skills": ["Python"],
    }

    matching_jobs = [
        {
            "job_id": "JOB-401",
            "eligible": True,
            "job_details": {"title": "Python Developer"},
        }
    ]

    for _ in range(2):
        create_job_application_pipeline_tasks(
            db=db_session,
            workflow_id=workflow.id,
            student_profile=student_profile,
            matching_jobs=matching_jobs,
        )

    tasks = db_session.execute(
        select(AgentTaskDB).where(
            AgentTaskDB.workflow_id == workflow.id
        )
    ).scalars().all()

    assert len(tasks) == 2
