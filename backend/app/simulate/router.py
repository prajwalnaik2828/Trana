"""Simulate router.
Owner: Person C (Command).

Exposes:
- POST /api/simulate: Evaluates hypothetical what-if scenarios and returns a simulated aid plan.
"""

import json
from pathlib import Path
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.simulate.whatif import simulate_plan

router = APIRouter()


def get_current_state(session: Optional[Session] = None) -> Dict[str, Any]:
    """Retrieve current state through Person A's accessor."""
    try:
        from app.events.camp_state import load_state, public_view
        if isinstance(session, Session):
            return public_view(load_state(session))
        from app.db import session_scope
        with session_scope() as s:
            return public_view(load_state(s))
    except Exception:
        return {}


def get_current_events(session: Optional[Session] = None) -> List[Dict[str, Any]]:
    """Retrieve append-only events list through Person A's store."""
    try:
        from app.events.store import all_events
        if isinstance(session, Session):
            return all_events(session)
        from app.db import session_scope
        with session_scope() as s:
            return all_events(s)
    except Exception:
        return []


def get_scenario_ids() -> Dict[str, List[str]]:
    """Load scenario/ids.json from repository."""
    ids_path = Path(__file__).resolve().parents[3] / "scenario" / "ids.json"
    try:
        with open(ids_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {
            "camps": ["camp-a", "camp-b", "camp-c", "camp-d", "camp-e"],
            "depots": ["depot-1", "depot-2"],
            "roads": [f"road-r{i}" for i in range(1, 10)],
            "sectors": ["sector-1", "sector-2", "sector-3"],
        }


def validate_simulate_request(body: Any) -> Optional[JSONResponse]:
    """Validate request payload against OpenAPI contract requirements.

    Returns:
        JSONResponse with HTTP 422 if validation fails, or None if valid.
    """
    if not isinstance(body, dict):
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Request body must be a JSON object",
                "details": {},
            },
        )

    # Check top-level properties (additionalProperties: False)
    allowed_top_keys = {"changes"}
    unknown_top = set(body.keys()) - allowed_top_keys
    if unknown_top:
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": f"Unknown field(s) in request body: {list(unknown_top)}",
                "details": {"unknown_keys": list(unknown_top)},
            },
        )

    if "changes" not in body or not isinstance(body["changes"], list):
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Field 'changes' is required and must be an array",
                "details": {"field": "changes"},
            },
        )

    changes = body["changes"]
    if len(changes) == 0:
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Field 'changes' must contain at least 1 change element",
                "details": {"field": "changes", "count": 0},
            },
        )

    # Determine valid camps and roads
    scenario_ids = get_scenario_ids()
    state = get_current_state()
    state_camps = {c.get("camp_id") for c in state.get("camps", []) if c.get("camp_id")}
    valid_camps = state_camps if state_camps else set(scenario_ids.get("camps", []))
    valid_roads = set(scenario_ids.get("roads", []))

    allowed_types = {"add_population", "set_road_status"}
    allowed_road_statuses = {"open", "blocked", "flooded", "unknown"}

    for idx, item in enumerate(changes):
        if not isinstance(item, dict):
            return JSONResponse(
                status_code=422,
                content={
                    "error": "validation_error",
                    "message": f"Change element at index {idx} must be an object",
                    "details": {"index": idx},
                },
            )

        ch_type = item.get("type")
        if not ch_type or ch_type not in allowed_types:
            return JSONResponse(
                status_code=422,
                content={
                    "error": "validation_error",
                    "message": f"Change element at index {idx} has invalid or missing 'type'. Allowed: {list(allowed_types)}",
                    "details": {"index": idx, "type": ch_type},
                },
            )

        if ch_type == "add_population":
            allowed_keys = {"type", "camp_id", "count"}
            unknown_keys = set(item.keys()) - allowed_keys
            if unknown_keys:
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} contains unknown keys: {list(unknown_keys)}",
                        "details": {"index": idx, "unknown_keys": list(unknown_keys)},
                    },
                )

            camp_id = item.get("camp_id")
            if not camp_id or not isinstance(camp_id, str):
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} lacks required 'camp_id' string",
                        "details": {"index": idx, "field": "camp_id"},
                    },
                )

            if camp_id not in valid_camps:
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Camp ID '{camp_id}' is not a known camp in current state",
                        "details": {"index": idx, "camp_id": camp_id},
                    },
                )

            count = item.get("count")
            if (
                count is None
                or isinstance(count, bool)
                or not isinstance(count, int)
                or count < 1
            ):
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} has invalid 'count'; must be an integer >= 1",
                        "details": {"index": idx, "count": count},
                    },
                )

        elif ch_type == "set_road_status":
            allowed_keys = {"type", "road_id", "status"}
            unknown_keys = set(item.keys()) - allowed_keys
            if unknown_keys:
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} contains unknown keys: {list(unknown_keys)}",
                        "details": {"index": idx, "unknown_keys": list(unknown_keys)},
                    },
                )

            road_id = item.get("road_id")
            if not road_id or not isinstance(road_id, str):
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} lacks required 'road_id' string",
                        "details": {"index": idx, "field": "road_id"},
                    },
                )

            if road_id not in valid_roads:
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Road ID '{road_id}' is not in scenario/ids.json",
                        "details": {"index": idx, "road_id": road_id},
                    },
                )

            status = item.get("status")
            if not status or status not in allowed_road_statuses:
                return JSONResponse(
                    status_code=422,
                    content={
                        "error": "validation_error",
                        "message": f"Change at index {idx} has invalid 'status'. Allowed: {list(allowed_road_statuses)}",
                        "details": {"index": idx, "status": status},
                    },
                )

    return None


@router.post("/simulate")
async def simulate(request: Request):
    """Run hypothetical what-if aid allocation.

    Validates request payload against OpenAPI contract and returns simulated Plan and Shortages.
    Returns HTTP 422 with OpenAPI Error schema if validation fails.
    """
    try:
        body = await request.json()
    except Exception:
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Invalid JSON body; request must be a JSON object",
                "details": {},
            },
        )

    err_response = validate_simulate_request(body)
    if err_response is not None:
        return err_response

    events = get_current_events()
    result = simulate_plan(events, body["changes"])
    return result
