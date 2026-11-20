"""Tests for recommend(state) allocation engine (Phase 9).
Owner: Person A.
"""

from copy import deepcopy
import pytest
from sqlalchemy.orm import Session

from app import settings
from app.allocation.engine import PlanModel, recommend
import app.routing.reachability as reachability_mod


@pytest.fixture
def sample_state() -> dict:
    return {
        "as_of": "2026-11-20T10:05:00Z",
        "state_version": "sv-abc12345",
        "camps": [
            {
                "camp_id": "camp-1",
                "name": "Camp Alpha",
                "location": {"lat": 12.91, "lng": 74.85},
                "access_difficulty": 0.2,
                "headcount": 100,
                "capacity": 200,
                "vulnerable_counts": {"elderly": 10, "children": 10, "medical": 0},
                "stock": {
                    "water": {"quantity": 100, "unit": "person_days", "days_left": 1.0, "as_of": "2026-11-20T10:00:00Z"},
                    "food": {"quantity": 150, "unit": "person_days", "days_left": 1.5, "as_of": "2026-11-20T10:00:00Z"},
                },
                "requests": [
                    {
                        "item": "medicine",
                        "quantity_needed": 10,
                        "urgency": "high",
                        "medical_flag": True,
                    }
                ],
                "status": "confirmed",
                "confidence": 0.9,
                "last_report_at": "2026-11-20T10:04:00Z",
                "silent": False,
                "flags": [],
                "open_task_id": None,
                "priority": {"tier": "override", "score": 85.0, "reasons": ["Confirmed medical emergency"]},
            },
            {
                "camp_id": "camp-2",
                "name": "Camp Beta",
                "location": {"lat": 12.95, "lng": 74.88},
                "access_difficulty": 0.5,
                "headcount": 100,
                "capacity": 150,
                "vulnerable_counts": {"elderly": 5, "children": 5, "medical": 0},
                "stock": {
                    "water": {"quantity": 50, "unit": "person_days", "days_left": 0.5, "as_of": "2026-11-20T10:00:00Z"},
                    "food": {"quantity": 100, "unit": "person_days", "days_left": 1.0, "as_of": "2026-11-20T10:00:00Z"},
                },
                "requests": [],
                "status": "uncertain",
                "confidence": 0.3,
                "last_report_at": "2026-11-20T10:00:00Z",
                "silent": True,
                "flags": ["silent", "provisional"],
                "open_task_id": "task-0001",
                "priority": {"tier": "medium", "score": 45.0, "reasons": ["No recent report"]},
            },
        ],
        "depots": [
            {
                "depot_id": "depot-1",
                "name": "Depot Central",
                "location": {"lat": 12.90, "lng": 74.84},
                "stock": {
                    "water": {"quantity": 1000, "unit": "person_days", "days_left": None, "as_of": "2026-11-20T10:00:00Z"},
                    "food": {"quantity": 1000, "unit": "person_days", "days_left": None, "as_of": "2026-11-20T10:00:00Z"},
                    "medicine": {"quantity": 50, "unit": "kits", "days_left": None, "as_of": "2026-11-20T10:00:00Z"},
                    "blankets": {"quantity": 200, "unit": "pieces", "days_left": None, "as_of": "2026-11-20T10:00:00Z"},
                },
            }
        ],
        "roads": [],
        "internal": {
            "camp-1": {"request_confidence": {"medicine": 0.8}, "last_delivery_at": None, "in_transit": {}},
            "camp-2": {"request_confidence": {}, "last_delivery_at": None, "in_transit": {}},
        },
    }


def test_recommend_purity(sample_state, monkeypatch):
    """recommend must not mutate input state or access the database."""
    state_copy = deepcopy(sample_state)

    def raise_db(*args, **kwargs):
        raise RuntimeError("Database access is forbidden in pure recommend()")

    monkeypatch.setattr(Session, "query", raise_db)

    plan = recommend(sample_state)

    assert sample_state == state_copy
    assert plan["plan_id"] == "plan-sv-abc12345"
    assert plan["generated_at"] == sample_state["as_of"]


def test_recommend_determinism(sample_state):
    """Calling recommend twice on the same state produces identical output."""
    plan1 = recommend(sample_state)
    plan2 = recommend(sample_state)
    assert plan1 == plan2


def test_minimum_guarantee_tier_order_when_stock_scarce(sample_state):
    """When depot stock is scarce, override camp gets minimum guarantee before other camps."""
    # Only 50 water in depot: camp-1 (override) needs (1 * 100 - 100) = 0 min guar.
    # Let's adjust stock so camp-1 has 50 water (needs 50 for 1-day min guarantee)
    sample_state["camps"][0]["stock"]["water"]["quantity"] = 50
    # camp-2 has 20 water (needs 80 for 1-day min guarantee)
    sample_state["camps"][1]["stock"]["water"]["quantity"] = 20

    # Depot only has 40 water total
    sample_state["depots"][0]["stock"]["water"]["quantity"] = 40

    plan = recommend(sample_state)

    # Camp-1 is override and should get all 40 water
    camp1_water = [a for a in plan["allocations"] if a["camp_id"] == "camp-1" and a["item"] == "water"]
    camp2_water = [a for a in plan["allocations"] if a["camp_id"] == "camp-2" and a["item"] == "water"]

    assert len(camp1_water) == 1
    assert camp1_water[0]["quantity"] == 40
    assert len(camp2_water) == 0


def test_caps_at_need_and_at_stock(sample_state):
    """Allocations never exceed remaining need or available depot stock."""
    # Camp-1: headcount 100, target 3 days = 300 water. Current stock = 100. Need = 200.
    sample_state["depots"][0]["stock"]["water"]["quantity"] = 500
    plan = recommend(sample_state)

    camp1_water = [a for a in plan["allocations"] if a["camp_id"] == "camp-1" and a["item"] == "water"]
    assert len(camp1_water) == 1
    # Cannot exceed 200
    assert camp1_water[0]["quantity"] == 200


def test_item_units(sample_state):
    """Verify correct contract units for each item type."""
    sample_state["camps"][0]["requests"].append(
        {"item": "blankets", "quantity_needed": 30, "urgency": "low", "medical_flag": False}
    )
    plan = recommend(sample_state)

    units_by_item = {a["item"]: a["unit"] for a in plan["allocations"]}
    if "water" in units_by_item:
        assert units_by_item["water"] == "person_days"
    if "food" in units_by_item:
        assert units_by_item["food"] == "person_days"
    if "medicine" in units_by_item:
        assert units_by_item["medicine"] == "kits"
    if "blankets" in units_by_item:
        assert units_by_item["blankets"] == "pieces"


def test_uncertain_camp_provisional_min_and_no_phase_2(sample_state):
    """Uncertain camp gets provisional=True minimum guarantee and 0 remainder lines."""
    # camp-2 is uncertain, headcount 100, water stock 50. Min guarantee needs 50.
    # Target 3 days = 300 (remainder need = 200).
    plan = recommend(sample_state)

    camp2_water = [a for a in plan["allocations"] if a["camp_id"] == "camp-2" and a["item"] == "water"]
    assert len(camp2_water) == 1
    assert camp2_water[0]["provisional"] is True
    # Only minimum guarantee (50), no remainder
    assert camp2_water[0]["quantity"] == 50
    # Must explain why remainder was withheld
    assert any("uncertain" in n.lower() and "withheld" in n.lower() for n in plan["notes"])


def test_unreachable_camp(sample_state, monkeypatch):
    """Camp with no reachable depots is skipped with a note and reported as shortages."""
    def fake_reachable(camp_id, depot_id, state):
        if camp_id == "camp-2":
            return {"ok": False, "eta": None, "warnings": ["Road R1 flooded"]}
        return {"ok": True, "eta": None, "warnings": []}

    monkeypatch.setattr(reachability_mod, "reachable", fake_reachable)

    plan = recommend(sample_state)

    # Camp-2 must have 0 allocations
    camp2_allocs = [a for a in plan["allocations"] if a["camp_id"] == "camp-2"]
    assert len(camp2_allocs) == 0

    # Shortages for camp-2 must be reported
    camp2_shortages = [s for s in plan["shortages"] if s["camp_id"] == "camp-2"]
    assert len(camp2_shortages) > 0

    # Note must mention unreachability
    assert any("camp-2" in n.lower() or "camp beta" in n.lower() for n in plan["notes"])


def test_reachable_stub(sample_state):
    """Reachable stub (ok True, eta None) works out of the box."""
    plan = recommend(sample_state)
    assert len(plan["allocations"]) > 0


def test_depot_stock_never_negative(sample_state):
    """Depot stock never goes below 0 even under huge demand."""
    sample_state["depots"][0]["stock"]["water"]["quantity"] = 10
    sample_state["camps"][0]["headcount"] = 10000

    plan = recommend(sample_state)
    allocated_water = sum(a["quantity"] for a in plan["allocations"] if a["item"] == "water")
    assert allocated_water == 10


def test_medicine_only_when_requested(sample_state):
    """Medicine is only allocated when requested; camp-2 has no request and gets none."""
    plan = recommend(sample_state)
    camp2_med = [a for a in plan["allocations"] if a["camp_id"] == "camp-2" and a["item"] == "medicine"]
    assert len(camp2_med) == 0


def test_standard_note_present(sample_state):
    """Standard note must always be present."""
    plan = recommend(sample_state)
    assert "Priority ranks needs; it does not mean full requests are met." in plan["notes"]


def test_pydantic_validation(sample_state):
    """Output validates strictly against PlanModel."""
    plan = recommend(sample_state)
    validated = PlanModel(**plan)
    assert validated.plan_id == plan["plan_id"]


def test_allocation_id_length(sample_state):
    """Every allocation_id must be at most 64 characters per N6."""
    plan = recommend(sample_state)
    for a in plan["allocations"]:
        assert len(a["allocation_id"]) <= 64
