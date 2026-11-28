
import sys
from pathlib import Path

# Add agent-service root to Python import path.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import SessionLocal
from sqlalchemy import text

db = SessionLocal()

try:
    query = text("""
        SELECT id, task_type, status, error_message
        FROM agent_tasks
        WHERE id IN (
            :resume_task_id,
            :application_task_id
        )
        ORDER BY created_at
    """)

    rows = db.execute(
        query,
        {
            "resume_task_id": "919f6808-7d61-4568-8a98-e56e51624786",
            "application_task_id": "24ff2c45-b274-4990-a536-2029668067b3",
        },
    ).fetchall()

    for row in rows:
        print(row)

finally:
    db.close()
