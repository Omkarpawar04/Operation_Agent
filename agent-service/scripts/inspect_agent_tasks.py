
import sys
from pathlib import Path

# Add agent-service root directory to Python import path.
PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from database import engine
from sqlalchemy import inspect

inspector = inspect(engine)

print("AGENT_TASKS COLUMNS:")

for column in inspector.get_columns("agent_tasks"):
    print(
        column["name"],
        "| Type:", column["type"],
        "| Nullable:", column["nullable"],
    )
