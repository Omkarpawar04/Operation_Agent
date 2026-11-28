
class PortalNotConfiguredError(Exception):
    pass


def submit_application(
    portal: str,
    job_url: str,
    resume_url: str,
    student_details: dict,
) -> dict:
    """
    Portal integration contract.

    A real implementation must submit the application and
    verify confirmation from the portal.

    Never return confirmed=True without actual confirmation.
    """

    raise PortalNotConfiguredError(
        f"No submission adapter configured for portal: {portal}"
    )
