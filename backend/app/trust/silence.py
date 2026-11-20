"""Silent camp detection scheduler and pure silence logic.
Owner: Person A.
"""

from contextlib import nullcontext
from datetime import datetime
import threading
from typing import Any, Callable

from app import settings
from app.events.models import age_minutes, utc_now

# Registry for callbacks running on every background tick
TICK_HANDLERS: list[Callable[[Any, dict, datetime, dict], None]] = []

_last_silent: set[str] = set()
_tick_lock = threading.Lock()


def silence_reference_time(
    camp_facts_last_report: datetime | None,
    registration_time: datetime,
) -> datetime:
    """Determine reference time for camp silence calculation (D10).

    Uses the camp's last report observation time, or the registration time
    if it has never reported.
    """
    if camp_facts_last_report is not None:
        return camp_facts_last_report
    return registration_time


def is_silent(reference_time: datetime, now: datetime) -> bool:
    """Return True if time elapsed since reference_time exceeds settings.SILENT_AFTER_MIN."""
    return age_minutes(now, reference_time) > float(settings.SILENT_AFTER_MIN)


def register_tick(fn: Callable[[Any, dict, datetime, dict], None]):
    """Register a tick handler function fn(session, state, now, ctx).

    Called on every silence_tick inside the open database session.
    """
    TICK_HANDLERS.append(fn)


def silence_tick(
    now: datetime | None = None,
    session_factory: Callable | None = None,
) -> dict:
    """Execute the silence check tick.

    Thread-safe and testable (accepts custom 'now' and 'session_factory').
    1. Loads current state at 'now'.
    2. Compares silent camps with _last_silent.
    3. Publishes 'state_changed' with transitioned camp IDs.
    4. Calls events.stream.publish_state_if_changed(state_version).
    5. Runs all registered TICK_HANDLERS.
    6. Updates _last_silent.
    """
    global _last_silent

    t = now or utc_now()

    if session_factory is not None:
        sess_ctx = session_factory()
    else:
        from app.db import session_scope

        sess_ctx = session_scope()

    from sqlalchemy.orm import Session

    if isinstance(sess_ctx, Session):
        cm = nullcontext(sess_ctx)
    elif hasattr(sess_ctx, "__enter__"):
        cm = sess_ctx
    else:
        cm = nullcontext(sess_ctx)

    with cm as session:
        from app.events.camp_state import load_state
        from app.events.stream import broadcaster, publish_state_if_changed

        state = load_state(session, now=t)

        current_silent = {
            c["camp_id"]
            for c in state.get("camps", [])
            if c.get("silent")
        }

        with _tick_lock:
            changed_ids = current_silent ^ _last_silent
            if changed_ids:
                broadcaster.publish(
                    "state_changed", {"camp_ids": sorted(changed_ids)}
                )
            _last_silent = set(current_silent)

        publish_state_if_changed(state["state_version"])

        ctx: dict[str, Any] = {}
        for handler in TICK_HANDLERS:
            try:
                handler(session, state, t, ctx)
            except Exception:
                pass

        return state
