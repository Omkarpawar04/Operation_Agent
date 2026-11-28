
from database import SessionLocal
from services.event_service import get_unprocessed_events, process_batch_event


def process_pending_events():
    db = SessionLocal()

    try:
        # Atomically claim available events.
        events = get_unprocessed_events(db)

        for event in events:
            try:
                result = process_batch_event(db, event.id)
                print(f"Event {event.id}: {result}")

            except Exception as error:
                db.rollback()
                print(f"Event {event.id} failed: {error}")

    finally:
        db.close()
