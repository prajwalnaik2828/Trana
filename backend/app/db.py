"""Database connection and session management.
Owner: Person A.
"""

from contextlib import contextmanager
import os
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session

# Relative paths are resolved against REPO ROOT (parents[2] of db.py)
REPO_ROOT = Path(__file__).resolve().parents[2]

Base = declarative_base()

engine = None
SessionLocal = None


def _resolve_path(raw_path: str) -> Path:
    p = Path(raw_path)
    if not p.is_absolute():
        p = REPO_ROOT / p
    return p


def _setup_sqlite_pragmas(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.close()


def configure_engine(path: str | Path | None = None):
    """Rebuild engine and SessionLocal.

    If path is None, reads DB_PATH from environment.
    If path is ':memory:' or starts with 'sqlite://', uses it directly.
    """
    global engine, SessionLocal

    if path is None:
        raw_db_path = os.environ.get("DB_PATH", "backend/data/trana.db")
    else:
        raw_db_path = str(path)

    raw_photo_dir = os.environ.get("PHOTO_DIR", "backend/data/photos")
    photo_path = _resolve_path(raw_photo_dir)
    photo_path.mkdir(parents=True, exist_ok=True)

    if raw_db_path == ":memory:" or raw_db_path == "sqlite:///:memory:":
        db_url = "sqlite:///:memory:"
    elif raw_db_path.startswith("sqlite:///"):
        db_url = raw_db_path
    else:
        db_file = _resolve_path(raw_db_path)
        db_file.parent.mkdir(parents=True, exist_ok=True)
        db_url = f"sqlite:///{db_file.as_posix()}"

    engine = create_engine(
        db_url,
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    event.listen(engine, "connect", _setup_sqlite_pragmas)

    SessionLocal = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=engine,
    )
    return engine


def init_db():
    """Create all tables and register triggers."""
    if engine is None:
        configure_engine()

    import app.events.store  # noqa: F401
    import app.tasks.service  # noqa: F401

    Base.metadata.create_all(bind=engine)

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TRIGGER IF NOT EXISTS abort_event_update
                BEFORE UPDATE ON events
                BEGIN
                    SELECT RAISE(ABORT, 'Events are append-only: updates not allowed');
                END;
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TRIGGER IF NOT EXISTS abort_event_delete
                BEFORE DELETE ON events
                BEGIN
                    SELECT RAISE(ABORT, 'Events are append-only: deletes not allowed');
                END;
                """
            )
        )


def get_session() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a Session."""
    if SessionLocal is None:
        configure_engine()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@contextmanager
def session_scope() -> Generator[Session, None, None]:
    """Context manager for scripts, scheduler, and background tasks."""
    if SessionLocal is None:
        configure_engine()
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


# Initialize default engine
configure_engine()
