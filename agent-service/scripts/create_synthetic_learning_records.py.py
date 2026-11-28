
from uuid import UUID
from sqlalchemy import select

from db.base import students_table

from database import SessionLocal
from db.models import AgentEventDB, StudentTopicCompletionDB

STUDENT_ID = UUID("4d392da1-9f4d-44f5-84e3-42c7fb838d14")
BATCH_ID = UUID("22222222-2222-4222-8222-222222222222")

# Five fixed synthetic module IDs.
MODULE_IDS = [
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"),
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"),
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3"),
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4"),
    UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5"),
]

db = SessionLocal()

student_exists = db.execute(
    select(students_table.c.id).where(
        students_table.c.id == STUDENT_ID
    )
).first()

if student_exists is None:
    raise ValueError(
        f"Student {STUDENT_ID} does not exist. "
        "Cannot create synthetic learning records."
    )

try:
    for module_id in MODULE_IDS:

        # Skip modules already completed by this student.
        existing = db.execute(
            select(StudentTopicCompletionDB).where(
                StudentTopicCompletionDB.student_id == STUDENT_ID,
                StudentTopicCompletionDB.module_id == module_id
            )
        ).scalar_one_or_none()

        if existing:
            print("Already completed:", module_id)
            continue

        # Create a supporting event.
        event = AgentEventDB(
            event_type="module_completed_test",
            batch_id=BATCH_ID,
            module_id=module_id,
            completed_by=None,
            processed=True
        )

        db.add(event)
        db.flush()

        # Record the synthetic topic completion.
        completion = StudentTopicCompletionDB(
            student_id=STUDENT_ID,
            batch_id=BATCH_ID,
            module_id=module_id,
            event_id=event.id
        )

        db.add(completion)

        print("Created completion:", module_id)

    db.commit()

    print("\nSynthetic learning records created successfully.")

except Exception:
    db.rollback()
    raise

finally:
    db.close()
