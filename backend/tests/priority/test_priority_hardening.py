"""Hardened priority tests.
Owner: Person A.
"""

from datetime import datetime, timezone
import pytest

from app import settings
from app.events.models import to_iso_z, utc_now
from app.priority.engine import compute_priority


def test_override_tier_beats_everything():
    """Override tier applies regardless of low score from other factors."""
    now = utc_now()
    # Camp with water days_left <= OVERRIDE_WATER_DAYS (1 day) gets override tier
    camp = {
        "camp_id": "camp-override",
        "headcount": 100,
        "vulnerable_counts": {"elderly": 0, "children": 0, "medical": 0},
        "access_difficulty": 0.0,
        "status": "confirmed",
        "stock": {
            "water": {"quantity": 50, "unit": "person_days", "days_left": 0.5},
            "food": {"quantity": 300, "unit": "person_days", "days_left": 3.0},
        },
        "requests": [],
    }
    internal = {
        "last_delivery_at": to_iso_z(now),  # recent delivery -> 0 age points
        "in_transit": {},
    }
    prio = compute_priority(camp, internal, now)
    assert prio["tier"] == "override"
    assert any("Drinking water: 0.5 days left" in r for r in prio["reasons"])


def test_uncertain_floor_prevents_low_tier():
    """Uncertain camp is floored at UNCERTAIN_MIN_TIER (medium), never low."""
    now = utc_now()
    # Camp with full stock and recent delivery -> would normally score 0 (tier: low)
    camp = {
        "camp_id": "camp-uncertain",
        "headcount": 100,
        "vulnerable_counts": {"elderly": 0, "children": 0, "medical": 0},
        "access_difficulty": 0.0,
        "status": "uncertain",
        "stock": {
            "water": {"quantity": 300, "unit": "person_days", "days_left": 3.0},
            "food": {"quantity": 300, "unit": "person_days", "days_left": 3.0},
        },
        "requests": [],
    }
    internal = {
        "last_delivery_at": to_iso_z(now),
        "in_transit": {},
    }
    prio = compute_priority(camp, internal, now)
    assert prio["tier"] in ("medium", "high", "override")
    assert prio["tier"] != "low"
    assert prio["tier"] == settings.UNCERTAIN_MIN_TIER
