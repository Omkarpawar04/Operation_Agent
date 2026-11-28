from database import SessionLocal
from sqlalchemy import text

db = SessionLocal()

try:
    sql = """
    UPDATE agent_ai_recommendations
    SET
        status = 'failed',
        error_message = 'Recovered stale processing claim'
    WHERE
        task_id = 'a267e835-bcae-4413-8aad-e8f27540c097'
        AND status = 'processing'
        AND updated_at < NOW() - INTERVAL '5 minutes'
    RETURNING task_id, status
    """

    result = db.execute(text(sql))
    print("Recovered:", result.fetchall())
    db.commit()

except Exception:
    db.rollback()
    raise

finally:
    db.close()
