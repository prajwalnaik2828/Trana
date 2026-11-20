"""Tests for GET /api/state/* endpoints.
Owner: Person A.
"""

from app.events.store import append_event


def _seed_sample_state(tmp_db, make_event):
    """Seed sample camps, depots, roads, and status events."""
    # Camp
    append_event(
        tmp_db,
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.915, "lng": 74.856},
                "capacity": 1200,
                "access_difficulty": 0.1,
            },
            source="coordinator",
            author_id="coord-01",
        ),
    )
    append_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 1000, "capacity": 1200},
            source="camp_lead",
            author_id="lead-a1",
        ),
    )

    # Depot
    append_event(
        tmp_db,
        make_event(
            "site_registered",
            "depot-1",
            {
                "kind": "depot",
                "name": "Depot 1",
                "location": {"lat": 12.905, "lng": 74.845},
            },
            source="coordinator",
            author_id="coord-01",
        ),
    )
    append_event(
        tmp_db,
        make_event(
            "stock_report",
            "depot-1",
            {"item": "water", "quantity": 10000, "unit": "person_days"},
            source="volunteer",
            author_id="vol-01",
        ),
    )

    # Road
    append_event(
        tmp_db,
        make_event(
            "road_status",
            "road-r1",
            {"road_id": "road-r1", "status": "flooded"},
            source="volunteer",
            author_id="vol-02",
        ),
    )


def test_get_state_camps(client, tmp_db, make_event):
    """GET /api/state/camps returns StateCampsResponse without internal."""
    _seed_sample_state(tmp_db, make_event)

    res = client.get("/api/state/camps")
    assert res.status_code == 200
    data = res.json()

    assert "as_of" in data
    assert "state_version" in data
    assert "camps" in data
    assert "internal" not in data
    assert len(data["camps"]) == 1

    camp = data["camps"][0]
    assert camp["camp_id"] == "camp-a"
    assert camp["headcount"] == 1000
    assert "internal" not in camp


def test_get_state_depots(client, tmp_db, make_event):
    """GET /api/state/depots returns StateDepotsResponse."""
    _seed_sample_state(tmp_db, make_event)

    res = client.get("/api/state/depots")
    assert res.status_code == 200
    data = res.json()

    assert "as_of" in data
    assert "state_version" in data
    assert "depots" in data
    assert "internal" not in data
    assert len(data["depots"]) == 1
    depot = data["depots"][0]
    assert depot["depot_id"] == "depot-1"
    assert "water" in depot["stock"]


def test_get_state_roads(client, tmp_db, make_event):
    """GET /api/state/roads returns StateRoadsResponse."""
    _seed_sample_state(tmp_db, make_event)

    res = client.get("/api/state/roads")
    assert res.status_code == 200
    data = res.json()

    assert "as_of" in data
    assert "state_version" in data
    assert "roads" in data
    assert "internal" not in data
    assert len(data["roads"]) == 1
    road = data["roads"][0]
    assert road["road_id"] == "road-r1"
    assert road["status"] == "flooded"


def test_get_state_events_paging_and_limits(client, tmp_db, make_event):
    """GET /api/state/events pages with cursor and limits; limit > 500 returns 422."""
    _seed_sample_state(tmp_db, make_event)

    # 1. Standard fetch
    res = client.get("/api/state/events?limit=2")
    assert res.status_code == 200
    data = res.json()
    assert len(data["events"]) == 2
    assert data["has_more"] is True
    cursor = data["cursor"]

    # 2. Page with cursor
    res2 = client.get(f"/api/state/events?since={cursor}&limit=10")
    assert res2.status_code == 200
    data2 = res2.json()
    assert len(data2["events"]) >= 1
    assert data2["has_more"] is False

    # 3. Limit > 500 -> 422 validation_error
    res_overflow = client.get("/api/state/events?limit=501")
    assert res_overflow.status_code == 422
    assert res_overflow.json()["error"] == "validation_error"

    # 4. Limit < 1 -> 422 validation_error
    res_underflow = client.get("/api/state/events?limit=0")
    assert res_underflow.status_code == 422
    assert res_underflow.json()["error"] == "validation_error"
