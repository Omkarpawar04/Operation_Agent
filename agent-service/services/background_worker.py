
import time

from datetime import datetime, timezone

from sqlalchemy import select, or_, and_

from services.event_worker import process_pending_events

from db.models import AgentTaskDB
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
                AgentTaskDB.status == "pending",
                and_(
                    AgentTaskDB.status == "retry_wait",
                    AgentTaskDB.next_retry_at <= current_time
                )
            )
        )
        .distinct()
    )

    return list(db.execute(statement).scalars().all())




def run_worker_once():

    print("Checking for pending trainer events...")
    process_pending_events()

    db = SessionLocal()

    try:
        workflow_ids = get_workflows_with_tasks(db)

        if not workflow_ids:
            print("No tasks available.")
            return

        for workflow_id in workflow_ids:

            try:
                task = claim_next_task(
                    db=db,
                    workflow_id=workflow_id
                )

                if task is None:
                    continue

                print(
                    f"Executing task: {task.task_type} "
                    f"| Task ID: {task.id}"
                )

                result = execute_claimed_task(
                    db=db,
                    task=task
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
