from sqlalchemy import text
from .connection import get_engine

if __name__ == "__main__":
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        print("PostgreSQL connection OK (schema not checked)")
    except Exception:
        raise SystemExit("Database check failed. Check URL, credentials, network and TLS; secrets not printed.") from None
