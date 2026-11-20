"""Tests for Priority Engine (Phase 8).
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timezone
import pytest

from app import settings
from app.events.camp_state import camp_state
from app.events.models import parse_time, to_iso_z
from app.priority.engine import compute_priority


@pytest.fixture
def base_now() -> datetime:
    return parse_time("2026-11-20T10:10:00Z")


@pytest.fixture
def base_camp() -> dict:
    return {
        "camp_id": "camp-test",
        "name": "Test Camp",
        "location": {"lat": 12.9, "lng": 74.8},
        "access_difficulty": 0.2,
        "headcount": 100,
        "capacity": 200,
        "vulnerable_counts": {
            "elderly": 10,
            "children": 10,
            "medical": 5,
        },
        "stock": {
            "water": {
                "quantity": 150,
                "unit": "person_days",
                "days_left": 1.5,
            },
            "food": {
                "quantity": 200,
                "unit": "person_days",
                "days_left": 2.0,
            },
        },
        "requests": [],
        "status": "confirmed",
    }


@pytest.fixture
def base_internal() -> dict:
    return {
        "last_delivery_at": "2026-11-20T10:05:00Z",  # 5 minutes ago (now is 10:10)
        "request_confidence": {},
    }


def test_override_confirmed_medical_flag(base_camp, base_internal, base_now):
    """Override triggered by confirmed request with medical_flag=True."""
    base_camp["requests"] = [
        {
            "item": "antibiotics",
            "quantity_needed": 10,
            "urgency": "medium",
            "medical_flag": True,
        }
    ]
    base_internal["request_confidence"] = {"antibiotics": 0.75}  # >= 0.70

    res = compute_priority(base_camp, base_internal, base_now)
    assert res["tier"] == "override"
    assert len(res["reasons"]) > 0
    assert "medical emergency" in res["reasons"][0].lower()


def test_override_confirmed_medical_critical_urgency(base_camp, base_internal, base_now):
    """Override triggered by medicine request with urgency=critical and confidence >= 0.70."""
    base_camp["requests"] = [
        {
            "item": "medicine",
            "quantity_needed": 5,
            "urgency": "critical",
            "medical_flag": False,
        }
    ]
    base_internal["request_confidence"] = {"medicine": 0.70}

    res = compute_priority(base_camp, base_internal, base_now)
    assert res["tier"] == "override"
    assert "medical emergency" in res["reasons"][0].lower()


def test_no_override_unconfirmed_medical(base_camp, base_internal, base_now):
    """No override when medical request confidence is below 0.70."""
    base_camp["requests"] = [
        {
            "item": "medicine",
            "quantity_needed": 5,
            "urgency": "critical",
            "medical_flag": True,
        }
    ]
    base_internal["request_confidence"] = {"medicine": 0.69}  # < 0.70

    res = compute_priority(base_camp, base_internal, base_now)
    assert res["tier"] != "override"


def test_override_drinking_water_shortfall(base_camp, base_internal, base_now):
    """Override triggered when water supply < 1.0 day and camp is not uncertain."""
    base_camp["headcount"] = 100
    base_camp["stock"]["water"]["quantity"] = 80  # 0.8 days (< 1.0)
    base_camp["status"] = "confirmed"

    res = compute_priority(base_camp, base_internal, base_now)
    assert res["tier"] == "override"
    assert "drinking water" in res["reasons"][0].lower()


def test_no_water_override_for_uncertain_camp_uncertain_floor_applies(base_camp, base_internal, base_now):
    """Water shortfall does NOT trigger override when status is uncertain (D4), but uncertain floor raises low tier to medium (D5)."""
    base_camp["headcount"] = 100
    base_camp["stock"]["water"]["quantity"] = 80  # 0.8 days
    base_camp["status"] = "uncertain"

    # Set other factors so raw score is low (< 30)
    base_camp["stock"]["food"]["quantity"] = 300  # 3 days
    base_camp["vulnerable_counts"] = {"elderly": 0, "children": 0, "medical": 0}
    base_camp["access_difficulty"] = 0.0
    base_internal["last_delivery_at"] = to_iso_z(base_now)  # delivery age = 0

    res = compute_priority(base_camp, base_internal, base_now)
    # Must NOT be override
    assert res["tier"] != "override"
    # Raw score: shortfall (3-0.8)/3 = 0.733 -> 0.40 * 0.733 = 29.3 (< 30 -> low)
    # Uncertain floor forces it to medium
    assert res["tier"] == "medium"
    assert any("uncertain, not low priority" in r for r in res["reasons"])


def test_uncertain_camp_high_score_stays_high(base_camp, base_internal, base_now):
    """Uncertain camp with high score (>= 60) stays in 'high' tier (floor does not downgrade)."""
    base_camp["status"] = "uncertain"
    base_camp["access_difficulty"] = 1.0
    base_camp["vulnerable_counts"] = {"elderly": 50, "children": 50, "medical": 0}  # 100%
    base_internal["last_delivery_at"] = None  # delivery age = 1.0 (never delivered)
    # min supply 0 days
    base_camp["stock"]["water"]["quantity"] = 0
    base_camp["stock"]["food"]["quantity"] = 0

    res = compute_priority(base_camp, base_internal, base_now)
    assert res["tier"] == "high"
    assert res["score"] >= 60.0


def test_score_worked_example(base_camp, base_internal, base_now):
    """Validate exact transparent score computation against worked manual values.

    Settings:
    SCORE_WEIGHTS = shortfall: 0.40, vulnerable: 0.25, delivery_age: 0.20, access: 0.15
    TARGET_DAYS = 3
    DELIVERY_AGE_FULL_SCORE_MIN = 10

    Inputs:
    headcount = 100
    water = 150 -> 1.5 days
    food = 200 -> 2.0 days
    min_days = 1.5
    shortfall = (3 - 1.5) / 3 = 0.5
    vulnerable = (10+10+5) / 100 = 0.25
    delivery_age = 5 / 10 = 0.5
    access = 0.2

    Sum = 0.40*0.5 + 0.25*0.25 + 0.20*0.5 + 0.15*0.2
        = 0.20 + 0.0625 + 0.10 + 0.03 = 0.3925
    Score = round(100 * 0.3925, 1) = 39.2
    """
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 39.2
    assert res["tier"] == "medium"


def test_monkeypatching_score_weights(base_camp, base_internal, base_now, monkeypatch):
    """Ensure settings are read dynamically: monkeypatching SCORE_WEIGHTS changes score."""
    monkeypatch.setattr(
        settings,
        "SCORE_WEIGHTS",
        {"shortfall": 1.0, "vulnerable": 0.0, "delivery_age": 0.0, "access": 0.0},
    )
    # shortfall is 0.5, so score should be 50.0
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 50.0


def test_tier_boundaries(base_camp, base_internal, base_now, monkeypatch):
    """Test boundary conditions for tier thresholds: 60.0 (high), 59.9 (med), 30.0 (med), 29.9 (low)."""
    # Force single weight to control score directly
    monkeypatch.setattr(
        settings,
        "SCORE_WEIGHTS",
        {"shortfall": 1.0, "vulnerable": 0.0, "delivery_age": 0.0, "access": 0.0},
    )
    # shortfall = (TARGET_DAYS - min_days) / TARGET_DAYS
    # score = round(100 * shortfall, 1)

    # 1. High tier (>= 60)
    # min_days = 1.2 -> shortfall = (3 - 1.2)/3 = 0.6 -> score = 60.0
    base_camp["stock"]["water"]["quantity"] = 120
    base_camp["stock"]["food"]["quantity"] = 120
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 60.0
    assert res["tier"] == "high"

    # 2. Medium tier boundary (59.9)
    # min_days = 1.203 -> shortfall = (3 - 1.203)/3 = 0.599 -> score = 59.9
    base_camp["stock"]["water"]["quantity"] = 120.3
    base_camp["stock"]["food"]["quantity"] = 120.3
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 59.9
    assert res["tier"] == "medium"

    # 3. Medium tier lower boundary (30.0)
    # min_days = 2.1 -> shortfall = (3 - 2.1)/3 = 0.3 -> score = 30.0
    base_camp["stock"]["water"]["quantity"] = 210
    base_camp["stock"]["food"]["quantity"] = 210
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 30.0
    assert res["tier"] == "medium"

    # 4. Low tier (< 30.0)
    # min_days = 2.103 -> shortfall = (3 - 2.103)/3 = 0.299 -> score = 29.9
    base_camp["stock"]["water"]["quantity"] = 210.3
    base_camp["stock"]["food"]["quantity"] = 210.3
    res = compute_priority(base_camp, base_internal, base_now)
    assert res["score"] == 29.9
    assert res["tier"] == "low"


def test_unknown_supply(base_camp, base_internal, base_now):
    """Missing headcount or missing stock gives full shortfall (1.0) and mentions 'supply unknown'."""
    # Headcount is None
    base_camp["headcount"] = None
    res = compute_priority(base_camp, base_internal, base_now)
    assert any("supply unknown" in r.lower() for r in res["reasons"])

    # Both stocks empty
    base_camp["headcount"] = 100
    base_camp["stock"] = {}
    res = compute_priority(base_camp, base_internal, base_now)
    assert any("supply unknown" in r.lower() for r in res["reasons"])


def test_never_delivered_camp(base_camp, base_internal, base_now):
    """Camp with no prior deliveries has delivery_age component = 1.0 and plain language reason."""
    base_internal["last_delivery_at"] = None
    res = compute_priority(base_camp, base_internal, base_now)
    assert "No delivery recorded yet." in res["reasons"]


def test_reasons_contain_numbers(base_camp, base_internal, base_now):
    """Reasons must be non-empty and contain specific numeric values."""
    res = compute_priority(base_camp, base_internal, base_now)
    assert len(res["reasons"]) > 0
    # Check that reasons contain numbers (digits)
    has_digit = any(any(ch.isdigit() for ch in r) for r in res["reasons"])
    assert has_digit


def test_purity_no_inputs_mutated(base_camp, base_internal, base_now):
    """Ensure compute_priority does not mutate its input dictionaries."""
    camp_copy = deepcopy(base_camp)
    internal_copy = deepcopy(base_internal)

    _ = compute_priority(base_camp, base_internal, base_now)

    assert base_camp == camp_copy
    assert base_internal == internal_copy


def test_recomputing_from_headcount(base_camp, base_internal, base_now):
    """Altering headcount dynamically alters days of supply and score (does not trust stock days_left)."""
    # Initially headcount = 100, water quantity = 150 -> 1.5 days -> shortfall = 0.5
    res1 = compute_priority(base_camp, base_internal, base_now)

    # Double headcount to 200 without changing stock["water"]["days_left"]
    base_camp["headcount"] = 200
    # Now water days = 150 / 200 = 0.75 days -> shortfall = (3 - 0.75)/3 = 0.75
    res2 = compute_priority(base_camp, base_internal, base_now)

    assert res2["score"] > res1["score"]


def test_camp_state_integration_priority():
    """Verify that camp_state produces complete priority object on CampState."""
    now = parse_time("2026-11-20T10:03:00Z")
    events = [
        {
            "event_id": "ev-01",
            "type": "site_registered",
            "subject": "camp-x",
            "source": "coordinator",
            "author_id": "coord-01",
            "device_time": "2026-11-20T10:00:00Z",
            "server_time": "2026-11-20T10:00:00Z",
            "payload": {
                "kind": "camp",
                "name": "Camp X",
                "location": {"lat": 12.9, "lng": 74.8},
                "access_difficulty": 0.3,
            },
        },
        {
            "event_id": "ev-02",
            "type": "camp_status",
            "subject": "camp-x",
            "source": "camp_lead",
            "author_id": "lead-a1",
            "device_time": "2026-11-20T10:01:00Z",
            "server_time": "2026-11-20T10:01:00Z",
            "payload": {
                "camp_id": "camp-x",
                "headcount": 100,
                "vulnerable_counts": {"elderly": 10, "children": 10, "medical": 0},
            },
        },
        {
            "event_id": "ev-03",
            "type": "stock_report",
            "subject": "camp-x",
            "source": "camp_lead",
            "author_id": "lead-a1",
            "device_time": "2026-11-20T10:02:00Z",
            "server_time": "2026-11-20T10:02:00Z",
            "payload": {
                "item": "water",
                "quantity": 50,  # 0.5 days -> override!
                "unit": "person_days",
            },
        },
    ]

    st = camp_state(events, now=now)
    assert len(st["camps"]) == 1
    c = st["camps"][0]
    prio = c["priority"]
    assert prio["tier"] == "override"
    assert prio["score"] > 0
    assert len(prio["reasons"]) > 0
    assert "drinking water" in prio["reasons"][0].lower()
