"""Tests for append-only event store and ingestion guarantees.
Owner: Person A.
"""

import uuid
import pytest
from sqlalchemy import exc, text

from app.events import store
from app.events.store import (
    count_events,
    get_events_since,
    ingest_event,
)


def test_no_update_or_delete_functions_in_store():
    """Guarantee that store.py has no function named update_event or delete_event."""
    assert not hasattr(store, "update_event")
    assert not hasattr(store, "delete_event")


def test_duplicate_id_stores_nothing_and_returns_duplicate(tmp_db, make_event):
    """Duplicate event ID is rejected without storing a new row or mutating state."""
    ev = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
    res1 = ingest_event(tmp_db, ev)
    assert res1.status == "stored"
    assert count_events(tmp_db) == 1

    res2 = ingest_event(tmp_db, ev)
    assert res2.status == "duplicate"
    assert count_events(tmp_db) == 1
    assert res2.event_out["id"] == ev["id"]
    assert res2.event_out["seq"] == res1.event_out["seq"]


def test_seq_strictly_increases(tmp_db, make_event):
    """Event sequences strictly increase monotonically."""
    ev1 = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
    ev2 = make_event("road_status", "r2", {"road_id": "r2", "status": "open"})
    ev3 = make_event("road_status", "r3", {"road_id": "r3", "status": "open"})

    s1 = ingest_event(tmp_db, ev1).event_out["seq"]
    s2 = ingest_event(tmp_db, ev2).event_out["seq"]
    s3 = ingest_event(tmp_db, ev3).event_out["seq"]

    assert s1 < s2 < s3
    assert s2 == s1 + 1
    assert s3 == s2 + 1

    since = get_events_since(tmp_db, after_seq=s1, limit=10)
    assert len(since) == 2
    assert [e["seq"] for e in since] == [s2, s3]


def test_raw_sql_update_and_delete_raise_error(tmp_db, make_event):
    """SQL triggers on events table abort any direct UPDATE or DELETE."""
    ev = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
    ingest_event(tmp_db, ev)

    # Attempt direct SQL UPDATE
    with pytest.raises(exc.SQLAlchemyError) as exc_update:
        tmp_db.execute(
            text("UPDATE events SET severity = 'critical' WHERE seq = 1")
        )
    assert "append-only" in str(exc_update.value).lower()

    # Attempt direct SQL DELETE
    with pytest.raises(exc.SQLAlchemyError) as exc_delete:
        tmp_db.execute(text("DELETE FROM events WHERE seq = 1"))
    assert "append-only" in str(exc_delete.value).lower()


def test_ingest_order_dependency(tmp_db, make_event):
    """site_registered must precede camp_status; once registered, camp_status is accepted."""
    camp_status_ev = make_event(
        "camp_status",
        "camp-x",
        {"headcount": 120, "capacity": 200, "vulnerable_counts": {}},
    )

    # 1. Before site registration: rejected with unknown_subject
    res_before = ingest_event(tmp_db, camp_status_ev)
    assert res_before.status == "rejected"
    assert res_before.reason == "unknown_subject"
    assert count_events(tmp_db) == 0

    # 2. Register site
    site_ev = make_event(
        "site_registered",
        "camp-x",
        {
            "kind": "camp",
            "name": "Camp X",
            "location": {"lat": 12.5, "lng": 74.5},
            "capacity": 200,
            "access_difficulty": 0.5,
        },
        source="coordinator",
        author_id="coord-01",
    )
    res_site = ingest_event(tmp_db, site_ev)
    assert res_site.status == "stored"
    assert count_events(tmp_db) == 1

    # 3. After site registration: camp_status is accepted
    camp_status_ev["id"] = str(uuid.uuid4())
    res_after = ingest_event(tmp_db, camp_status_ev)
    assert res_after.status == "stored"
    assert count_events(tmp_db) == 2


def test_post_ingest_hooks_behavior(tmp_db, make_event, monkeypatch):
    """Hooks run once per stored event, and never for duplicates or rejections."""
    called_ids = []

    def mock_hook(session, event_out, ctx):
        called_ids.append(event_out["id"])
        ctx.notify("test_event", {"event_id": event_out["id"]})

    monkeypatch.setattr(store, "POST_INGEST_HOOKS", [mock_hook])

    # 1. Stored event
    ev1 = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
    res1 = ingest_event(tmp_db, ev1)
    assert res1.status == "stored"
    assert len(called_ids) == 1
    assert called_ids[0] == ev1["id"]
    assert len(res1.ctx.notifications) == 1
    assert res1.ctx.notifications[0]["data"]["event_id"] == ev1["id"]

    # 2. Duplicate event -> hook not called again
    res2 = ingest_event(tmp_db, ev1)
    assert res2.status == "duplicate"
    assert len(called_ids) == 1

    # 3. Rejected event -> hook not called
    bad_ev = make_event("unknown_type", "r1", {})
    res3 = ingest_event(tmp_db, bad_ev)
    assert res3.status == "rejected"
    assert len(called_ids) == 1
