"""Hardened sync idempotency tests.
Owner: Person A.
"""

import uuid
import pytest

from app.events.models import to_iso_z, utc_now


@pytest.mark.parametrize("batch_size", [1, 50, 200])
def test_sync_same_batch_twice_at_http_level(client, make_event, batch_size):
    """Sending the exact same batch twice (with 1, 50, and 200 events) is completely idempotent."""
    events = [
        make_event(
            type="road_status",
            subject=f"road-{i}",
            payload={"road_id": f"road-{i}", "status": "open"},
            author_id="vol-01",
        )
        for i in range(batch_size)
    ]

    req_body = {
        "device_id": "phone-hardening-01",
        "user_id": "vol-01",
        "last_cursor": "0",
        "events": events,
    }

    # First send
    res1 = client.post("/api/sync", json=req_body)
    assert res1.status_code == 200
    data1 = res1.json()
    assert len(data1["accepted"]) == batch_size
    assert len(data1["rejected"]) == 0
    cursor1 = data1["cursor"]

    # Second send (same batch retry)
    res2 = client.post("/api/sync", json=req_body)
    assert res2.status_code == 200
    data2 = res2.json()
    # On duplicate send: accepted contains the IDs (idempotent), rejected empty, cursor identical
    assert len(data2["accepted"]) == batch_size
    assert len(data2["rejected"]) == 0
    assert data2["cursor"] == cursor1


def test_concurrent_looking_retry_interleaved_with_new_event(client, make_event):
    """Two sequential sync calls for Batch A interleaved with an independent event from another client."""
    batch_a = [
        make_event(
            type="road_status",
            subject="road-1",
            payload={"road_id": "road-1", "status": "open"},
            author_id="lead-a1",
        ),
        make_event(
            type="road_status",
            subject="road-2",
            payload={"road_id": "road-2", "status": "blocked"},
            author_id="lead-a1",
        ),
    ]

    req_a = {
        "device_id": "phone-lead-a1",
        "user_id": "lead-a1",
        "last_cursor": "0",
        "events": batch_a,
    }

    # 1. Device A sends Batch A
    res_a1 = client.post("/api/sync", json=req_a)
    assert res_a1.status_code == 200
    data_a1 = res_a1.json()
    assert len(data_a1["accepted"]) == 2
    cursor_after_a1 = data_a1["cursor"]

    # 2. Device B interleaves a new event
    event_b = make_event(
        type="road_status",
        subject="road-3",
        payload={"road_id": "road-3", "status": "flooded"},
        author_id="vol-02",
    )
    req_b = {
        "device_id": "phone-vol-02",
        "user_id": "vol-02",
        "last_cursor": cursor_after_a1,
        "events": [event_b],
    }
    res_b = client.post("/api/sync", json=req_b)
    assert res_b.status_code == 200
    data_b = res_b.json()
    assert len(data_b["accepted"]) == 1
    cursor_after_b = data_b["cursor"]
    assert int(cursor_after_b) > int(cursor_after_a1)

    # 3. Device A retries Batch A (still using its original last_cursor="0")
    res_a2 = client.post("/api/sync", json=req_a)
    assert res_a2.status_code == 200
    data_a2 = res_a2.json()
    # Batch A events were already recorded: accepted contains both IDs (idempotency)
    assert len(data_a2["accepted"]) == 2
    # Because cursor advanced to include Event B, new_events returns all events since last_cursor 0
    assert len(data_a2["new_events"]) >= 3
    assert data_a2["cursor"] == cursor_after_b
