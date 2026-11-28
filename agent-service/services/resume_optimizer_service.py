
import os
from pathlib import PurePosixPath
from urllib.parse import urlparse

import httpx


BASE_URL = os.getenv(
    "RESUME_OPTIMIZER_BASE_URL",
    "https://ops.datadirectorys.com/resume-optimizer",
).rstrip("/")

TIMEOUT = float(os.getenv("RESUME_OPTIMIZER_TIMEOUT", "120"))


def optimize_resume_for_job(
    original_resume_url: str,
    job_details: dict,
) -> dict:
    if not original_resume_url:
        raise ValueError("Original resume URL is required")

    if not isinstance(job_details, dict):
        raise ValueError("Valid job details are required")

    jd_text = (
        job_details.get("jd_text")
        or job_details.get("description")
        or job_details.get("job_description")
    )

    if not jd_text:
        raise ValueError(
            "Job description is missing. Cannot tailor resume."
        )

    parsed_url = urlparse(original_resume_url)
    filename = PurePosixPath(parsed_url.path).name or "resume.pdf"

    with httpx.Client(timeout=TIMEOUT, follow_redirects=True) as client:

        # 1. Download the original resume
        resume_response = client.get(original_resume_url)
        resume_response.raise_for_status()

        content_type = (
            resume_response.headers.get("content-type", "")
            .split(";")[0]
            .lower()
        )

        if not (
            filename.lower().endswith(".pdf")
            or filename.lower().endswith(".docx")
        ):
            if "pdf" in content_type:
                filename += ".pdf"
            elif "wordprocessingml" in content_type:
                filename += ".docx"
            else:
                raise ValueError(
                    f"Unsupported resume file type: {content_type}"
                )

        if not (
            filename.lower().endswith(".pdf")
            or filename.lower().endswith(".docx")
        ):
            raise ValueError("Resume must be PDF or DOCX")

        # 2. Send original resume and job description
        upload_response = client.post(
            f"{BASE_URL}/api/optimize-resume",
            files={
                "file": (
                    filename,
                    resume_response.content,
                    content_type or "application/octet-stream",
                )
            },
            data={
                "source": "central-placement-agent",
                "jd_text": jd_text,
            },
        )
        upload_response.raise_for_status()

        upload_data = upload_response.json()
        resume_id = upload_data.get("id")

        if not resume_id:
            raise RuntimeError(
                "Optimizer did not return a resume ID"
            )

        # 3. Optimize the uploaded resume
        optimization_response = client.post(
            f"{BASE_URL}/api/resumes/{resume_id}/optimize"
        )
        optimization_response.raise_for_status()

        optimization_data = optimization_response.json()

        # 4. Generate final DOCX and PDF
        generation_response = client.post(
            f"{BASE_URL}/api/resumes/{resume_id}/generate",
            data={"template_id": "professional"},
        )
        generation_response.raise_for_status()

        generation_data = generation_response.json()

        generated_id = generation_data.get("id", resume_id)

        return {
            "success": True,
            "optimizer_resume_id": str(resume_id),
            "generated_resume_id": str(generated_id),
            "job_title": (
                generation_data.get("job_title")
                or job_details.get("title")
            ),
            "pdf_url": generation_data.get("pdf_url"),
            "docx_url": generation_data.get("docx_url"),
            "optimization": optimization_data,
            "analysis": upload_data.get("resume_analysis"),
            "job_analysis": upload_data.get("job_analysis"),
            "match": upload_data.get("match"),
        }
