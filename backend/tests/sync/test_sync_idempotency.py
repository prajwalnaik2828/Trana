"""Tests for batch synchronization idempotency and guarantees.
Owner: Person A.
"""

import json
from pathlib import Path
import uuid
import pytest
from app import settings
from app.events.store import count_events
from app.sync.service import sync_batch, SyncRequest


def test_sync_response_shape_and_sample_keys(client, contracts_dir, make_event):
    """Response keys match SyncResponse model and contracts/sample_responses/sync_response.json."""
    sample_file = contracts_dir / "sample_responses" / "sync_response.json"
    with open(sample_file, "r", encoding="utf-8") as f:
        sample_data = json.load(f)

    payload = {
        "device_id": "test-device",
        "user_id": "vol-01",
        "last_cursor": None,
        "events": [],
    }
    res = client.post("/api/sync", json=payload)
    assert res.status_code == 200
    data = res.json()

    expected_keys = {
        "accepted",
        "rejected",
        "new_events",
        "tasks",
        "cursor",
        "has_more",
        "server_time",
    }
    assert set(data.keys()) == expected_keys
    assert set(sample_data.keys()).issubset(set(data.keys()))


def test_sync_idempotency_same_batch_twice(client, tmp_db, make_event):
    """Sending a batch of 5 valid events twice produces identical accepted IDs without mutating count or seq."""
    events = [
        make_event(
            "road_status",
            f"road-{i}",
            {"road_id": f"road-{i}", "status": "open"},
        )
        for i in range(5)
    ]
    payload = {
        "device_id": "phone-1",
        "user_id": "vol-01",
        "last_cursor": None,
        "events": events,
    }

    # First sync
    res1 = client.post("/api/sync", json=payload)
    assert res1.status_code == 200
    data1 = res1.json()
    assert len(data1["accepted"]) == 5
    assert len(data1["rejected"]) == 0
    assert count_events(tmp_db) == 5
    first_cursor = data1["cursor"]

    # Second sync with exact same payload
    res2 = client.post("/api/sync", json=payload)
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["accepted"] == data1["accepted"]
    assert len(data2["rejected"]) == 0
    assert count_events(tmp_db) == 5
    assert data2["cursor"] == first_cursor


def test_sync_mixed_batch(client, tmp_db, make_event):
    """Mixed batch processes valid events, tracks duplicates, and catalogs rejections."""
    valid_ev = make_event(
        "road_status", "r1", {"road_id": "r1", "status": "open"}
    )
    dup_ev = dict(valid_ev)  # same id inside the batch
    unknown_type_ev = make_event("nonexistent_event_type", "r2", {})
    invalid_schema_ev = make_event(
        "road_status", "r3", {"road_id": "MISMATCH", "status": "open"}
    )
    unknown_subject_ev = make_event(
        "camp_status",
        "unregistered-camp-xyz",
        {"headcount": 100, "capacity": 200, "vulnerable_counts": {}},
    )

    payload = {
        "device_id": "device-1",
        "user_id": "vol-01",
        "last_cursor": None,
        "events": [
            valid_ev,
            dup_ev,
            unknown_type_ev,
            invalid_schema_ev,
            unknown_subject_ev,
        ],
    }

    res = client.post("/api/sync", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert valid_ev["id"] in data["accepted"]
    assert count_events(tmp_db) == 1

    reasons = {item["id"]: item["reason"] for item in data["rejected"]}
    assert reasons[unknown_type_ev["id"]] == "unknown_type"
    assert reasons[invalid_schema_ev["id"]] == "invalid_schema"
    assert reasons[unknown_subject_ev["id"]] == "unknown_subject"


def test_sync_order_dependency_inside_batch(client, tmp_db, make_event):
    """site_registered preceding camp_status inside a single batch succeeds."""
    site_ev = make_event(
        "site_registered",
        "camp-batch-1",
        {
            "kind": "camp",
            "name": "Batch Camp 1",
            "location": {"lat": 12.8, "lng": 74.9},
            "capacity": 300,
            "access_difficulty": 0.4,
        },
        source="coordinator",
        author_id="coord-01",
    )
    status_ev = make_event(
        "camp_status",
        "camp-batch-1",
        {"headcount": 150, "capacity": 300, "vulnerable_counts": {}},
    )

    payload = {
        "device_id": "dev-coord",
        "user_id": "coord-01",
        "last_cursor": None,
        "events": [site_ev, status_ev],
    }

    res = client.post("/api/sync", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert site_ev["id"] in data["accepted"]
    assert status_ev["id"] in data["accepted"]
    assert len(data["rejected"]) == 0
    assert count_events(tmp_db) == 2


def test_sync_batch_size_limit(client, make_event):
    """Batch of 201 events returns 422 validation_error."""
    events = [
        make_event(
            "road_status", f"r-{i}", {"road_id": f"r-{i}", "status": "open"}
        )
        for i in range(201)
    ]
    payload = {
        "device_id": "dev-overflow",
        "user_id": "vol-01",
        "last_cursor": None,
        "events": events,
    }
    res = client.post("/api/sync", json=payload)
    assert res.status_code == 422
    data = res.json()
    assert data["error"] == "validation_error"


def test_sync_paging(client, tmp_db, make_event, monkeypatch):
    """Pagination respects SYNC_PAGE_SIZE, has_more flag, and cursor progression."""
    monkeypatch.setattr(settings, "SYNC_PAGE_SIZE", 2)

    events = [
        make_event(
            "road_status", f"r-page-{i}", {"road_id": f"r-page-{i}", "status": "open"}
        )
        for i in range(5)
    ]
    # Ingest 5 events
    res1 = client.post(
        "/api/sync",
        json={
            "device_id": "phone-p",
            "user_id": "vol-01",
            "last_cursor": None,
            "events": events,
        },
    )
    assert res1.status_code == 200
    data1 = res1.json()
    assert len(data1["new_events"]) == 2
    assert data1["has_more"] is True
    cursor1 = data1["cursor"]

    # Fetch second page
    res2 = client.post(
        "/api/sync",
        json={
            "device_id": "phone-p",
            "user_id": "vol-01",
            "last_cursor": cursor1,
            "events": [],
        },
    )
    assert res2.status_code == 200
    data2 = res2.json()
    assert len(data2["new_events"]) == 2
    assert data2["has_more"] is True
    cursor2 = data2["cursor"]

    # Fetch final page
    res3 = client.post(
        "/api/sync",
        json={
            "device_id": "phone-p",
            "user_id": "vol-01",
            "last_cursor": cursor2,
            "events": [],
        },
    )
    assert res3.status_code == 200
    data3 = res3.json()
    assert len(data3["new_events"]) == 1
    assert data3["has_more"] is False


def test_sync_bad_cursor_returns_422(client):
    """Non-integer cursor string returns 422 validation_error."""
    payload = {
        "device_id": "dev-1",
        "user_id": "vol-01",
        "last_cursor": "abc",
        "events": [],
    }
    res = client.post("/api/sync", json=payload)
    assert res.status_code == 422
    assert res.json()["error"] == "validation_error"


def test_sync_client_server_time_and_seq_ignored(client, tmp_db, make_event):
    """Client-provided server_time and seq are overwritten on arrival."""
    ev = make_event(
        "road_status",
        "r-server-time",
        {"road_id": "r-server-time", "status": "open"},
        server_time="1999-01-01T00:00:00Z",
        seq=123456,
    )
    res = client.post(
        "/api/sync",
        json={
            "device_id": "dev-1",
            "user_id": "vol-01",
            "last_cursor": None,
            "events": [ev],
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert ev["id"] in data["accepted"]
    stored_ev = data["new_events"][0]
    assert stored_ev["seq"] == 1
    assert stored_ev["server_time"] != "1999-01-01T00:00:00Z"


def test_retry_after_simulated_crash(tmp_db, make_event):
    """Direct invocation of sync_batch twice gives identical results."""
    events = [
        make_event(
            "road_status", f"crash-r-{i}", {"road_id": f"crash-r-{i}", "status": "open"}
        )
        for i in range(3)
    ]
    req = SyncRequest(
        device_id="dev-crash",
        user_id="vol-01",
        last_cursor=None,
        events=events,
    )

    resp1 = sync_batch(tmp_db, req)
    resp2 = sync_batch(tmp_db, req)

    assert resp1.accepted == resp2.accepted
    assert len(resp1.rejected) == len(resp2.rejected) == 0
    assert resp1.cursor == resp2.cursor
    assert count_events(tmp_db) == 3
