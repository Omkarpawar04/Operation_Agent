
from uuid import UUID

from services.job_matching_service import rank_matching_jobs
from sqlalchemy.orm import Session

from services.learning_progress_service import evaluate_learning_progress
from services.placement_profile_service import validate_student_profile
from services.resume_optimizer_service import (
    optimize_resume_for_job as call_resume_optimizer,
)

from services.resume_repository import (
    get_original_resume,
    save_generated_resume,
)


from services.application_repository import (
    prepare_application_submission,
    record_confirmed_application,
)

from services.portal_adapter import submit_application


def execute_task(
    task_type: str,
    input_data: dict | None = None,
    db: Session | None = None
) -> dict:

    if task_type == "check_learning_progress":
        if db is None:
            raise ValueError(
                "Database session is required for learning evaluation"
            )
        return execute_learning_check(db, input_data)

    if task_type == "check_communication_readiness":
        return execute_communication_check(input_data)

    if task_type == "check_technical_mock_results":
        return execute_technical_mock_check(input_data)

    if task_type == "evaluate_final_mock":
        return execute_final_mock_check(input_data)

    if task_type == "start_placement_process":
        return execute_placement_profile_check(input_data)

    if task_type == "fetch_matching_jobs":
        return execute_job_matching(input_data)

    if task_type == "optimize_resume_for_job":
        if db is None:
            raise ValueError(
                "Database session is required for resume optimization"
            )
        return execute_resume_optimization(input_data, db)

    if task_type == "submit_job_application":
        if db is None:
            raise ValueError(
                "Database session is required for job application"
            )
        return execute_job_application(
            input_data=input_data,
            db=db,
        )

    raise ValueError(f"Unknown task type: {task_type}")


def execute_learning_check(
    db: Session,
    input_data: dict | None = None
) -> dict:

    if not input_data or not input_data.get("student_id"):
        raise ValueError("student_id is missing from task input")

    student_id = UUID(str(input_data["student_id"]))

    result = evaluate_learning_progress(
        db=db,
        student_id=student_id
    )

    return {
        "success": result.get("success", False),
        "task_type": "check_learning_progress",
        **result
    }


def execute_communication_check(
    input_data: dict | None = None
) -> dict:

    return {
        "success": True,
        "status": "waiting_for_assessment",
        "task_type": "check_communication_readiness",
        "message": "Waiting for communication assessment result",
        "input_data": input_data or {}
    }


def execute_technical_mock_check(
    input_data: dict | None = None
) -> dict:

    return {
        "success": True,
        "status": "waiting_for_assessment",
        "task_type": "check_technical_mock_results",
        "message": "Waiting for technical mock assessment result",
        "input_data": input_data or {}
    }


def execute_final_mock_check(
    input_data: dict | None = None
) -> dict:

    return {
        "success": True,
        "status": "waiting_for_assessment",
        "task_type": "evaluate_final_mock",
        "message": "Waiting for trainer's final mock scorecard",
        "input_data": input_data or {}
    }




def execute_placement_profile_check(
    input_data: dict | None = None
) -> dict:

    student_profile = (input_data or {}).get("student_profile", {})

    result = validate_student_profile(student_profile)

    if not result["is_complete"]:
        return {
            **result,
            "success": True,
            "status": "waiting_for_data",
            "task_type": "start_placement_process",
            "placement_status": "profile_incomplete",
        }

    return {
        **result,
        "success": True,
        "status": "eligible",
        "eligible": True,
        "task_type": "start_placement_process",
        "placement_status": "profile_complete",
    }


def execute_job_matching(input_data: dict | None = None) -> dict:
    data = input_data or {}

    student_profile = data.get("student_profile", {})
    jobs = data.get("jobs")

    # Job source is not connected yet
    if jobs is None:
        return {
            "success": True,
            "status": "waiting_for_module",
            "task_type": "fetch_matching_jobs",
            "message": "Waiting for job data from the job source.",
        }

    matching_jobs = rank_matching_jobs(
        student_profile=student_profile,
        jobs=jobs,
    )

    return {
        "success": True,
        "status": "eligible",
        "eligible": True,
        "task_type": "fetch_matching_jobs",
        "total_jobs_received": len(jobs),
        "matching_jobs": matching_jobs,
        "matching_jobs_count": len(matching_jobs),
        "minimum_match_score": 70,
    }





def execute_resume_optimization(
    input_data: dict | None,
    db: Session,
) -> dict:
    data = input_data or {}

    student_id = data.get("student_id")
    job_id = data.get("job_id")
    job_details = data.get("job_details")

    if not student_id or not job_id:
        raise ValueError("student_id and job_id are required")

    if not isinstance(job_details, dict):
        raise ValueError("Valid job_details are required")

    student_uuid = UUID(str(student_id))
    job_uuid = UUID(str(job_id))

    # 1. Retrieve the student's original resume.
    provided_resume = data.get("original_resume")

    if provided_resume:
        original_resume = provided_resume

    if not original_resume.get("resume_id") or not original_resume.get("file_url"):
        raise ValueError("Invalid original resume reference.")

    if str(original_resume.get("student_id", student_uuid)) != str(student_uuid):
        raise ValueError("Original resume belongs to another student.")

    else:
        original_resume = get_original_resume(
            db=db,
            student_id=student_uuid,
    )

    # 2. Optimize the resume for this specific job description.
    optimizer_result = call_resume_optimizer(
        original_resume_url=original_resume["file_url"],
        job_details=job_details,
    )

    if not isinstance(optimizer_result, dict):
        raise RuntimeError("Resume optimizer returned an invalid response.")

    if optimizer_result.get("success") is False:
        raise RuntimeError("Resume optimization failed.")

    if not (
        optimizer_result.get("pdf_url")
        or optimizer_result.get("docx_url")
    ):
        raise RuntimeError(
            "Resume optimizer did not generate a PDF or DOCX file."
        )

    # 3. Save this JD-specific generated resume in our database.
    saved_resume = save_generated_resume(
        db=db,
        student_id=student_uuid,
        job_id=job_uuid,
        original_resume_id=UUID(original_resume["resume_id"]),
        optimizer_result=optimizer_result,
    )

    # 4. Return the saved resume details to the worker.
    return {
        **optimizer_result,
        "student_id": str(student_uuid),
        "job_id": str(job_uuid),

        "original_resume_id": original_resume["resume_id"],
        "original_resume_version": original_resume["version"],

        "resume_id": saved_resume["resume_id"],
        "resume_version": saved_resume["version"],

        "pdf_url": saved_resume["pdf_url"],
        "docx_url": saved_resume["docx_url"],

        "task_type": "optimize_resume_for_job",
    }





def execute_job_application(
    input_data: dict | None,
    db: Session,
) -> dict:
    data = input_data or {}

    student_id = data.get("student_id")
    job_id = data.get("job_id")
    resume_id = data.get("resume_id")
    generated_resume_url = data.get("generated_resume_url")
    job_details = data.get("job_details")

    # 1. Validate required input.
    if not student_id:
        raise ValueError("student_id is missing from application task.")

    if not job_id:
        raise ValueError("job_id is missing from application task.")

    if not resume_id:
        raise ValueError(
            "Database resume_id is missing. Application is blocked."
        )

    if not generated_resume_url:
        raise RuntimeError(
            f"Generated resume is unavailable for job {job_id}. "
            "Application submission is blocked."
        )

    if not isinstance(job_details, dict):
        raise ValueError(
            "Valid job_details are required for application."
        )

    # 2. Convert IDs to UUID.
    student_uuid = UUID(str(student_id))
    job_uuid = UUID(str(job_id))
    resume_uuid = UUID(str(resume_id))

    # 3. Validate student, job and generated resume.
    submission_data = prepare_application_submission(
        db=db,
        student_id=student_uuid,
        job_posting_id=job_uuid,
        resume_id=resume_uuid,
    )

    # 4. Verify that the transferred resume URL matches
    # the URL stored in our database.
    if generated_resume_url != submission_data["resume_url"]:
        raise ValueError(
            "Generated resume URL does not match the saved resume."
        )

    # 5. Submit through the configured portal adapter.
    student_details = (
        data.get("student_profile")
        or {}
    )

    portal_result = submit_application(
        portal=submission_data["portal"],
        job_url=submission_data["job_url"],
        resume_url=submission_data["resume_url"],
        student_details=student_details,
    )

    # 6. Require actual portal confirmation.
    if not isinstance(portal_result, dict):
        raise RuntimeError("Invalid response from job portal.")

    if portal_result.get("confirmed") is not True:
        raise RuntimeError(
            "Job portal did not confirm successful submission."
        )

    # 7. Record the confirmed application against
    # the exact database resume used.
    application = record_confirmed_application(
        db=db,
        student_id=student_uuid,
        job_posting_id=job_uuid,
        resume_id=resume_uuid,
        portal=submission_data["portal"],
    )

    return {
        **application,
        "job_title": submission_data["job_title"],
        "job_url": submission_data["job_url"],
        "generated_resume_url": submission_data["resume_url"],
        "portal_confirmation": portal_result,
        "task_type": "submit_job_application",
    }
