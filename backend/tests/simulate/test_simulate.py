"""Tests for what-if simulation planner and POST /api/simulate router.
Owner: Person C (Command).
"""

import copy
import json
from pathlib import Path
from typing import Any, Dict, List

from app.simulate.router import validate_simulate_request
from app.simulate.whatif import simulate_plan


def load_sample_scenario_events() -> List[Dict[str, Any]]:
    """Load scenario_opening.json from /contracts/sample_events."""
    path = Path(__file__).resolve().parents[3] / "contracts" / "sample_events" / "scenario_opening.json"
    with open(path, "r", encoding="utf-8") as f:
        raw_events = json.load(f)

    events = []
    for idx, e in enumerate(raw_events):
        ev = copy.deepcopy(e)
        if "server_time" not in ev:
            ev["server_time"] = ev.get("device_time", "2026-11-20T10:00:00Z")
        if "seq" not in ev:
            ev["seq"] = idx + 1
        events.append(ev)
    return events


def fake_camp_state(events: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Injected fake camp_state projection for deterministic test verification."""
    camps_dict: Dict[str, Dict[str, Any]] = {}
    roads_dict: Dict[str, str] = {}

    for ev in events:
        etype = ev.get("type")
        subj = ev.get("subject")
        payload = ev.get("payload", {})

        if etype == "site_registered":
            cid = subj
            if cid not in camps_dict:
                camps_dict[cid] = {
                    "camp_id": cid,
                    "name": payload.get("name", cid),
                    "headcount": payload.get("capacity", 100),
                    "stock": {"water": {"quantity": 0, "unit": "person_days"}},
                    "priority": {"tier": "medium", "score": 20, "reasons": []},
                    "status": "normal",
                    "confidence": 0.8,
                }
        elif etype == "camp_status":
            cid = subj or payload.get("camp_id")
            if cid:
                if cid not in camps_dict:
                    camps_dict[cid] = {
                        "camp_id": cid,
                        "name": cid,
                        "headcount": payload.get("headcount", 0),
                        "stock": {"water": {"quantity": 0, "unit": "person_days"}},
                        "priority": {"tier": "medium", "score": 20, "reasons": []},
                        "status": "normal",
                        "confidence": 0.8,
                    }
                else:
                    camps_dict[cid]["headcount"] = payload.get("headcount", camps_dict[cid]["headcount"])
        elif etype == "road_status":
            rid = subj or payload.get("road_id")
            if rid and "status" in payload:
                roads_dict[rid] = payload["status"]

    return {
        "as_of": "2026-11-20T10:00:00Z",
        "state_version": "v-test",
        "camps": list(camps_dict.values()),
        "depots": [{"depot_id": "depot-1", "stock": {"water": {"quantity": 50000}}}],
        "roads": [{"road_id": rid, "status": st} for rid, st in roads_dict.items()],
    }


def fake_recommend(state: Dict[str, Any]) -> Dict[str, Any]:
    """Injected fake recommend engine for deterministic test verification."""
    allocations = []
    shortages = []
    notes = ["Test recommendation engine"]

    for camp in state.get("camps", []):
        cid = camp.get("camp_id")
        headcount = camp.get("headcount", 0)
        stock_w = camp.get("stock", {}).get("water", {}).get("quantity", 0)

        # 3 days target need
        need = max(0, headcount * 3 - stock_w)
        # Allocate up to 500 units per camp
        alloc_qty = min(need, 500)
        gap = need - alloc_qty

        if alloc_qty > 0:
            allocations.append({
                "allocation_id": f"alloc-{cid}",
                "camp_id": cid,
                "item": "water",
                "quantity": alloc_qty,
                "unit": "person_days",
                "tier": camp.get("priority", {}).get("tier", "medium"),
                "from_depot_id": "depot-1",
                "reasons": ["Test baseline ration"],
            })

        if gap > 0:
            shortages.append({
                "camp_id": cid,
                "item": "water",
                "gap": gap,
                "unit": "person_days",
            })

    for r in state.get("roads", []):
        if r.get("status") in ("blocked", "flooded"):
            notes.append(f"Road {r.get('road_id')} is {r.get('status')}")

    return {
        "plan_id": "plan-sim-001",
        "generated_at": state.get("as_of", "2026-11-20T10:00:00Z"),
        "state_version": state.get("state_version", "sv-001"),
        "allocations": allocations,
        "shortages": shortages,
        "notes": notes,
    }


def test_add_population_increases_need():
    """+500 people at camp-c increases the camp's water need (allocated + gap) in the plan."""
    events = load_sample_scenario_events()

    # Unchanged plan
    base_state = fake_camp_state(events)
    base_plan = fake_recommend(base_state)

    def get_camp_need(plan: Dict[str, Any], cid: str) -> int:
        alloc_qty = sum(
            a.get("quantity", 0) for a in plan.get("allocations", [])
            if a.get("camp_id") == cid and a.get("item") == "water"
        )
        gap_qty = sum(
            s.get("gap", 0) for s in plan.get("shortages", [])
            if s.get("camp_id") == cid and s.get("item") == "water"
        )
        return alloc_qty + gap_qty

    base_c_need = get_camp_need(base_plan, "camp-c")

    # Simulated plan with +500 people at camp-c
    changes = [{"type": "add_population", "camp_id": "camp-c", "count": 500}]
    res = simulate_plan(events, changes, fake_camp_state, fake_recommend)

    sim_plan = res["plan"]
    sim_c_need = get_camp_need(sim_plan, "camp-c")

    assert sim_c_need > base_c_need, f"Expected sim_c_need ({sim_c_need}) > base_c_need ({base_c_need})"
    # 500 people * 3 days water = 1500 increase
    assert sim_c_need - base_c_need == 1500


def test_events_immutability():
    """Original events list is not modified and no synthetic events are appended to it."""
    events = load_sample_scenario_events()
    events_snapshot = copy.deepcopy(events)

    changes = [
        {"type": "add_population", "camp_id": "camp-a", "count": 200},
        {"type": "set_road_status", "road_id": "road-r1", "status": "blocked"},
    ]
    simulate_plan(events, changes, fake_camp_state, fake_recommend)

    assert len(events) == len(events_snapshot)
    assert events == events_snapshot


def test_road_status_change():
    """Road set to blocked changes the plan notes or allocation as the engine decides."""
    events = load_sample_scenario_events()

    changes = [{"type": "set_road_status", "road_id": "road-r2", "status": "blocked"}]
    res = simulate_plan(events, changes, fake_camp_state, fake_recommend)

    sim_plan = res["plan"]
    assert "allocations" in sim_plan
    assert "shortages" in sim_plan
    assert "notes" in sim_plan
    # Note reflects blocked road in our engine
    assert any("road-r2 is blocked" in n for n in sim_plan["notes"])


def test_plan_has_whatif_note_first():
    """The plan's first note is 'WHAT-IF: simulated, not stored, cannot be approved'."""
    events = load_sample_scenario_events()
    changes = [{"type": "add_population", "camp_id": "camp-b", "count": 100}]
    res = simulate_plan(events, changes, fake_camp_state, fake_recommend)

    plan = res["plan"]
    assert len(plan["notes"]) >= 1
    assert plan["notes"][0] == "WHAT-IF: simulated, not stored, cannot be approved"


def test_validation_errors():
    """Router POST /api/simulate returns HTTP 422 with validation_error for invalid payloads."""
    # 1. Empty changes
    res = validate_simulate_request({"changes": []})
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 2. Unknown camp ID
    res = validate_simulate_request({
        "changes": [{"type": "add_population", "camp_id": "camp-nonexistent", "count": 500}]
    })
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 3. Count 0
    res = validate_simulate_request({
        "changes": [{"type": "add_population", "camp_id": "camp-c", "count": 0}]
    })
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 4. Bad road status
    res = validate_simulate_request({
        "changes": [{"type": "set_road_status", "road_id": "road-r1", "status": "demolished"}]
    })
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 5. Unknown road ID
    res = validate_simulate_request({
        "changes": [{"type": "set_road_status", "road_id": "road-r999", "status": "blocked"}]
    })
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 6. Non-object body
    res = validate_simulate_request("not a dict")
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 7. Unknown key in body
    res = validate_simulate_request({
        "changes": [{"type": "add_population", "camp_id": "camp-c", "count": 100}],
        "extra_field": 123
    })
    assert res is not None
    assert res.status_code == 422
    body = json.loads(res.body)
    assert body["error"] == "validation_error"

    # 8. Valid request returns None (no error)
    res = validate_simulate_request({
        "changes": [{"type": "add_population", "camp_id": "camp-c", "count": 100}]
    })
    assert res is None


def test_simulate_with_real_person_a_engine():
    """Verify simulate_plan executes cleanly end-to-end with Person A's real engine."""
    events = load_sample_scenario_events()
    changes = [{"type": "add_population", "camp_id": "camp-c", "count": 500}]
    
    # Do not pass fakes - let simulate_plan resolve Person A's real camp_state and recommend
    res = simulate_plan(events, changes)
    
    assert "plan" in res
    assert "shortages" in res
    assert res["plan"]["notes"][0] == "WHAT-IF: simulated, not stored, cannot be approved"
    assert any("Priority ranks needs" in n for n in res["plan"]["notes"])


if __name__ == "__main__":
    test_add_population_increases_need()
    test_events_immutability()
    test_road_status_change()
    test_plan_has_whatif_note_first()
    test_validation_errors()
    test_simulate_with_real_person_a_engine()
    print("test_simulate.py: 6/6 tests passed successfully!")
