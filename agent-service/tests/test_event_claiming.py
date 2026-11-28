
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from db.models import AgentEventDB
from services.event_service import get_unprocessed_events

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

def create_event(db):
    event = AgentEventDB(
        event_type="topic_completed",
        batch_id=uuid4(),
        module_id=uuid4(),
        processed=False,
        processing=False,
        claimed_at=None,
    )

    db.add(event)
    db.commit()
    db.refresh(event)

    return event


def test_worker_claims_unprocessed_event(db_session):
    db = db_session

    event = create_event(db)

    claimed_events = get_unprocessed_events(db)

    assert len(claimed_events) == 1
    assert claimed_events[0].id == event.id
    assert claimed_events[0].processing is True
    assert claimed_events[0].claimed_at is not None


def test_second_claim_skips_already_claimed_event(db_session):
    db = db_session

    event = create_event(db)

    # First worker claims the event.
    first_claim = get_unprocessed_events(db)

    assert len(first_claim) == 1
    assert first_claim[0].id == event.id

    # Second worker should not receive the same event.
    second_claim = get_unprocessed_events(db)

    assert len(second_claim) == 0


def test_stale_event_claim_can_be_recovered(db_session):
    db = db_session

    event = create_event(db)

    # Simulate a worker that claimed the event five minutes ago.
    event.processing = True
    event.claimed_at = (
        datetime.now(timezone.utc) - timedelta(minutes=10)
    )
    db.commit()

    # Another worker should be able to reclaim it.
    claimed_events = get_unprocessed_events(
        db,
        claim_timeout_minutes=5,
    )

    assert len(claimed_events) == 1
    assert claimed_events[0].id == event.id
    assert claimed_events[0].processing is True
    assert claimed_events[0].claimed_at is not None


def test_two_workers_use_independent_sessions(db_session):
    engine = db_session.get_bind().engine

    SessionFactory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

    worker1_db = SessionFactory()
    worker2_db = SessionFactory()

    event = None

    try:
        event = create_event(worker1_db)

        # Worker 1 locks the event row.
        worker1_db.execute(
            select(AgentEventDB)
            .where(AgentEventDB.id == event.id)
            .with_for_update()
        ).scalar_one()

        # Worker 2 attempts to claim the event.
        worker2_claim = get_unprocessed_events(worker2_db)

        # Worker 2 must skip the locked event.
        assert all(
            claimed.id != event.id
            for claimed in worker2_claim
        )

        # Release Worker 1's lock.
        worker1_db.rollback()

        # Worker 2 should now be able to claim it.
        worker2_claim = get_unprocessed_events(worker2_db)

        assert len(worker2_claim) == 1
        assert worker2_claim[0].id == event.id
        assert worker2_claim[0].processing is True

    finally:
        worker1_db.rollback()
        worker2_db.rollback()

        if event is not None:
            worker2_db.query(AgentEventDB).filter(
                AgentEventDB.id == event.id
            ).delete(synchronize_session=False)
            worker2_db.commit()

        worker1_db.close()
        worker2_db.close()