"""Reset TRANA database to clean empty state.
Can be run safely even while uvicorn is running.
"""

import sys
from pathlib import Path

# Add backend directory to sys.path
backend_dir = Path(__file__).resolve().parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app import db
from app.db import Base, engine, init_db

def reset():
    print("Resetting TRANA database...")
    with engine.begin() as conn:
        conn.execute(db.text("DROP TRIGGER IF EXISTS abort_event_update;"))
        conn.execute(db.text("DROP TRIGGER IF EXISTS abort_event_delete;"))
    Base.metadata.drop_all(bind=engine)
    init_db()
    print("Database reset successfully: 0 events, all tables and triggers clean.")

if __name__ == "__main__":
    reset()
