"""Hardened allocation tests.
Owner: Person A.
"""

from collections import defaultdict
from copy import deepcopy
import pytest

from app.allocation.engine import recommend


@pytest.fixture
def complex_state():
    """State with multiple camps and depots to test conservation and non-zero guarantees."""
    return {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "abc123def456",
        "camps": [
            {
                "camp_id": "camp-1",
                "name": "Camp 1",
                "location": {"lat": 12.91, "lng": 74.85},
                "access_difficulty": 0.2,
                "headcount": 100,
                "status": "confirmed",
                "stock": {
                    "water": {"quantity": 50, "unit": "person_days", "days_left": 0.5},
                    "food": {"quantity": 100, "unit": "person_days", "days_left": 1.0},
                },
                "requests": [
                    {"item": "medicine", "quantity_needed": 10, "urgency": "high", "medical_flag": True},
                    {"item": "blankets", "quantity_needed": 50, "urgency": "medium", "medical_flag": False},
                ],
                "silent": False,
                "flags": [],
                "open_task_id": None,
                "priority": {"tier": "override", "score": 90, "reasons": []},
            },
            {
                "camp_id": "camp-2",
                "name": "Camp 2",
                "location": {"lat": 12.92, "lng": 74.86},
                "access_difficulty": 0.5,
                "headcount": 200,
                "status": "unconfirmed",
                "stock": {
                    "water": {"quantity": 100, "unit": "person_days", "days_left": 0.5},
                    "food": {"quantity": 200, "unit": "person_days", "days_left": 1.0},
                },
                "requests": [],
                "silent": False,
                "flags": [],
                "open_task_id": None,
                "priority": {"tier": "high", "score": 75, "reasons": []},
            },
            {
                "camp_id": "camp-3",
                "name": "Camp 3",
                "location": {"lat": 12.93, "lng": 74.87},
                "access_difficulty": 0.1,
                "headcount": 50,
                "status": "uncertain",
                "stock": {
                    "water": {"quantity": 0, "unit": "person_days", "days_left": 0.0},
                    "food": {"quantity": 0, "unit": "person_days", "days_left": 0.0},
                },
                "requests": [],
                "silent": True,
                "flags": ["silent", "provisional"],
                "open_task_id": None,
                "priority": {"tier": "medium", "score": 40, "reasons": []},
            },
        ],
        "depots": [
            {
                "depot_id": "depot-alpha",
                "name": "Depot Alpha",
                "location": {"lat": 12.90, "lng": 74.84},
                "stock": {
                    "water": {"quantity": 300, "unit": "person_days"},
                    "food": {"quantity": 200, "unit": "person_days"},
                    "medicine": {"quantity": 5, "unit": "kits"},
                    "blankets": {"quantity": 20, "unit": "pieces"},
                },
            },
            {
                "depot_id": "depot-beta",
                "name": "Depot Beta",
                "location": {"lat": 12.95, "lng": 74.88},
                "stock": {
                    "water": {"quantity": 100, "unit": "person_days"},
                    "food": {"quantity": 100, "unit": "person_days"},
                    "medicine": {"quantity": 10, "unit": "kits"},
                    "blankets": {"quantity": 50, "unit": "pieces"},
                },
            },
        ],
        "roads": [],
        "internal": {
            "camp-1": {"last_delivery_at": None, "in_transit": {}, "request_confidence": {"medicine": 0.9}},
            "camp-2": {"last_delivery_at": None, "in_transit": {}},
            "camp-3": {"last_delivery_at": None, "in_transit": {}},
        },
    }


def test_allocation_conservation_rule(complex_state):
    """Total allocated per depot and item never exceeds available depot stock."""
    plan = recommend(complex_state)

    allocated_per_depot_item = defaultdict(float)
    for a in plan["allocations"]:
        did = a["from_depot_id"]
        item = a["item"]
        qty = a["quantity"]
        allocated_per_depot_item[(did, item)] += qty

    for d in complex_state["depots"]:
        did = d["depot_id"]
        for item, entry in d["stock"].items():
            avail = entry["quantity"]
            alloc = allocated_per_depot_item.get((did, item), 0.0)
            assert alloc <= avail + 1e-6, f"Overallocated {item} from {did}: {alloc} > {avail}"


def test_no_allocation_line_with_zero_or_negative_quantity(complex_state):
    """No line in allocations ever has quantity <= 0."""
    plan = recommend(complex_state)
    assert len(plan["allocations"]) > 0
    for a in plan["allocations"]:
        assert a["quantity"] > 0, f"Found non-positive allocation: {a}"


def test_same_state_gives_exact_same_plan(complex_state):
    """recommend(state) is completely deterministic: same state produces identical plan."""
    plan1 = recommend(complex_state)
    plan2 = recommend(deepcopy(complex_state))
    assert plan1 == plan2
