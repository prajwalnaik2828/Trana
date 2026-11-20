"""Tests for equity metrics and decision log processor.
Owner: Person C (Command).
"""

from app.insights.equity import equity_metrics
from app.insights.log import decision_log


def test_hand_computed_example():
    """Verify each metric on a hand-computed 2-camp example."""
    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "camps": [
            {
                "camp_id": "camp-a",
                "headcount": 100,
                "stock": {"water": {"quantity": 0, "unit": "person_days"}},
                "priority": {"tier": "high"},
            },
            {
                "camp_id": "camp-b",
                "headcount": 200,
                "stock": {"water": {"quantity": 200, "unit": "person_days"}},
                "priority": {"tier": "override"},
            },
        ],
    }

    # Plan allocates 100 to Camp A and 200 to Camp B
    plan = {
        "allocations": [
            {"camp_id": "camp-a", "item": "water", "quantity": 100},
            {"camp_id": "camp-b", "item": "water", "quantity": 200},
        ],
    }

    metrics = equity_metrics(state, plan)

    # Both priority camps received at least 1 day min guarantee (100 and 200)
    assert metrics["min_guarantee_coverage"] == 1.0

    # Days of supply: Camp A: (0+100)/100 = 1.0; Camp B: (200+200)/200 = 2.0. Worst = 1.0.
    assert metrics["worst_days_of_supply"] == 1.0

    # Need: Camp A: 300 - 0 = 300. Ratio = 100/300 = 0.33
    # Need: Camp B: 600 - 200 = 400. Ratio = 200/400 = 0.50
    # Min = 0.33, Spread = 0.50 - 0.33 = 0.17
    assert metrics["need_ratio_min"] == 0.33
    assert metrics["need_ratio_spread"] == 0.17


def test_edge_case_no_priority_camps():
    """When no camps have high or override tier, min_guarantee_coverage returns 1.0."""
    state = {
        "camps": [
            {
                "camp_id": "camp-c",
                "headcount": 50,
                "stock": {"water": {"quantity": 50}},
                "priority": {"tier": "medium"},
            },
            {
                "camp_id": "camp-d",
                "headcount": 80,
                "stock": {"water": {"quantity": 100}},
                "priority": {"tier": "low"},
            },
        ],
    }
    plan = {"allocations": []}

    metrics = equity_metrics(state, plan)
    assert metrics["min_guarantee_coverage"] == 1.0


def test_edge_case_no_need():
    """When all camps have full supply, need_ratio_min is 1.0 and spread is 0.0."""
    state = {
        "camps": [
            {
                "camp_id": "camp-c",
                "headcount": 10,
                "stock": {"water": {"quantity": 500}},  # stock exceeds 3 days target (30)
                "priority": {"tier": "low"},
            },
        ],
    }
    plan = {"allocations": []}

    metrics = equity_metrics(state, plan)
    assert metrics["need_ratio_min"] == 1.0
    assert metrics["need_ratio_spread"] == 0.0


def test_baseline_gives_lower_coverage_than_trana():
    """Request-count baseline gives lower coverage when silent camp gets 0 requests."""
    from app.insights.baseline import baseline_allocate

    state = {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "sv-001",
        "camps": [
            {
                "camp_id": "camp-a",
                "headcount": 100,
                "stock": {"water": {"quantity": 0}},
                "requests": [{"item": "water", "quantity": 100}],
                "priority": {"tier": "high"},
            },
            {
                "camp_id": "camp-b",  # Silent camp with 0 requests
                "headcount": 100,
                "stock": {"water": {"quantity": 0}},
                "requests": [],
                "priority": {"tier": "high"},
            },
        ],
        "depots": [
            {"depot_id": "depot-1", "stock": {"water": {"quantity": 500}}},
        ],
    }

    # Trana plan gives 100 to both camps A and B
    trana_plan = {
        "allocations": [
            {"camp_id": "camp-a", "item": "water", "quantity": 100},
            {"camp_id": "camp-b", "item": "water", "quantity": 100},
        ],
    }
    baseline_plan = baseline_allocate(state)

    trana_eq = equity_metrics(state, trana_plan)
    base_eq = equity_metrics(state, baseline_plan)

    # Camp B got 0 from baseline (weight 0), so only Camp A was covered (1 of 2 = 0.5)
    assert trana_eq["min_guarantee_coverage"] == 1.0
    assert base_eq["min_guarantee_coverage"] <= 0.5


def test_decision_log_ordering_and_missing_reasons():
    """decision_log extracts decision events ordered newest first and handles missing reasons."""
    events = [
        {
            "id": "ev-1",
            "type": "decision",
            "server_time": "2026-11-20T10:00:00Z",
            "seq": 10,
            "payload": {
                "plan_id": "plan-0001",
                "action": "approved",
                "approved_by": "coord-01",
                "reasons": ["Urgent need"],
            },
        },
        {
            "id": "ev-2",
            "type": "road_status",  # Should be ignored
            "server_time": "2026-11-20T10:01:00Z",
            "seq": 11,
            "payload": {},
        },
        {
            "id": "ev-3",
            "type": "decision",
            "server_time": "2026-11-20T10:05:00Z",
            "seq": 15,
            "payload": {
                "plan_id": "plan-0002",
                "action": "approved",
                "approved_by": "coord-02",
                # missing 'reasons' key
            },
        },
    ]

    log = decision_log(events)
    assert len(log) == 2

    # Newest first
    assert log[0]["plan_id"] == "plan-0002"
    assert log[0]["reasons"] == []
    assert log[0]["approved_by"] == "coord-02"

    assert log[1]["plan_id"] == "plan-0001"
    assert log[1]["reasons"] == ["Urgent need"]


if __name__ == "__main__":
    test_hand_computed_example()
    test_edge_case_no_priority_camps()
    test_edge_case_no_need()
    test_baseline_gives_lower_coverage_than_trana()
    test_decision_log_ordering_and_missing_reasons()
    print("test_equity.py: 5/5 tests passed")


