
import time

from datetime import datetime, timezone

from sqlalchemy import select, or_, and_

from services.event_worker import process_pending_events
from services.progression_service import process_task_progression
from db.models import AgentTaskDB, StudentWorkflowDB
from database import SessionLocal
from services.worker_service import (
    claim_next_task,
    execute_claimed_task
)

def run_worker(poll_interval: int = 5):

    print("Central Placement Worker started...")

    try:
        while True:
            print("\nChecking for available tasks...")

            run_worker_once()

            time.sleep(poll_interval)

    except KeyboardInterrupt:
        print("\nCentral Placement Worker stopped.")


def get_workflows_with_tasks(db):

    current_time = datetime.now(timezone.utc)

    
    statement = (
    select(AgentTaskDB.workflow_id)
    .where(
        or_(
            AgentTaskDB.status.in_(["pending", "ready"]),
            and_(
                AgentTaskDB.status == "retry_wait",
                AgentTaskDB.next_retry_at <= current_time
            )
        )
    )
    .distinct()
)


    return list(db.execute(statement).scalars().all())


def process_pending_progressions(db, limit=20, workflow_id=None):
    """
    Recover successful tasks whose progression decisions
    are pending or whose retry delay has expired.
    """

    current_time = datetime.now(timezone.utc)

    statement = (
        select(AgentTaskDB.id)
        .where(
            AgentTaskDB.status == "succeeded",
            or_(
                AgentTaskDB.progression_status == "pending",
                and_(
                    AgentTaskDB.progression_status == "retry_wait",
                    AgentTaskDB.next_retry_at <= current_time,
                ),
            ),
        )
        .order_by(AgentTaskDB.updated_at.asc())
        .limit(limit)
    )

    # Optional filter for testing a specific workflow.
    if workflow_id is not None:
        statement = statement.where(
            AgentTaskDB.workflow_id == workflow_id
        )

    task_ids = db.execute(statement).scalars().all()

    if not task_ids:
        return

    print(f"Found {len(task_ids)} pending progression decisions.")

    for task_id in task_ids:
        try:
            result = process_task_progression(
                db=db,
                task_id=task_id,
            )

            print(
                f"Recovered progression for task {task_id}:",
                result,
            )

        except Exception as error:
            db.rollback()

            print(
                f"Progression recovery failed for task "
                f"{task_id}: {error}"
            )



def run_worker_once(progression_workflow_id=None):
    print("Checking for pending trainer events...")
    process_pending_events()

    db = SessionLocal()

    try:
        process_pending_progressions(
            db,
            workflow_id=progression_workflow_id,
        )

        workflow_ids = get_workflows_with_tasks(db)

        if not workflow_ids:
            print("No tasks available.")
            return

        for workflow_id in workflow_ids:
            try:
                # Skip workflows belonging to placed students.

                task = claim_next_task(
                    db=db,
                    workflow_id=workflow_id,
                )

                if task is None:
                    continue

                print(
                    f"Executing task: {task.task_type} "
                    f"| Task ID: {task.id}"
                )

                result = execute_claimed_task(
                    db=db,
                    task=task,
                )

                print("Execution result:", result)

            except Exception as error:
                print(
                    f"Error processing workflow "
                    f"{workflow_id}: {error}"
                )
                db.rollback()
                continue

    finally:
        db.close()



if __name__ == "__main__":
    run_worker(poll_interval=5)