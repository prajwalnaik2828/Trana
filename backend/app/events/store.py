"""Append-only event store and ingestion engine.
Owner: Person A.
"""

from dataclasses import dataclass, field
import json
from typing import Any, Callable

from sqlalchemy import Column, Integer, String, Text
from app.db import Base
from app.events.models import event_to_out, to_iso_z, utc_now


class EventModel(Base):
    """SQLAlchemy model for events table.

    Append-only; SQL triggers abort any UPDATE or DELETE operations.
    """

    __tablename__ = "events"

    seq = Column(Integer, primary_key=True, autoincrement=True)
    id = Column(String(36), unique=True, nullable=False, index=True)
    type = Column(String(64), nullable=False, index=True)
    subject = Column(String(64), nullable=False, index=True)
    severity = Column(String(16), nullable=False)
    source = Column(String(32), nullable=False)
    author_id = Column(String(64), nullable=False)
    device_time = Column(String(64), nullable=False)
    server_time = Column(String(64), nullable=False)
    verified_by = Column(String(64), nullable=True)
    location_json = Column(Text, nullable=True)
    payload_json = Column(Text, nullable=False)
    schema_version = Column(String(8), nullable=False)


class PlanModel(Base):
    """SQLAlchemy model for plans table."""

    __tablename__ = "plans"

    plan_id = Column(String(64), primary_key=True)
    state_version = Column(String(64), nullable=False)
    plan_json = Column(Text, nullable=False)
    created_at = Column(String(64), nullable=False)


# Registries
POST_INGEST_HOOKS: list[Callable] = []
AFTER_COMMIT_HOOKS: list[Callable] = []


def register_post_ingest(fn: Callable):
    """Register a hook to run inside transaction after event append."""
    POST_INGEST_HOOKS.append(fn)


def register_after_commit(fn: Callable):
    """Register a hook to run after transaction commit."""
    AFTER_COMMIT_HOOKS.append(fn)


class IngestContext:
    """Context holding notifications generated during ingestion."""

    def __init__(self):
        self.notifications: list[dict[str, Any]] = []

    def notify(self, name: str, data: dict):
        """Queue a notification."""
        self.notifications.append({"name": name, "data": data})


@dataclass
class IngestResult:
    """Result of event ingestion."""

    status: str  # "stored" | "duplicate" | "rejected"
    event_out: dict | None = None
    reason: str | None = None
    detail: str | None = None
    ctx: IngestContext = field(default_factory=IngestContext)


def _model_to_dict(model: EventModel) -> dict:
    row_dict = {
        "id": model.id,
        "type": model.type,
        "subject": model.subject,
        "payload": json.loads(model.payload_json),
        "severity": model.severity,
        "source": model.source,
        "author_id": model.author_id,
        "device_time": model.device_time,
        "server_time": model.server_time,
        "seq": model.seq,
        "verified_by": model.verified_by,
        "schema_version": model.schema_version,
    }
    if model.location_json is not None:
        row_dict["location"] = json.loads(model.location_json)
    return event_to_out(row_dict)


def is_registered(session, site_id: str, kind: str | None = None) -> bool:
    """Check if a site (camp or depot) is registered in the event store.

    A site is registered if a site_registered event exists with that subject
    and matching payload.kind (if kind is specified).
    """
    events = (
        session.query(EventModel)
        .filter(
            EventModel.type == "site_registered",
            EventModel.subject == site_id,
        )
        .all()
    )
    if not events:
        return False
    if kind is None:
        return True
    for ev in events:
        try:
            p = json.loads(ev.payload_json)
            if p.get("kind") == kind:
                return True
        except Exception:
            continue
    return False


def append_event(
    session, event: dict, server_time: str | None = None
) -> tuple[dict, bool]:
    """Append event to the event store. Never update or delete.

    Returns (event_out, created). If id already exists, created is False and
    the existing event is returned.
    """
    existing = session.query(EventModel).filter_by(id=event["id"]).first()
    if existing is not None:
        return _model_to_dict(existing), False

    # Remove client-sent server_time and seq
    ev = dict(event)
    ev.pop("server_time", None)
    ev.pop("seq", None)

    st = server_time or to_iso_z(utc_now())
    loc_json = (
        json.dumps(ev["location"]) if ev.get("location") is not None else None
    )
    payload_val = ev["payload"]
    payload_json = (
        json.dumps(payload_val)
        if not isinstance(payload_val, str)
        else payload_val
    )

    new_model = EventModel(
        id=ev["id"],
        type=ev["type"],
        subject=ev["subject"],
        severity=ev["severity"],
        source=ev["source"],
        author_id=ev["author_id"],
        device_time=ev["device_time"],
        server_time=st,
        verified_by=ev.get("verified_by"),
        location_json=loc_json,
        payload_json=payload_json,
        schema_version=ev["schema_version"],
    )
    session.add(new_model)
    session.flush()

    return _model_to_dict(new_model), True


def get_event(session, event_id: str) -> dict | None:
    """Get event by id."""
    m = session.query(EventModel).filter_by(id=event_id).first()
    return _model_to_dict(m) if m else None


def get_events_since(session, after_seq: int, limit: int) -> list[dict]:
    """Get events strictly after after_seq ordered by seq ASC."""
    models = (
        session.query(EventModel)
        .filter(EventModel.seq > after_seq)
        .order_by(EventModel.seq.asc())
        .limit(limit)
        .all()
    )
    return [_model_to_dict(m) for m in models]


def all_events(session) -> list[dict]:
    """Get all events ordered by seq ASC."""
    models = session.query(EventModel).order_by(EventModel.seq.asc()).all()
    return [_model_to_dict(m) for m in models]


def count_events(session) -> int:
    """Total event count."""
    return session.query(EventModel).count()


def ingest_event(session, raw: dict, trusted: bool = False) -> IngestResult:
    """Ingest a raw event dictionary through validation and append.

    Steps:
      1. If raw has a string id that already exists -> "duplicate" (no hooks)
      2. Validate raw event (skip subject existence if trusted)
      3. Append event
      4. Run POST_INGEST_HOOKS (exceptions propagate)
    """
    from app.events.validation import validate_event

    ctx = IngestContext()

    event_id = raw.get("id") if isinstance(raw, dict) else None
    if isinstance(event_id, str):
        existing = get_event(session, event_id)
        if existing is not None:
            return IngestResult(
                status="duplicate", event_out=existing, ctx=ctx
            )

    val_err = validate_event(session, raw, trusted=trusted)
    if val_err is not None:
        reason, detail = val_err
        return IngestResult(
            status="rejected", reason=reason, detail=detail, ctx=ctx
        )

    event_out, created = append_event(session, raw)
    if not created:
        return IngestResult(
            status="duplicate", event_out=event_out, ctx=ctx
        )

    for hook in POST_INGEST_HOOKS:
        hook(session, event_out, ctx)

    return IngestResult(status="stored", event_out=event_out, ctx=ctx)
