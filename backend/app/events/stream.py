"""Server-Sent Events broadcasting and stream engine.
Owner: Person A.
"""

import asyncio
import json
import threading
from typing import Any

from app.events.store import register_after_commit

_LAST_PUBLISHED_STATE_VERSION: str | None = None


class Broadcaster:
    """Thread-safe Server-Sent Events broadcaster."""

    def __init__(self):
        self._subscribers: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = set()
        self._lock = threading.Lock()

    def subscribe(self) -> tuple[asyncio.AbstractEventLoop, asyncio.Queue]:
        """Subscribe current running event loop. Returns (loop, queue)."""
        loop = asyncio.get_running_loop()
        q = asyncio.Queue()
        with self._lock:
            self._subscribers.add((loop, q))
        return loop, q

    def unsubscribe(self, loop: asyncio.AbstractEventLoop, q: asyncio.Queue):
        """Unsubscribe queue cleanly."""
        with self._lock:
            self._subscribers.discard((loop, q))

    def publish(self, name: str, data: dict):
        """Thread-safe publish of an SSE formatted event."""
        msg = f"event: {name}\ndata: {json.dumps(data)}\n\n"
        with self._lock:
            to_remove = set()
            for loop, q in self._subscribers:
                try:
                    if loop.is_closed():
                        to_remove.add((loop, q))
                    else:
                        loop.call_soon_threadsafe(q.put_nowait, msg)
                except Exception:
                    to_remove.add((loop, q))
            self._subscribers -= to_remove


broadcaster = Broadcaster()


def publish_state_if_changed(version: str):
    """Publish plan_updated only when version differs from the last published one."""
    global _LAST_PUBLISHED_STATE_VERSION
    if version != _LAST_PUBLISHED_STATE_VERSION:
        _LAST_PUBLISHED_STATE_VERSION = version
        broadcaster.publish("plan_updated", {"state_version": version})


def on_after_commit(stored_event_outs: list[dict], notifications: list[dict]):
    """Hook invoked after transaction commits to publish live events."""
    if not stored_event_outs and not notifications:
        return

    camp_ids: set[str] = set()
    road_ids: set[str] = set()
    for ev in stored_event_outs:
        broadcaster.publish("event_added", ev)

        ev_type = ev.get("type")
        subject = ev.get("subject")
        payload = ev.get("payload", {})

        if ev_type in ("camp_status", "shortage_request"):
            if subject:
                camp_ids.add(subject)
        elif ev_type == "site_registered" and payload.get("kind") == "camp":
            if subject:
                camp_ids.add(subject)
        elif ev_type in ("verification_report", "delivery_update"):
            c_id = payload.get("camp_id")
            if c_id:
                camp_ids.add(c_id)
        elif ev_type == "stock_report":
            if subject:
                camp_ids.add(subject)
        elif ev_type == "road_status":
            r_id = payload.get("road_id") or subject
            if r_id:
                road_ids.add(r_id)

    if camp_ids or road_ids:
        broadcaster.publish("state_changed", {
            "camp_ids": sorted(camp_ids),
            "road_ids": sorted(road_ids),
        })

    # Flush notifications
    for n in notifications:
        name = n.get("name")
        data = n.get("data", {})
        if name:
            broadcaster.publish(name, data)

    # Check state_version
    try:
        from app.db import session_scope
        from app.events.camp_state import load_state

        with session_scope() as session:
            st = load_state(session)
            publish_state_if_changed(st["state_version"])
    except Exception:
        pass


# Register hook at module import
register_after_commit(on_after_commit)
