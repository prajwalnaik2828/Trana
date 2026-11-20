"""Tests for request-count baseline allocation.

Tests pure function baseline_allocate against hand-built state fixtures without database access.
Owner: Person C (Command).
"""

from types import SimpleNamespace
from app.insights.baseline import baseline_allocate


def make_camp(camp_id, headcount=100, stock_water=0, requests=None, tier="low"):
    """Helper to construct a mock camp state dictionary."""
    return {
        "camp_id": camp_id,
        "name": f"Camp {camp_id}",
        "headcount": headcount,
        "stock": {
            "water": {
                "quantity": stock_water,
                "unit": "person_days",
                "days_left": stock_water / headcount if headcount > 0 else 0,
            }
        },
        "requests": requests or [],
        "priority": {"tier": tier, "score": 20, "reasons": []},
        "status": "confirmed",
    }


def make_depot(depot_id="depot-1", water_qty=10000):
    """Helper to construct a mock depot state dictionary."""
    return {
        "depot_id": depot_id,
        "name": f"Depot {depot_id}",
        "stock": {
            "water": {
                "quantity": water_qty,
                "unit": "person_days",
            }
        },
    }


def test_silent_camp_with_no_requests_gets_zero():
    """A silent camp with no requests gets 0 allocations under request-count baseline."""
    # Camp B is silent and has 0 requests; Camp A submitted 2 requests
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=100, stock_water=0, requests=[{"item": "water"}, {"item": "food"}]),
            make_camp("camp-b", headcount=100, stock_water=0, requests=[]),
        ],
        "depots": [make_depot("depot-1", water_qty=1000)],
    }

    plan = baseline_allocate(state)
    alloc_camps = {a["camp_id"] for a in plan["allocations"]}

    assert "camp-a" in alloc_camps
    assert "camp-b" not in alloc_camps

    # Camp B still has an unmet shortage
    b_shortages = [s for s in plan["shortages"] if s["camp_id"] == "camp-b"]
    assert len(b_shortages) == 1
    assert b_shortages[0]["gap"] == 300.0  # 3 days * 100 people


def test_quantities_split_in_proportion_to_request_counts():
    """Available depot stock is distributed proportionally to request counts."""
    # Camp A: 1 request (25%), Camp B: 3 requests (75%)
    # Large needs so allocations are not capped by need
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=1000, stock_water=0, requests=[{"item": "water"}]),
            make_camp("camp-b", headcount=1000, stock_water=0, requests=[{"item": "water"}, {"item": "food"}, {"item": "blankets"}]),
        ],
        "depots": [make_depot("depot-1", water_qty=400)],
    }

    plan = baseline_allocate(state)
    alloc_map = {a["camp_id"]: a["quantity"] for a in plan["allocations"]}

    assert alloc_map["camp-a"] == 100.0  # 400 * 1/4
    assert alloc_map["camp-b"] == 300.0  # 400 * 3/4


def test_allocation_never_exceeds_camp_need():
    """Allocations are capped at unmet need, even when request proportion would yield more."""
    # Camp A has small headcount (10) -> need is 30.
    # Share of 1000 would be 500, but capped at 30.
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=10, stock_water=0, requests=[{"item": "water"}]),
            make_camp("camp-b", headcount=1000, stock_water=0, requests=[{"item": "water"}]),
        ],
        "depots": [make_depot("depot-1", water_qty=1000)],
    }

    plan = baseline_allocate(state)
    alloc_map = {a["camp_id"]: a["quantity"] for a in plan["allocations"]}

    assert alloc_map["camp-a"] == 30.0  # capped at 3 days * 10 people
    assert alloc_map["camp-b"] == 500.0


def test_no_requests_anywhere_gives_no_allocations():
    """If no requests exist across all camps, zero allocations are produced."""
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=100, stock_water=0, requests=[]),
            make_camp("camp-b", headcount=100, stock_water=0, requests=[]),
        ],
        "depots": [make_depot("depot-1", water_qty=1000)],
    }

    plan = baseline_allocate(state)
    assert plan["allocations"] == []
    assert len(plan["shortages"]) == 2


def test_no_depot_stock_gives_no_allocations():
    """If depots have zero stock, zero allocations are produced."""
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=100, stock_water=0, requests=[{"item": "water"}]),
        ],
        "depots": [make_depot("depot-1", water_qty=0)],
    }

    plan = baseline_allocate(state)
    assert plan["allocations"] == []
    assert len(plan["shortages"]) == 1
    assert plan["shortages"][0]["gap"] == 300.0


def test_same_input_gives_identical_output():
    """The function is purely deterministic; identical input produces identical output."""
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v42",
        "camps": [
            make_camp("camp-a", headcount=50, stock_water=20, requests=[{"item": "water"}]),
            make_camp("camp-b", headcount=80, stock_water=10, requests=[{"item": "food"}, {"item": "water"}]),
        ],
        "depots": [make_depot("depot-1", water_qty=500)],
    }

    plan1 = baseline_allocate(state)
    plan2 = baseline_allocate(state)

    assert plan1 == plan2


def test_target_days_read_from_cfg():
    """The allocation formula respects target days provided by config."""
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v1",
        "camps": [
            make_camp("camp-a", headcount=100, stock_water=0, requests=[{"item": "water"}]),
        ],
        "depots": [make_depot("depot-1", water_qty=10000)],
    }

    # Override target days to 5 with custom cfg
    custom_cfg = SimpleNamespace(TARGET_DAYS=5, WATER_DAILY_NEED=1.0)
    plan = baseline_allocate(state, cfg=custom_cfg)

    # Need is 5 * 100 = 500, so allocation should be 500
    assert plan["allocations"][0]["quantity"] == 500.0
