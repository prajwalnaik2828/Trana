"""Tests for pure camp_state projection function and state_version stability.
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timezone
import json
from pathlib import Path
import pytest

from app import settings
from app.events.camp_state import camp_state, public_view
from app.events.models import parse_time
from app.trust.confidence import fact_confidence_basic, freshness


def test_camp_state_purity(make_event, monkeypatch):
    """camp_state is completely pure: no db access, does not mutate inputs."""
    events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
        ),
        make_event(
            "camp_status",
            "camp-a",
            {
                "headcount": 300,
                "capacity": 500,
                "vulnerable_counts": {"elderly": 20, "children": 50},
            },
        ),
    ]

    events_before = deepcopy(events)

    # Forbid any db module access
    def poison_db(*args, **kwargs):
        raise RuntimeError("Database access attempted inside pure camp_state!")

    monkeypatch.setattr("app.db.SessionLocal", poison_db)

    now = datetime(2026, 11, 20, 10, 5, 0, tzinfo=timezone.utc)
    st = camp_state(events, now=now)

    assert events == events_before, "camp_state must not mutate input events!"
    assert len(st["camps"]) == 1
    assert st["camps"][0]["camp_id"] == "camp-a"
    assert st["camps"][0]["headcount"] == 300


def test_first_site_registration_wins(make_event):
    """First site_registered defines the camp; later registrations for same ID are ignored."""
    events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Original Camp Name",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
            seq=1,
        ),
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Overwritten Camp Name",
                "location": {"lat": 12.0, "lng": 74.0},
                "capacity": 999,
                "access_difficulty": 0.9,
            },
            seq=2,
        ),
    ]
    st = camp_state(events)
    assert len(st["camps"]) == 1
    assert st["camps"][0]["name"] == "Original Camp Name"
    assert st["camps"][0]["capacity"] == 500
    assert st["camps"][0]["access_difficulty"] == 0.2


def test_stock_days_left_calculation(make_event):
    """days_left is quantity / headcount for water and food; null otherwise."""
    events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
            seq=1,
        ),
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100, "capacity": 500},
            seq=2,
        ),
        make_event(
            "stock_report",
            "camp-a",
            {"item": "water", "quantity": 250, "unit": "person_days"},
            seq=3,
        ),
        make_event(
            "stock_report",
            "camp-a",
            {"item": "food", "quantity": 300, "unit": "person_days"},
            seq=4,
        ),
        make_event(
            "stock_report",
            "camp-a",
            {"item": "medicine", "quantity": 10, "unit": "kits"},
            seq=5,
        ),
        make_event(
            "stock_report",
            "camp-a",
            {"item": "blankets", "quantity": 200, "unit": "pieces"},
            seq=6,
        ),
    ]

    st = camp_state(events)
    camp = st["camps"][0]
    stock = camp["stock"]

    assert stock["water"]["days_left"] == 2.5  # 250 / 100
    assert stock["food"]["days_left"] == 3.0  # 300 / 100
    assert stock["medicine"]["days_left"] is None
    assert stock["blankets"]["days_left"] is None

    # When headcount is 0 or None -> days_left is null
    events_no_headcount = events[:1] + events[2:]
    st2 = camp_state(events_no_headcount)
    assert st2["camps"][0]["stock"]["water"]["days_left"] is None


def test_vulnerable_counts_stay_aggregated(make_event):
    """Only aggregated counts (elderly, children, medical) appear in state."""
    events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
            seq=1,
        ),
        make_event(
            "camp_status",
            "camp-a",
            {
                "headcount": 100,
                "vulnerable_counts": {"elderly": 10, "children": 25, "medical": 3},
            },
            seq=2,
        ),
    ]
    st = camp_state(events)
    vc = st["camps"][0]["vulnerable_counts"]
    assert vc == {"elderly": 10, "children": 25, "medical": 3}


def test_roads_with_stale_data_show_unknown(make_event):
    """Road with stale/uncertain confidence reports status 'unknown' and a warning."""
    # Stale road report (reported long ago relative to now)
    t_old = "2026-11-20T10:00:00Z"
    now = parse_time("2026-11-20T12:00:00Z")  # 120 minutes later (half-life is 4 min)

    ev = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "blocked"},
        device_time=t_old,
        server_time=t_old,
        seq=1,
    )
    st = camp_state([ev], now=now)
    assert len(st["roads"]) == 1
    road = st["roads"][0]
    assert road["band"] == "uncertain"
    assert road["status"] == "unknown"
    assert any("No fresh data: status unknown" in w for w in road["warnings"])


def test_freshness_at_one_half_life(make_event, monkeypatch):
    """Freshness is exactly 0.5 at one half-life."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    # road_status half-life is 4 minutes
    hl = settings.FRESHNESS_HALF_LIFE_MIN["road_status"]
    assert hl == 4

    f = freshness("road_status", 4.0)
    assert f == pytest.approx(0.5)

    ev = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "open"},
        source="volunteer",  # source_trust = 0.8
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    now = parse_time("2026-11-20T10:04:00Z")  # exactly 4 minutes later
    conf = fact_confidence_basic(ev, now)
    assert conf == pytest.approx(0.8 * 0.5)


def test_late_synced_event_uses_device_time_for_age(make_event, monkeypatch):
    """observation_time clamps to device_time so late-synced events keep their real age."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    # device recorded event at 10:00, server received it at 10:30
    ev = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "open"},
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:30:00Z",
    )
    now = parse_time("2026-11-20T10:30:00Z")
    conf = fact_confidence_basic(ev, now)
    # Age should be 30 minutes, not 0!
    assert conf < 0.1


def test_state_version_stability_and_changes(make_event):
    """state_version is stable under repeats/unrelated events, and changes on plan inputs."""
    base_events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
            seq=1,
            server_time="2026-11-20T10:00:00Z",
        ),
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 200, "capacity": 500},
            seq=2,
            server_time="2026-11-20T10:01:00Z",
        ),
    ]

    now1 = parse_time("2026-11-20T10:01:20Z")
    st1 = camp_state(base_events, now=now1)
    sv1 = st1["state_version"]

    # 1. Identical after repeated report with same values
    repeat_event = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 200, "capacity": 500},
        seq=3,
        server_time="2026-11-20T10:01:25Z",
    )
    st_repeat = camp_state(base_events + [repeat_event], now=now1)
    assert st_repeat["state_version"] == sv1

    # 2. Identical after time passes with no band change (still confirmed)
    now_later = parse_time("2026-11-20T10:01:50Z")
    st_time = camp_state(base_events, now=now_later)
    assert st_time["state_version"] == sv1

    # 3. Identical after an event for another subject that is not a plan input
    vol_ev = make_event(
        "volunteer_location",
        "vol-01",
        {},
        source="volunteer",
        author_id="vol-01",
        location={"lat": 12.9, "lng": 74.8},
        seq=4,
        server_time="2026-11-20T10:03:30Z",
    )
    st_vol = camp_state(base_events + [vol_ev], now=now1)
    assert st_vol["state_version"] == sv1

    # 4. CHANGES when headcount changes
    change_hc = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 350, "capacity": 500},
        seq=5,
        server_time="2026-11-20T10:04:00Z",
    )
    st_hc = camp_state(base_events + [change_hc], now=now1)
    assert st_hc["state_version"] != sv1

    # 5. CHANGES when stock quantity changes
    stock_ev = make_event(
        "stock_report",
        "camp-a",
        {"item": "water", "quantity": 1000, "unit": "person_days"},
        seq=6,
        server_time="2026-11-20T10:04:00Z",
    )
    st_stock = camp_state(base_events + [stock_ev], now=now1)
    assert st_stock["state_version"] != sv1

    # 6. CHANGES when shortage_request changes
    req_ev = make_event(
        "shortage_request",
        "camp-a",
        {"item": "water", "quantity_needed": 500, "urgency": "high"},
        seq=7,
        server_time="2026-11-20T10:04:00Z",
    )
    st_req = camp_state(base_events + [req_ev], now=now1)
    assert st_req["state_version"] != sv1


def test_camp_state_keys_match_openapi(contracts_dir, make_event):
    """Keys of CampState match openapi schema and state_camps.json."""
    sample_file = contracts_dir / "sample_responses" / "state_camps.json"
    with open(sample_file, "r", encoding="utf-8") as f:
        sample_data = json.load(f)

    expected_camp_keys = set(sample_data["camps"][0].keys())

    events = [
        make_event(
            "site_registered",
            "camp-a",
            {
                "kind": "camp",
                "name": "Camp A",
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.2,
            },
            seq=1,
        ),
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 200, "capacity": 500},
            seq=2,
        ),
    ]

    st = camp_state(events)
    camp = st["camps"][0]
    assert set(camp.keys()) == expected_camp_keys

    # Public view check: internal must be stripped
    pub = public_view(st)
    assert "internal" not in pub
    assert "camps" in pub
    assert "depots" in pub
    assert "roads" in pub
