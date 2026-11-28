
from database import engine
from sqlalchemy import inspect

inspector = inspect(engine)

tables = [
    "resumes",
    "applications",
    "job_postings",
    "drives",
]

for table in tables:
    print("\n" + "=" * 50)
    print("TABLE:", table)

    print("\nCOLUMNS:")
    for column in inspector.get_columns(table):
        print(
            column["name"],
            "| Type:", column["type"],
            "| Nullable:", column["nullable"],
        )

    print("\nFOREIGN KEYS:")
    for fk in inspector.get_foreign_keys(table):
        print(fk)

    print("\nUNIQUE CONSTRAINTS:")
    for constraint in inspector.get_unique_constraints(table):
        print(constraint)
