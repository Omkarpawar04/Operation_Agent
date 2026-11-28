
import os

import pytest
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import sessionmaker

from db.base import Base
from db import models  # Registers the agent models

from uuid import uuid4
from sqlalchemy import text
from db.models import StudentWorkflowDB


load_dotenv()

TEST_DATABASE_NAME = "finxl_agent_test"

if os.getenv("DB_NAME") == TEST_DATABASE_NAME:
    raise RuntimeError(
        "Test database configuration must not use the application DB name."
    )

test_database_url = URL.create(
    drivername="postgresql+psycopg",
    username=os.getenv("DB_USER"),
    password=os.getenv("DB_PASSWORD"),
    host=os.getenv("DB_HOST"),
    port=int(os.getenv("DB_PORT", "5432")),
    database=TEST_DATABASE_NAME,
)


@pytest.fixture
def db_session():
    engine = create_engine(test_database_url)

    Base.metadata.create_all(bind=engine)

    connection = engine.connect()
    transaction = connection.begin()

    TestingSessionLocal = sessionmaker(
        bind=connection,
        autoflush=False,
        autocommit=False,
        join_transaction_mode="create_savepoint",
    )

    session = TestingSessionLocal()

    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()
        engine.dispose()


@pytest.fixture
def workflow_id(db_session):
    student_id = uuid4()

    # Create a temporary student in the test database.
    db_session.execute(
        text("INSERT INTO students (id) VALUES (:student_id)"),
        {"student_id": student_id},
    )

    # Create the student's workflow.
    workflow = StudentWorkflowDB(
        student_id=student_id,
        current_stage="job_ready",
        status="active",
    )

    db_session.add(workflow)
    db_session.flush()

    return workflow.id