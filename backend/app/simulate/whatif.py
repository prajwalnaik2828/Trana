"""What-if simulation engine.
Owner: Person C (Command).

Pure function simulate_plan evaluates hypothetical changes (e.g. population surge,
road closure) against current events and generates a simulated allocation plan.
Does not write or persist any events to disk or database.
"""

import copy
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional
import uuid


def simulate_plan(
    events: List[Dict[str, Any]],
    changes: List[Dict[str, Any]],
    camp_state_fn: Optional[Callable[[List[Dict[str, Any]]], Dict[str, Any]]] = None,
    recommend_fn: Optional[Callable[[Dict[str, Any]], Dict[str, Any]]] = None,
    now_iso: Optional[str] = None,
) -> Dict[str, Any]:
    """Pure function running hypothetical aid allocation with synthetic in-memory events.

    DECISION NEEDED (default: apply each change as a synthetic in-memory event
    appended to a COPY of the events list, then call camp_state_fn(all_events) and recommend_fn(state).
    TODO(decision): Ensures confidence decay, priority, and graph reachability remain
    consistent regardless of engine internals).

    Args:
        events: Append-only event history (will not be mutated).
        changes: List of hypothetical change dicts (add_population, set_road_status).
        camp_state_fn: Injectable camp_state projection function (defaults to Person A's real one).
        recommend_fn: Injectable recommend allocation engine (defaults to Person A's real one).
        now_iso: Optional timestamp override for deterministic testing.

    Returns:
        Dict with keys:
        - 'plan': Dict matching OpenAPI Plan schema with WHAT-IF note prefixed.
        - 'shortages': List matching OpenAPI Shortage schema.
    """
    now = now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # 1. Resolve projection and recommendation functions
    if camp_state_fn is None:
        try:
            from app.events.camp_state import camp_state
            camp_state_fn = camp_state
        except Exception:
            camp_state_fn = None

    if recommend_fn is None:
        try:
            from app.allocation.engine import recommend
            recommend_fn = recommend
        except Exception:
            recommend_fn = None

    # 2. Deep-copy input events list so original events are never mutated
    simulated_events = copy.deepcopy(events)

    # Determine next sequence number
    max_seq = 0
    for e in simulated_events:
        seq = e.get("seq")
        if isinstance(seq, (int, float)) and seq > max_seq:
            max_seq = int(seq)

    # 3. Apply each change as a synthetic in-memory event
    for ch in changes:
        ch_type = ch.get("type")

        if ch_type == "add_population":
            camp_id = ch["camp_id"]
            count = ch["count"]

            # Find the camp's latest camp_status payload in the events
            latest_status_payload = None
            for e in reversed(simulated_events):
                if e.get("type") == "camp_status" and (
                    e.get("subject") == camp_id or e.get("payload", {}).get("camp_id") == camp_id
                ):
                    latest_status_payload = e.get("payload", {})
                    break

            if latest_status_payload:
                latest_headcount = latest_status_payload.get("headcount", 0)
                capacity = latest_status_payload.get("capacity", latest_headcount + count)
                vulnerable = copy.deepcopy(latest_status_payload.get("vulnerable_counts", {}))
                new_headcount = latest_headcount + count
            else:
                # TODO(decision): If the camp has no camp_status yet, use headcount = count
                new_headcount = count
                capacity = count
                vulnerable = {}

            max_seq += 1
            synth_event = {
                "id": str(uuid.uuid4()),
                "type": "camp_status",
                "subject": camp_id,
                "payload": {
                    "headcount": new_headcount,
                    "capacity": capacity,
                    "vulnerable_counts": vulnerable,
                },
                "severity": "info",
                "source": "camp_lead",
                "author_id": "whatif",
                "device_time": now,
                "server_time": now,
                "verified_by": None,
                "schema_version": "1",
                "seq": max_seq,
            }
            simulated_events.append(synth_event)

        elif ch_type == "set_road_status":
            road_id = ch["road_id"]
            status = ch["status"]

            max_seq += 1
            synth_event = {
                "id": str(uuid.uuid4()),
                "type": "road_status",
                "subject": road_id,
                "payload": {
                    "road_id": road_id,
                    "status": status,
                },
                "severity": "warning" if status in ("blocked", "flooded") else "info",
                "source": "volunteer",
                "author_id": "whatif",
                "device_time": now,
                "server_time": now,
                "verified_by": None,
                "schema_version": "1",
                "seq": max_seq,
            }
            simulated_events.append(synth_event)

    # 4. Derive simulated state via camp_state projection
    sim_state = None
    if camp_state_fn is not None:
        try:
            sim_state = camp_state_fn(simulated_events)
        except NotImplementedError:
            sim_state = None
        except Exception:
            sim_state = None

    if sim_state is None:
        # Fallback simulated state projection if Person A's camp_state is a stub
        sim_state = _fallback_project_state(simulated_events, now)

    # 5. Run recommendation engine on simulated state
    plan = None
    if recommend_fn is not None:
        try:
            plan = recommend_fn(sim_state)
        except NotImplementedError:
            plan = None
        except Exception:
            plan = None

    if plan is None:
        # Fallback allocation calculation if Person A's recommend is a stub
        plan = _fallback_recommend(sim_state, now)

    # 6. Ensure the Plan has the required WHAT-IF note prefixed
    plan_copy = copy.deepcopy(plan)
    whatif_note = "WHAT-IF: simulated, not stored, cannot be approved"

    existing_notes = list(plan_copy.get("notes", []))
    if not existing_notes or existing_notes[0] != whatif_note:
        if whatif_note in existing_notes:
            existing_notes.remove(whatif_note)
        existing_notes.insert(0, whatif_note)
    plan_copy["notes"] = existing_notes

    shortages = plan_copy.get("shortages", [])

    return {
        "plan": plan_copy,
        "shortages": shortages,
    }


def _fallback_project_state(events: List[Dict[str, Any]], now: str) -> Dict[str, Any]:
    """Minimal projection fallback when Person A's camp_state raises NotImplementedError."""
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
                    "confidence": 0.5,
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
                        "confidence": 0.5,
                    }
                else:
                    camps_dict[cid]["headcount"] = payload.get("headcount", camps_dict[cid]["headcount"])
        elif etype == "road_status":
            rid = subj or payload.get("road_id")
            if rid and "status" in payload:
                roads_dict[rid] = payload["status"]

    camps_list = list(camps_dict.values())
    return {
        "as_of": now,
        "state_version": f"sim-{uuid.uuid4().hex[:6]}",
        "camps": camps_list,
        "depots": [{"depot_id": "depot-1", "stock": {"water": {"quantity": 50000}}}],
        "roads": [{"road_id": rid, "status": st} for rid, st in roads_dict.items()],
    }


def _fallback_recommend(state: Dict[str, Any], now: str) -> Dict[str, Any]:
    """Minimal recommendation fallback when Person A's recommend is a stub."""
    from app.insights.baseline import baseline_allocate
    base_plan = baseline_allocate(state)
    return {
        "plan_id": f"sim-plan-{uuid.uuid4().hex[:6]}",
        "generated_at": now,
        "state_version": state.get("state_version", "sim-v1"),
        "allocations": base_plan.get("allocations", []),
        "shortages": base_plan.get("shortages", []),
        "notes": ["Fallback recommendation engine"],
    }
