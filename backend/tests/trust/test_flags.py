"""Tests for rule-based duplicate and conflict flags.
Owner: Person A.
"""

from datetime import datetime, timedelta, timezone
from copy import deepcopy
import pytest

from app import settings
from app.allocation.engine import recommend
from app.events.camp_state import camp_state
from app.events.models import to_iso_z, utc_now
from app.trust.confidence import compute_confidences, find_conflicted_camps
from app.trust.duplicates import find_possible_duplicates


@pytest.fixture
def base_events(make_event):
    """Base events registering Camp A and initial status."""
    now = utc_now()
    t0 = now - timedelta(minutes=10)
    ev_reg = make_event(
        type="site_registered",
        subject="camp-a",
        payload={
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.915, "lng": 74.856},
            "access_difficulty": 0.1,
        },
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    ev_stat = make_event(
        type="camp_status",
        subject="camp-a",
        payload={
            "headcount": 100,
            "vulnerable_counts": {"elderly": 10, "children": 20, "medical": 0},
        },
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    return [ev_reg, ev_stat]


def test_duplicate_rule_fires_for_identical_payload_within_window(base_events, make_event):
    """Two identical reports within EXPECTED_REPORT_INTERVAL_MIN flag possible_duplicate."""
    t_base = utc_now() - timedelta(minutes=5)
    ev1 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    # Second event 1 scenario minute later (<= EXPECTED_REPORT_INTERVAL_MIN = 2 min)
    ev2 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base + timedelta(minutes=1)),
        server_time=to_iso_z(t_base + timedelta(minutes=1)),
    )
    events = base_events + [ev1, ev2]
    now = utc_now()
    dup_camps = find_possible_duplicates(events, now)
    assert "camp-a" in dup_camps

    state = camp_state(events, now=now)
    camp = next(c for c in state["camps"] if c["camp_id"] == "camp-a")
    assert "possible_duplicate" in camp["flags"]


def test_duplicate_rule_does_not_fire_outside_window(base_events, make_event):
    """Two identical reports separated by more than EXPECTED_REPORT_INTERVAL_MIN do not flag duplicate."""
    t_base = utc_now() - timedelta(minutes=10)
    ev1 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    # Second event 5 scenario minutes later (> EXPECTED_REPORT_INTERVAL_MIN = 2 min)
    ev2 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base + timedelta(minutes=5)),
        server_time=to_iso_z(t_base + timedelta(minutes=5)),
    )
    events = base_events + [ev1, ev2]
    now = utc_now()
    dup_camps = find_possible_duplicates(events, now)
    assert "camp-a" not in dup_camps

    state = camp_state(events, now=now)
    camp = next(c for c in state["camps"] if c["camp_id"] == "camp-a")
    assert "possible_duplicate" not in camp["flags"]


def test_duplicate_rule_does_not_fire_for_different_payloads(base_events, make_event):
    """Two reports within window but with differing quantities are not flagged as duplicates."""
    t_base = utc_now() - timedelta(minutes=3)
    ev1 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    ev2 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 150, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base + timedelta(minutes=1)),
        server_time=to_iso_z(t_base + timedelta(minutes=1)),
    )
    events = base_events + [ev1, ev2]
    now = utc_now()
    dup_camps = find_possible_duplicates(events, now)
    assert "camp-a" not in dup_camps

    state = camp_state(events, now=now)
    camp = next(c for c in state["camps"] if c["camp_id"] == "camp-a")
    assert "possible_duplicate" not in camp["flags"]


def test_duplicate_rule_ignores_derived_events(base_events, make_event):
    """Derived events (verified_by not null) are ignored by the duplicate detection rule."""
    t_base = utc_now() - timedelta(minutes=3)
    ev1 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="volunteer",
        author_id="vol-01",
        verified_by="vol-01",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    ev2 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="volunteer",
        author_id="vol-01",
        verified_by="vol-01",
        device_time=to_iso_z(t_base + timedelta(minutes=1)),
        server_time=to_iso_z(t_base + timedelta(minutes=1)),
    )
    events = base_events + [ev1, ev2]
    now = utc_now()
    dup_camps = find_possible_duplicates(events, now)
    assert "camp-a" not in dup_camps


def test_conflict_flag_lifecycle(base_events, make_event):
    """Conflict flag appears with disagreeing authors and disappears after confirming report."""
    now = utc_now()
    t_base = now - timedelta(minutes=4)
    # Author 1 reports water = 100
    ev1 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    # Author 2 reports water = 300 (diff > AGREEMENT_TOLERANCE 25% -> conflict)
    ev2 = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 300, "unit": "person_days"},
        source="volunteer",
        author_id="vol-01",
        device_time=to_iso_z(t_base + timedelta(minutes=1)),
        server_time=to_iso_z(t_base + timedelta(minutes=1)),
    )
    events_conflicted = base_events + [ev1, ev2]
    state_conf = camp_state(events_conflicted, now=now)
    camp_conf = next(c for c in state_conf["camps"] if c["camp_id"] == "camp-a")
    assert "conflicting_reports" in camp_conf["flags"]

    # Now volunteer files a confirmed verification report
    ev_confirm = make_event(
        type="verification_report",
        subject="camp-a",
        payload={"camp_id": "camp-a", "outcome": "confirmed"},
        source="volunteer",
        author_id="vol-01",
        device_time=to_iso_z(t_base + timedelta(minutes=2)),
        server_time=to_iso_z(t_base + timedelta(minutes=2)),
    )
    events_resolved = events_conflicted + [ev_confirm]
    state_res = camp_state(events_resolved, now=now)
    camp_res = next(c for c in state_res["camps"] if c["camp_id"] == "camp-a")
    # Confirmed verification refreshes camp facts and corroboration: conflict flag clears
    assert "conflicting_reports" not in camp_res["flags"]


def test_flags_do_not_change_confidence_tier_or_plan(base_events, make_event):
    """Flags do not alter confidence, priority tier, state_version, or recommended plan."""
    now = utc_now()
    t_base = now - timedelta(minutes=5)
    ev_stock = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base),
    )
    events_clean = base_events + [ev_stock]
    state1 = camp_state(events_clean, now=now)
    camp1 = next(c for c in state1["camps"] if c["camp_id"] == "camp-a")

    # Add duplicate event within 1 scenario minute, same device observation time
    ev_dup = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_base),
        server_time=to_iso_z(t_base + timedelta(minutes=1)),
    )
    events_with_dup = events_clean + [ev_dup]
    state2 = camp_state(events_with_dup, now=now)
    camp2 = next(c for c in state2["camps"] if c["camp_id"] == "camp-a")

    # possible_duplicate is set in state2
    assert "possible_duplicate" not in camp1["flags"]
    assert "possible_duplicate" in camp2["flags"]

    # Confidence and priority tier are unchanged
    assert camp1["confidence"] == camp2["confidence"]
    assert camp1["priority"]["tier"] == camp2["priority"]["tier"]
    assert camp1["priority"]["score"] == camp2["priority"]["score"]

    # state_version is identical
    assert state1["state_version"] == state2["state_version"]

    # Plans generated from state1 and state2 are identical
    plan1 = recommend(state1)
    plan2 = recommend(state2)
    assert plan1["allocations"] == plan2["allocations"]
    assert plan1["shortages"] == plan2["shortages"]
    assert plan1["state_version"] == plan2["state_version"]
