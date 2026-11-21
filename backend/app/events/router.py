"""Events and state router.
Owner: Person A.
"""

import asyncio
from http import HTTPStatus
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db import get_session
from app.events.camp_state import load_state, public_view
from app.events.models import ApiError, to_iso_z, utc_now
from app.events.store import get_events_since
from app.events.stream import broadcaster

router = APIRouter()


@router.get("/state/camps")
def get_state_camps(session: Session = Depends(get_session)) -> dict[str, Any]:
    """Get current camps state."""
    st = public_view(load_state(session))
    return {
        "as_of": to_iso_z(utc_now()),
        "state_version": st["state_version"],
        "camps": st["camps"],
    }


@router.get("/state/depots")
def get_state_depots(session: Session = Depends(get_session)) -> dict[str, Any]:
    """Get current depots state."""
    st = public_view(load_state(session))
    return {
        "as_of": to_iso_z(utc_now()),
        "state_version": st["state_version"],
        "depots": st["depots"],
    }


@router.get("/state/roads")
def get_state_roads(session: Session = Depends(get_session)) -> dict[str, Any]:
    """Get current roads state."""
    st = public_view(load_state(session))
    return {
        "as_of": to_iso_z(utc_now()),
        "state_version": st["state_version"],
        "roads": st["roads"],
    }


@router.get("/state/events")
def get_state_events(
    since: str | None = Query(None, description="Cursor seq"),
    limit: int | None = Query(None, description="Limit of events"),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Get page of stored events ordered by seq."""
    from app import settings

    if limit is None:
        effective_limit = settings.STATE_EVENTS_DEFAULT_LIMIT
    else:
        effective_limit = limit

    if effective_limit < 1 or effective_limit > settings.STATE_EVENTS_MAX_LIMIT:
        raise ApiError(
            HTTPStatus.UNPROCESSABLE_ENTITY,
            "validation_error",
            f"limit must be between 1 and {settings.STATE_EVENTS_MAX_LIMIT}",
        )

    if since is None or since == "":
        cursor_int = 0
    else:
        try:
            cursor_int = int(since)
        except ValueError:
            raise ApiError(
                HTTPStatus.UNPROCESSABLE_ENTITY,
                "validation_error",
                f"Invalid 'since' cursor: must be an integer string, got '{since}'",
            )

    rows = get_events_since(session, cursor_int, effective_limit + 1)
    has_more = len(rows) > effective_limit
    events = rows[:effective_limit]
    cursor = str(events[-1]["seq"]) if events else str(cursor_int)

    return {
        "events": events,
        "cursor": cursor,
        "has_more": has_more,
    }


@router.get("/stream")
async def stream_events(request: Request) -> StreamingResponse:
    """Server-Sent Events live stream."""
    from app import settings

    loop, queue = broadcaster.subscribe()

    async def event_generator():
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(
                        queue.get(),
                        timeout=float(settings.SSE_KEEPALIVE_SECONDS),
                    )
                    yield msg
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            broadcaster.unsubscribe(loop, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/dev/reset")
def dev_reset():
    """Reset the database to clean empty state (for demo and simulation restarts)."""
    from app import db
    from app.db import Base, engine, init_db

    with engine.begin() as conn:
        conn.execute(db.text("DROP TRIGGER IF EXISTS abort_event_update;"))
        conn.execute(db.text("DROP TRIGGER IF EXISTS abort_event_delete;"))
    Base.metadata.drop_all(bind=engine)
    init_db()

    broadcaster.publish("state_changed", {"camp_ids": [], "road_ids": [], "reset": True})
    broadcaster.publish("plan_updated", {"state_version": ""})
    return {"ok": True, "message": "Database reset successfully"}
