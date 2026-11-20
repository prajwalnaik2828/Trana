"""Batch synchronization service.
Owner: Person A.
"""

from typing import Any
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.events.models import ApiError, to_iso_z, utc_now
from app.events.store import AFTER_COMMIT_HOOKS, get_events_since, ingest_event


class SyncRequest(BaseModel):
    """Batch sync request model."""

    model_config = ConfigDict(extra="forbid")

    device_id: str
    user_id: str
    last_cursor: str | None = None
    events: list[dict] = Field(default_factory=list)

    @field_validator("events")
    @classmethod
    def validate_events_max_length(cls, v: list[dict]) -> list[dict]:
        from app import settings

        if len(v) > settings.SYNC_MAX_EVENTS:
            raise ValueError(
                f"Too many events: {len(v)} exceeds maximum {settings.SYNC_MAX_EVENTS}"
            )
        return v


class RejectedItem(BaseModel):
    """Item describing a rejected event."""

    id: str
    reason: str
    detail: str | None = None


class SyncResponse(BaseModel):
    """Batch sync response model."""

    accepted: list[str]
    rejected: list[RejectedItem]
    new_events: list[dict[str, Any]]
    tasks: list[dict[str, Any]]
    cursor: str
    has_more: bool
    server_time: str


def get_open_tasks(session: Session, user_id: str) -> list[dict]:
    """Retrieve open verification tasks for a user.

    Only volunteers receive tasks; other roles receive [].
    """
    from app import settings
    from app.tasks.service import open_tasks_for

    if user_id in settings.volunteer_user_ids():
        return open_tasks_for(session, user_id)
    return []


def sync_batch(session: Session, request: SyncRequest) -> SyncResponse:
    """Process an idempotent batch synchronization request in a single transaction."""
    from app import settings

    # b. Parse last_cursor: null or "" means 0; non-integer string -> 422
    if request.last_cursor is None or request.last_cursor == "":
        cursor_int = 0
    else:
        try:
            cursor_int = int(request.last_cursor)
        except ValueError:
            raise ApiError(
                status=422,
                code="validation_error",
                message=f"Invalid last_cursor '{request.last_cursor}': must be an integer string or null",
            )

    accepted: list[str] = []
    rejected: list[RejectedItem] = []
    stored_event_outs: list[dict] = []
    notifications: list[dict] = []

    try:
        # c. Process events in the order given with ingest_event
        for raw in request.events:
            res = ingest_event(session, raw)
            if res.status in ("stored", "duplicate"):
                if res.event_out:
                    accepted.append(res.event_out["id"])
                elif isinstance(raw, dict) and isinstance(raw.get("id"), str):
                    accepted.append(raw["id"])

                if res.status == "stored":
                    stored_event_outs.append(res.event_out)
                    notifications.extend(res.ctx.notifications)
            elif res.status == "rejected":
                raw_id = (
                    raw.get("id")
                    if isinstance(raw, dict) and isinstance(raw.get("id"), str)
                    else "unknown"
                )
                rejected.append(
                    RejectedItem(
                        id=raw_id,
                        reason=res.reason or "invalid_schema",
                        detail=res.detail,
                    )
                )

        # d. Retrieve new events since cursor
        page_size = settings.SYNC_PAGE_SIZE
        # Request page_size + 1 to determine has_more
        events_found = get_events_since(session, cursor_int, page_size + 1)
        has_more = len(events_found) > page_size
        new_events = events_found[:page_size]

        if new_events:
            cursor = str(new_events[-1]["seq"])
        else:
            cursor = str(cursor_int)

        # e. Tasks for user
        tasks = get_open_tasks(session, request.user_id)

        # f. Commit transaction
        session.commit()
    except Exception:
        session.rollback()
        raise

    # Run after-commit hooks outside transaction
    for hook in AFTER_COMMIT_HOOKS:
        hook(stored_event_outs, notifications)

    # g. Server time
    server_time = to_iso_z(utc_now())

    return SyncResponse(
        accepted=accepted,
        rejected=rejected,
        new_events=new_events,
        tasks=tasks,
        cursor=cursor,
        has_more=has_more,
        server_time=server_time,
    )
