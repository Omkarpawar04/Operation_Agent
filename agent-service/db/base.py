
from sqlalchemy import Table, Column
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


# Register the existing students table with SQLAlchemy metadata.
# This is only a reference; it does not create or modify the table.
students_table = Table(
    "students",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    extend_existing=True
)

courses_table = Table(
    "courses",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    extend_existing=True
)


def create_agent_tables(engine):
    from db.models import (
        StudentWorkflowDB,
        AgentTaskDB,
        AgentExecutionLog,
        AgentEventDB,
        StudentTopicCompletionDB,
        LearningProgressThresholdDB,
        AgentTaskDependencyDB
    )

    Base.metadata.create_all(bind=engine)

