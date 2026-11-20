"""Unit tests for verification outcomes (confirmed, differs, unreachable) per Decision 5.
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timezone
import json

import pytest

from app import settings
from app.events.camp_state import camp_state, load_state, public_view
from app.events.models import parse_time
from app.events.store import all_events, append_event, ingest_event
from app.events.validation import register_subject_checker
from app.trust.confidence import derive_events_from_verification, source_trust


@pytest.fixture(autouse=True)
def allow_all_tasks():
    """Stub verification task checker for ingestion tests."""
    register_subject_checker("verification_task", lambda s, e: True)


def test_confirmed_raises_camp_confidence(make_event):
    """Outcome 'confirmed' refreshes camp's effective fact time and acts as agreeing source."""
    t_start = "2026-11-20T10:00:00Z"
    t_later = "2026-11-20T10:16:00Z"  # 16 min later (two half-lives for camp_status)

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=t_start,
        server_time=t_start,
        seq=1,
    )
    ev_status = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        source="camp_lead",
        device_time=t_start,
        server_time=t_start,
        seq=2,
    )

    now = parse_time(t_later)
    st_before = camp_state([ev_camp, ev_status], now=now)
    conf_before = st_before["camps"][0]["confidence"]
    # 2 half-lives decayed: 0.8 * 0.25 = 0.20 (uncertain)
    assert conf_before <= 0.25
    assert st_before["camps"][0]["status"] == "uncertain"

    # Confirmed verification report at t_later
    ev_verif = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": "task-01",
            "camp_id": "camp-a",
            "outcome": "confirmed",
        },
        author_id="vol-01",
        source="volunteer",
        device_time=t_later,
        server_time=t_later,
        seq=3,
    )

    st_after = camp_state([ev_camp, ev_status, ev_verif], now=now)
    conf_after = st_after["camps"][0]["confidence"]
    # Effective time is refreshed to t_later (freshness 1.0) and agreed x1.2:
    # 0.8 * 1.0 * 1.2 = 0.96 (confirmed!)
    assert conf_after > conf_before
    assert conf_after >= settings.BAND_CONFIRMED_MIN
    assert st_after["camps"][0]["status"] == "confirmed"


def test_differs_ingests_derived_events_once_and_replaying_adds_nothing(
    tmp_db, make_event
):
    """Outcome 'differs' derives camp_status/stock_reports; replaying adds nothing."""
    t0 = "2026-11-20T10:00:00Z"

    # 1. Register camp and initial facts
    res_reg = ingest_event(
        tmp_db,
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
            device_time=t0,
            server_time=t0,
        ),
    )
    assert res_reg.status == "stored"

    res_cs = ingest_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            author_id="lead-1",
            device_time=t0,
            server_time=t0,
        ),
    )
    assert res_cs.status == "stored"

    res_st = ingest_event(
        tmp_db,
        make_event(
            "stock_report",
            "camp-a",
            {"item": "water", "quantity": 50, "unit": "person_days"},
            author_id="lead-1",
            device_time=t0,
            server_time=t0,
        ),
    )
    assert res_st.status == "stored"

    events_before = all_events(tmp_db)
    assert len(events_before) == 3

    # 2. Ingest verification_report with differs
    t1 = "2026-11-20T10:05:00Z"
    verif_event = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": "task-01",
            "camp_id": "camp-a",
            "outcome": "differs",
            "observed": {
                "headcount": 350,
                "vulnerable_counts": {"elderly": 20, "children": 50},
                "stock": {
                    "water": 200,
                    "food": 400,
                },
            },
        },
        author_id="vol-01",
        device_time=t1,
        server_time=t1,
    )
    res_vr = ingest_event(tmp_db, verif_event)
    assert res_vr.status == "stored"

    # Hook should have stored: 1 verification_report + 1 derived camp_status + 2 derived stock_reports
    events_after = all_events(tmp_db)
    assert len(events_after) == 3 + 1 + 1 + 2  # 7 total

    # Check derived camp_status
    derived_cs = [e for e in events_after if e["type"] == "camp_status" and e.get("verified_by") == "vol-01"]
    assert len(derived_cs) == 1
    assert derived_cs[0]["payload"]["headcount"] == 350
    assert derived_cs[0]["payload"]["vulnerable_counts"] == {"elderly": 20, "children": 50}

    # Check derived stock_reports
    derived_stocks = [e for e in events_after if e["type"] == "stock_report" and e.get("verified_by") == "vol-01"]
    assert len(derived_stocks) == 2
    stock_items = {s["payload"]["item"]: s["payload"] for s in derived_stocks}
    assert stock_items["water"]["quantity"] == 200
    assert stock_items["water"]["unit"] == "person_days"
    assert stock_items["food"]["quantity"] == 400
    assert stock_items["food"]["unit"] == "person_days"

    # 3. Replaying the exact same verification report adds nothing
    res_replay = ingest_event(tmp_db, verif_event)
    assert res_replay.status == "duplicate"
    events_after_replay = all_events(tmp_db)
    assert len(events_after_replay) == 7

    # 4. Old events remain stored (append-only)
    assert any(e["type"] == "camp_status" and e["payload"]["headcount"] == 100 for e in events_after_replay)

    # 5. New numbers win as latest facts in camp_state
    st = load_state(tmp_db, now=parse_time("2026-11-20T10:06:00Z"))
    camp = st["camps"][0]
    assert camp["headcount"] == 350
    assert camp["stock"]["water"]["quantity"] == 200
    assert camp["stock"]["food"]["quantity"] == 400


def test_derived_events_have_verified_by_and_trust_one(make_event):
    """Derived events have verified_by set and source_trust == 1.0."""
    vr = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": "task-01",
            "camp_id": "camp-a",
            "outcome": "differs",
            "observed": {
                "headcount": 500,
                "stock": {
                    "medicine": 10,
                    "blankets": 25,
                },
            },
        },
        author_id="vol-77",
        device_time="2026-11-20T10:00:00Z",
    )
    derived = derive_events_from_verification(vr)
    assert len(derived) == 3  # 1 camp_status + 2 stock_reports

    for dev in derived:
        assert dev["verified_by"] == "vol-77"
        assert dev["author_id"] == "vol-77"
        assert dev["source"] == "volunteer"
        assert dev["severity"] == "info"
        assert dev["schema_version"] == "1"
        assert source_trust(dev) == 1.0


def test_unreachable_keeps_camp_uncertain_until_later_camp_report(make_event):
    """Outcome 'unreachable' forces status to uncertain until a later camp-originated fact."""
    t0 = "2026-11-20T10:00:00Z"
    t_unreach = "2026-11-20T10:01:00Z"
    now1 = parse_time("2026-11-20T10:02:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=t0,
        server_time=t0,
        seq=1,
    )
    ev_cs1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        source="camp_lead",
        device_time=t0,
        server_time=t0,
        seq=2,
    )
    ev_vr = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": "task-01",
            "camp_id": "camp-a",
            "outcome": "unreachable",
        },
        author_id="vol-01",
        source="volunteer",
        device_time=t_unreach,
        server_time=t_unreach,
        seq=3,
    )

    # Status is forced to uncertain despite fresh report
    st1 = camp_state([ev_camp, ev_cs1, ev_vr], now=now1)
    camp1 = st1["camps"][0]
    assert camp1["status"] == "uncertain"

    # Later camp-originated fact arrives at t=10:03:00Z (verified_by is None)
    t_later = "2026-11-20T10:03:00Z"
    now2 = parse_time("2026-11-20T10:04:00Z")
    ev_cs2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 105},
        author_id="lead-1",
        source="camp_lead",
        device_time=t_later,
        server_time=t_later,
        seq=4,
    )

    st2 = camp_state([ev_camp, ev_cs1, ev_vr, ev_cs2], now=now2)
    camp2 = st2["camps"][0]
    # No longer unreachable; returns to confirmed/unconfirmed band
    assert camp2["status"] != "uncertain"
    assert camp2["status"] == "confirmed"


def test_camp_state_output_keys_match_contracts(contracts_dir, make_event):
    """Output keys of camp_state and public_view match contract sample responses exactly."""
    sample_file = contracts_dir / "sample_responses" / "state_camps.json"
    with open(sample_file, "r", encoding="utf-8") as f:
        sample_camps = json.load(f)["camps"][0]

    t0 = "2026-11-20T10:00:00Z"
    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=t0,
        server_time=t0,
        seq=1,
    )
    ev_cs = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        device_time=t0,
        server_time=t0,
        seq=2,
    )
    st = camp_state([ev_camp, ev_cs], now=parse_time(t0))
    pub = public_view(st)

    assert "internal" not in pub
    assert set(pub.keys()) == {"camps", "depots", "roads", "state_version"}
    assert set(pub["camps"][0].keys()) == set(sample_camps.keys())
