"""Request-count baseline allocation engine.

Computes a naive proportional aid allocation based on incoming request counts
for side-by-side equity comparison against TRANA's trust-aware, priority-based engine.

Owner: Person C (Command).
"""

from typing import Any, Dict, Optional


def baseline_allocate(state: Dict[str, Any], cfg: Optional[Any] = None) -> Dict[str, Any]:
    """Compute request-count baseline allocation.

    Allocates available depot water to camps proportionally to the number of requests
    each camp submitted, capped at each camp's unmet need.

    Args:
        state: State dictionary containing 'camps', 'depots', 'as_of', and 'state_version'.
        cfg: Configuration module or object; defaults to app.settings.

    Returns:
        A Plan dictionary matching the OpenAPI Plan schema.
    """
    if cfg is None:
        from app import settings as default_cfg
        cfg = default_cfg

    # Target days and daily need per person for water
    # TODO(decision): Person A's allocation code is a stub, so we mirror the unmet need formula here.
    # TODO(decision): In-transit quantities are ignored.
    # TODO(decision): The baseline allocates water only (unit: person_days) because water is the primary item with days of supply.
    target_days = getattr(cfg, "TARGET_DAYS", 3)
    daily_need = getattr(cfg, "WATER_DAILY_NEED", getattr(cfg, "WATER_DAILY_NEED_PERSON_DAYS", 1.0))

    state_version = state.get("state_version", "v0")
    as_of = state.get("as_of", "")
    camps = state.get("camps", [])
    depots = state.get("depots", [])

    # Total depot water stock
    total_stock = 0.0
    for d in depots:
        stock_obj = d.get("stock", {})
        water_info = stock_obj.get("water", {})
        if isinstance(water_info, dict):
            total_stock += float(water_info.get("quantity", 0.0))
        elif isinstance(water_info, (int, float)):
            total_stock += float(water_info)

    # Calculate requests weight and need per camp
    camp_needs = []
    total_weight = 0

    for camp in camps:
        camp_id = camp.get("camp_id", "")
        headcount = camp.get("headcount") or 0

        # Current water stock on hand
        stock_obj = camp.get("stock", {})
        water_info = stock_obj.get("water", {})
        if isinstance(water_info, dict):
            current_stock = float(water_info.get("quantity", 0.0))
        elif isinstance(water_info, (int, float)):
            current_stock = float(water_info)
        else:
            current_stock = 0.0

        # Unmet need calculation
        gross_need = float(target_days) * float(headcount) * float(daily_need)
        need = max(0.0, gross_need - current_stock)

        # Weight equals number of requests (any item)
        requests = camp.get("requests", [])
        weight = len(requests)
        total_weight += weight

        priority = camp.get("priority", {})
        tier = priority.get("tier", "low") if isinstance(priority, dict) else "low"
        if tier not in {"override", "high", "medium", "low"}:
            tier = "low"

        camp_needs.append({
            "camp_id": camp_id,
            "need": need,
            "weight": weight,
            "tier": tier,
        })

    allocations = []
    shortages = []

    for item in camp_needs:
        cid = item["camp_id"]
        need = item["need"]
        weight = item["weight"]
        tier = item["tier"]

        if total_weight > 0 and total_stock > 0 and weight > 0:
            share = total_stock * (weight / total_weight)
            allocated = min(need, share)
        else:
            allocated = 0.0

        allocated = round(allocated, 2)
        gap = round(need - allocated, 2)

        if allocated > 0:
            allocations.append({
                "allocation_id": f"base-{cid}-water",
                "camp_id": cid,
                "item": "water",
                "quantity": allocated,
                "unit": "person_days",
                "provisional": False,
                "tier": tier,
                "reasons": [f"Request-count baseline: {weight} of {total_weight} requests"],
                "from_depot_id": None,
            })

        if gap > 0:
            shortages.append({
                "camp_id": cid,
                "item": "water",
                "gap": gap,
                "unit": "person_days",
            })

    return {
        "plan_id": f"baseline-{state_version}",
        "generated_at": as_of,
        "state_version": state_version,
        "allocations": allocations,
        "shortages": shortages,
        "notes": ["Request-count baseline: comparison only, never approved"],
    }
