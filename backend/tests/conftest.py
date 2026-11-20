"""Pytest fixtures and test helpers.
Owner: Person A.
"""

import json
from pathlib import Path
from typing import Any
import uuid
from fastapi.testclient import TestClient
import pytest

from app import db
from app.db import get_session
from app.events.models import to_iso_z, utc_now
from app.main import app


@pytest.fixture(autouse=True)
def disable_scheduler(monkeypatch):
    """Automatically disable APScheduler during testing."""
    monkeypatch.setenv("TRANA_DISABLE_SCHEDULER", "1")


@pytest.fixture
def contracts_dir() -> Path:
    """Path to /contracts directory."""
    return Path(__file__).resolve().parents[2] / "contracts"


@pytest.fixture
def sample_event(contracts_dir: Path):
    """Load a sample event from contracts/sample_events."""

    def _loader(name: str) -> Any:
        filename = name if name.endswith(".json") else f"{name}.json"
        path = contracts_dir / "sample_events" / filename
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)

    return _loader


@pytest.fixture
def make_event():
    """Event builder helper with valid defaults matching schema."""

    def _builder(
        type: str,
        subject: str,
        payload: dict,
        **overrides: Any,
    ) -> dict:
        event = {
            "id": str(uuid.uuid4()),
            "type": type,
            "subject": subject,
            "payload": payload,
            "severity": "info",
            "source": "camp_lead",
            "author_id": "test-user",
            "device_time": to_iso_z(utc_now()),
            "schema_version": "1",
        }
        event.update(overrides)
        return event

    return _builder


@pytest.fixture
def tmp_db(tmp_path: Path):
    """Configure a fresh SQLite test database with tables and triggers."""
    db_file = tmp_path / "test.db"
    db.configure_engine(db_file)
    db.init_db()
    session = db.SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
        db.configure_engine()


@pytest.fixture
def client(tmp_db):
    """FastAPI TestClient using the isolated tmp_db session."""

    def _override_get_session():
        yield tmp_db

    app.dependency_overrides[get_session] = _override_get_session
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
    app.dependency_overrides.clear()
