
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import AgentTaskDB, AgentTaskDependencyDB

TERMINAL_BLOCKING_STATUSES = {
    "needs_human",
    "blocked",
}
def add_task_dependency(
    db: Session,
    task_id: UUID,
    depends_on_task_id: UUID
) -> AgentTaskDependencyDB:
    """
    Register that task_id must wait for depends_on_task_id.

    Does not commit the transaction. The caller controls the commit.
    """

    # 1. Prevent a task from depending on itself.
    if task_id == depends_on_task_id:
        raise ValueError("A task cannot depend on itself")

    # 2. Verify that both tasks exist.
    task = db.get(AgentTaskDB, task_id)
    dependency_task = db.get(AgentTaskDB, depends_on_task_id)

    if task is None or dependency_task is None:
        raise ValueError("One or both tasks do not exist")

    if task.status != "pending":
        raise ValueError("Dependencies can only be added to pending tasks")

    # 3. Both tasks must belong to the same student workflow.
    if task.workflow_id != dependency_task.workflow_id:
        raise ValueError(
            "Tasks from different workflows cannot be connected"
        )

    # 4. Prevent duplicate dependencies.
    existing = db.execute(
        select(AgentTaskDependencyDB).where(
            AgentTaskDependencyDB.task_id == task_id,
            AgentTaskDependencyDB.depends_on_task_id == depends_on_task_id
        )
    ).scalar_one_or_none()

    if existing:
        return existing

    # 5. Check whether adding this dependency creates a cycle.
    # Follow the prerequisites of depends_on_task_id.
    visited = set()
    stack = [depends_on_task_id]

    while stack:
        current_task_id = stack.pop()

        if current_task_id == task_id:
            raise ValueError("Circular task dependency detected")

        if current_task_id in visited:
            continue

        visited.add(current_task_id)

        prerequisite_ids = db.execute(
            select(AgentTaskDependencyDB.depends_on_task_id).where(
                AgentTaskDependencyDB.task_id == current_task_id
            )
        ).scalars().all()

        stack.extend(prerequisite_ids)

    # 6. Create the dependency.
    dependency = AgentTaskDependencyDB(
        task_id=task_id,
        depends_on_task_id=depends_on_task_id
    )

    db.add(dependency)
    db.flush()

    return dependency



def get_task_readiness(db: Session, task_id: UUID) -> dict:
    task = db.get(AgentTaskDB, task_id)

    if task is None:
        raise ValueError("Task not found")

    dependencies = db.execute(
        select(AgentTaskDependencyDB).where(
            AgentTaskDependencyDB.task_id == task_id
        )
    ).scalars().all()

    waiting_for = []
    blocked_by = []

    for dependency in dependencies:
        prerequisite = db.get(
            AgentTaskDB,
            dependency.depends_on_task_id
        )

        # A missing prerequisite cannot ever complete.
        if prerequisite is None:
            blocked_by.append({
                "task_id": str(dependency.depends_on_task_id),
                "status": "missing",
                "reason": "Prerequisite task does not exist",
            })
            continue

        prerequisite_status = prerequisite.status

        # A prerequisite requiring human intervention cannot proceed
        # automatically. A blocked prerequisite also blocks this task.
        if prerequisite_status in TERMINAL_BLOCKING_STATUSES:
            blocked_by.append({
                "task_id": str(prerequisite.id),
                "task_type": prerequisite.task_type,
                "status": prerequisite_status,
                "reason": prerequisite.error_message
                    or "Prerequisite cannot proceed automatically",
            })

        # Any prerequisite that has not succeeded is still outstanding.
        elif prerequisite_status != "succeeded":
            waiting_for.append({
                "task_id": str(prerequisite.id),
                "task_type": prerequisite.task_type,
                "status": prerequisite_status,
            })

    return {
        "task_id": str(task_id),
        "is_ready": not waiting_for and not blocked_by,
        "is_blocked": bool(blocked_by),
        "waiting_for": waiting_for,
        "blocked_by": blocked_by,
    }


DEPENDENCY_BLOCK_MESSAGE = (
    "Task blocked because a prerequisite cannot proceed."
)


def promote_ready_tasks(
    db: Session,
    workflow_id: UUID
) -> list[UUID]:

    db.flush()


    promoted_task_ids = []

    while True:
        changed = False

        # Include pending tasks and tasks previously blocked
        # specifically by this dependency service.
        candidate_tasks = db.execute(
            select(AgentTaskDB)
            .where(
                AgentTaskDB.workflow_id == workflow_id,
                (
                    (AgentTaskDB.status == "pending")
                    |
                    (
                        (AgentTaskDB.status == "blocked")
                        & AgentTaskDB.error_message.startswith(
                            DEPENDENCY_BLOCK_MESSAGE
                        )
                    )
                ),
            )
            .order_by(AgentTaskDB.created_at.asc())
        ).scalars().all()

        for task in candidate_tasks:
            readiness = get_task_readiness(db, task.id)

            if readiness["is_blocked"]:
                reasons = [
                    (
                        f"{item.get('task_type', 'Prerequisite')} "
                        f"({item['task_id']}) has status "
                        f"'{item['status']}': {item['reason']}"
                    )
                    for item in readiness["blocked_by"]
                ]

                new_error = (
                    DEPENDENCY_BLOCK_MESSAGE + " "
                    + "; ".join(reasons)
                )

                if task.status != "blocked" or task.error_message != new_error:
                    task.status = "blocked"
                    task.error_message = new_error
                    task.next_retry_at = None
                    changed = True

            elif readiness["is_ready"]:
                if task.status != "ready":
                    task.status = "ready"
                    task.error_message = None
                    task.next_retry_at = None

                    promoted_task_ids.append(task.id)
                    changed = True

            else:
                # The prerequisite is no longer terminally blocked,
                # but it has not succeeded yet. Return this task to
                # pending so it can be reconsidered later.
                if task.status == "blocked":
                    task.status = "pending"
                    task.error_message = None
                    changed = True

        db.flush()

        if not changed:
            break

    return promoted_task_ids
