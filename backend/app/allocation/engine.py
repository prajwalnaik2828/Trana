"""Allocation recommendation engine.
Owner: Person A.
"""

from copy import deepcopy
import json
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app import settings
from app.events.models import haversine_km, parse_time
from app.events.validation import register_subject_checker
from app.priority.engine import compute_priority
from app.routing import reachability


class PlanAllocationModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    allocation_id: str
    camp_id: str
    item: Literal["water", "food", "medicine", "blankets"]
    quantity: float = Field(ge=0)
    unit: Literal["person_days", "kits", "pieces"]
    provisional: bool
    tier: Literal["override", "high", "medium", "low"]
    reasons: list[str]
    from_depot_id: str | None = None


class ShortageModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    camp_id: str
    item: Literal["water", "food", "medicine", "blankets"]
    gap: float = Field(ge=0)
    unit: Literal["person_days", "kits", "pieces"]


class PlanModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_id: str
    generated_at: str
    state_version: str
    allocations: list[PlanAllocationModel]
    shortages: list[ShortageModel]
    notes: list[str]


TIER_ORDER = {"override": 0, "high": 1, "medium": 2, "low": 3}
ITEMS = ["water", "food", "medicine", "blankets"]
UNITS = {
    "water": "person_days",
    "food": "person_days",
    "medicine": "kits",
    "blankets": "pieces",
}


def recommend(state: dict) -> dict:
    """Produce recommended aid allocation plan with transparent reasons.

    PURE function:
      - No database queries
      - No system clock calls (uses state["as_of"])
      - No mutation of input state
      - Completely deterministic output
    """
    as_of = state.get("as_of") or to_iso_z(utc_now())
    as_of_dt = parse_time(as_of)
    state_version = state["state_version"]
    plan_id = f"plan-{state_version}"

    camps_in = state.get("camps", [])
    depots_in = state.get("depots", [])
    internal_data = state.get("internal", {})

    # Local working copies
    local_depot_stocks: dict[str, dict[str, float]] = {}
    depot_locations: dict[str, dict[str, float]] = {}
    for d in depots_in:
        d_id = d["depot_id"]
        depot_locations[d_id] = d.get("location", {"lat": 0.0, "lng": 0.0})
        local_depot_stocks[d_id] = {
            item: float(entry.get("quantity", 0.0))
            for item, entry in d.get("stock", {}).items()
        }

    initial_depot_stocks = deepcopy(local_depot_stocks)

    notes: list[str] = [
        "Priority ranks needs; it does not mean full requests are met."
    ]

    # Recompute priority per camp so what-if changes flow through
    camp_evals: list[dict] = []
    unreachable_camps: set[str] = set()

    for c in camps_in:
        cid = c["camp_id"]
        c_internal = internal_data.get(cid, {})
        prio = compute_priority(c, c_internal, as_of_dt)

        # Check reachability from all depots
        camp_reachable_depots: list[str] = []
        camp_warnings: list[str] = []
        for d in depots_in:
            did = d["depot_id"]
            reach_info = reachability.reachable(cid, did, state)
            if reach_info.get("ok") is True:
                camp_reachable_depots.append(did)
            for w in reach_info.get("warnings", []):
                if w not in camp_warnings:
                    camp_warnings.append(w)

        if not camp_reachable_depots:
            unreachable_camps.add(cid)
            warning_text = (
                f": {', '.join(camp_warnings)}" if camp_warnings else ""
            )
            notes.append(
                f"Camp {c.get('name', cid)} is unreachable from all depots{warning_text}."
            )

        camp_evals.append(
            {
                "camp": c,
                "camp_id": cid,
                "tier": prio["tier"],
                "score": prio["score"],
                "prio_reasons": prio["reasons"],
                "internal": c_internal,
                "reachable_depots": camp_reachable_depots,
            }
        )

    # Sort camps: tier order (override > high > medium > low), score descending, camp_id ascending
    camp_evals.sort(
        key=lambda ce: (
            TIER_ORDER.get(ce["tier"], 99),
            -ce["score"],
            ce["camp_id"],
        )
    )

    # Calculate need per camp and item
    needs: dict[str, dict[str, float]] = {}
    for ce in camp_evals:
        cid = ce["camp_id"]
        c = ce["camp"]
        c_internal = ce["internal"]
        c_in_transit = c_internal.get("in_transit", {})
        headcount = c.get("headcount")
        stock = c.get("stock", {})

        c_need: dict[str, float] = {}

        # Water and Food
        if headcount is None or headcount <= 0:
            c_need["water"] = 0.0
            c_need["food"] = 0.0
            notes.append(
                f"Camp {c.get('name', cid)} has unknown headcount: no water or food need calculated."
            )
        else:
            w_stock = float(stock.get("water", {}).get("quantity", 0.0))
            w_trans = float(c_in_transit.get("water", 0.0))
            c_need["water"] = max(
                0.0, float(settings.TARGET_DAYS * headcount - w_stock - w_trans)
            )

            f_stock = float(stock.get("food", {}).get("quantity", 0.0))
            f_trans = float(c_in_transit.get("food", 0.0))
            c_need["food"] = max(
                0.0, float(settings.TARGET_DAYS * headcount - f_stock - f_trans)
            )

        # Medicine and Blankets (from latest requests)
        req_by_item: dict[str, float] = {}
        for r in c.get("requests", []):
            item_name = r.get("item")
            if item_name in ("medicine", "blankets"):
                req_by_item[item_name] = float(r.get("quantity_needed", 0.0))

        m_trans = float(c_in_transit.get("medicine", 0.0))
        c_need["medicine"] = max(
            0.0, req_by_item.get("medicine", 0.0) - m_trans
        )

        b_trans = float(c_in_transit.get("blankets", 0.0))
        c_need["blankets"] = max(
            0.0, req_by_item.get("blankets", 0.0) - b_trans
        )

        needs[cid] = c_need

    remaining_need = deepcopy(needs)

    # Helper: get sorted candidate depots for a camp and item
    def get_candidate_depots(cid: str, item: str, reachable_dids: list[str]) -> list[str]:
        camp_loc = next(
            (c["location"] for c in camps_in if c["camp_id"] == cid),
            {"lat": 0.0, "lng": 0.0},
        )
        cands = [
            did
            for did in reachable_dids
            if local_depot_stocks[did].get(item, 0.0) > 0
        ]

        def sort_key(did: str):
            r_info = reachability.reachable(cid, did, state)
            eta = r_info.get("eta")
            eta_sort = (eta is None, eta if eta is not None else 0.0)
            d_loc = depot_locations.get(did, {"lat": 0.0, "lng": 0.0})
            dist_km = haversine_km(
                camp_loc.get("lat", 0.0),
                camp_loc.get("lng", 0.0),
                d_loc.get("lat", 0.0),
                d_loc.get("lng", 0.0),
            )
            return (eta_sort, dist_km, did)

        cands.sort(key=sort_key)
        return cands

    # Allocation records: (camp_id, item, depot_id) -> list of {phase, qty}
    raw_lines: list[dict] = []

    # Phase 1: Minimum Guarantee (water and food only)
    for ce in camp_evals:
        cid = ce["camp_id"]
        if cid in unreachable_camps:
            continue

        c = ce["camp"]
        headcount = c.get("headcount")
        if headcount is None or headcount <= 0:
            continue

        stock = c.get("stock", {})
        c_trans = ce["internal"].get("in_transit", {})

        for item in ("water", "food"):
            cur_stock = float(stock.get(item, {}).get("quantity", 0.0))
            trans = float(c_trans.get(item, 0.0))
            min_guar = max(
                0.0, float(settings.MIN_GUARANTEE_DAYS * headcount - cur_stock - trans)
            )
            qty_to_give = min(min_guar, remaining_need[cid][item])

            if qty_to_give <= 0:
                continue

            cands = get_candidate_depots(cid, item, ce["reachable_depots"])
            for did in cands:
                avail = local_depot_stocks[did].get(item, 0.0)
                if avail > 0:
                    take = min(qty_to_give, avail)
                    local_depot_stocks[did][item] -= take
                    remaining_need[cid][item] -= take
                    qty_to_give -= take
                    raw_lines.append(
                        {
                            "camp_id": cid,
                            "item": item,
                            "from_depot_id": did,
                            "quantity": take,
                            "phase": "min_guarantee",
                            "ce": ce,
                        }
                    )
                    if qty_to_give <= 0:
                        break

    # Phase 2: Remainder
    for ce in camp_evals:
        cid = ce["camp_id"]
        if cid in unreachable_camps:
            continue

        c = ce["camp"]
        is_uncertain = c.get("status") == "uncertain"

        if is_uncertain:
            notes.append(
                f"Camp {c.get('name', cid)} is uncertain: phase-2 remainder withheld pending verification."
            )
            continue

        for item in ITEMS:
            rem = remaining_need[cid][item]
            if rem <= 0:
                continue

            cands = get_candidate_depots(cid, item, ce["reachable_depots"])
            for did in cands:
                avail = local_depot_stocks[did].get(item, 0.0)
                if avail > 0:
                    take = min(rem, avail)
                    local_depot_stocks[did][item] -= take
                    remaining_need[cid][item] -= take
                    rem -= take
                    raw_lines.append(
                        {
                            "camp_id": cid,
                            "item": item,
                            "from_depot_id": did,
                            "quantity": take,
                            "phase": "remainder",
                            "ce": ce,
                        }
                    )
                    if rem <= 0:
                        break

    # Merge lines with same camp, item, and from_depot_id
    merged: dict[tuple[str, str, str], dict] = {}
    for rl in raw_lines:
        key = (rl["camp_id"], rl["item"], rl["from_depot_id"])
        if key not in merged:
            merged[key] = {
                "camp_id": rl["camp_id"],
                "item": rl["item"],
                "from_depot_id": rl["from_depot_id"],
                "ce": rl["ce"],
                "min_guarantee_qty": 0.0,
                "remainder_qty": 0.0,
            }
        if rl["phase"] == "min_guarantee":
            merged[key]["min_guarantee_qty"] += rl["quantity"]
        else:
            merged[key]["remainder_qty"] += rl["quantity"]

    allocations: list[dict] = []
    for (cid, item, did), m in merged.items():
        tot_qty = m["min_guarantee_qty"] + m["remainder_qty"]
        if tot_qty <= 0:
            continue

        ce = m["ce"]
        c = ce["camp"]
        tier = ce["tier"]
        is_provisional = c.get("status") == "uncertain"

        alloc_id = f"{plan_id}:{cid}:{item}:{did}"
        assert len(alloc_id) <= 64, f"allocation_id {alloc_id} exceeds 64 chars"

        # Build plain-language reasons
        reasons: list[str] = []
        prio_first = (
            ce["prio_reasons"][0]
            if ce["prio_reasons"]
            else f"Priority tier: {tier}"
        )
        reasons.append(f"Tier: {tier} ({prio_first})")

        unit = UNITS[item]
        if m["min_guarantee_qty"] > 0:
            reasons.append(
                f"Minimum guarantee: tops {item} up to 1 day of supply ({m['min_guarantee_qty']:.0f} {unit})"
            )

        if m["remainder_qty"] > 0:
            reasons.append(
                f"Remainder: allocates {m['remainder_qty']:.0f} {unit} towards target supply"
            )

        if item == "water":
            total_litres = int(tot_qty * settings.WATER_LITRES_PER_PERSON_DAY)
            reasons.append(
                f"Water volume: approx {total_litres:,} L ({settings.WATER_LITRES_PER_PERSON_DAY} L/person/day)"
            )

        if is_provisional:
            open_task_id = c.get("open_task_id")
            if open_task_id:
                reasons.append(
                    f"Provisional: no recent report; verification task {open_task_id} is open"
                )
            else:
                reasons.append(
                    "Provisional: no recent report; verification pending"
                )

        allocations.append(
            {
                "allocation_id": alloc_id,
                "camp_id": cid,
                "item": item,
                "quantity": round(tot_qty, 2),
                "unit": unit,
                "provisional": is_provisional,
                "tier": tier,
                "reasons": reasons,
                "from_depot_id": did,
            }
        )

    # Sort allocations: tier order, camp order, item order, depot order
    allocations.sort(
        key=lambda a: (
            TIER_ORDER.get(a["tier"], 99),
            a["camp_id"],
            ITEMS.index(a["item"]),
            a["from_depot_id"] or "",
        )
    )

    # Build shortages (unmet need after allocation per camp and item)
    shortages: list[dict] = []
    for ce in camp_evals:
        cid = ce["camp_id"]
        for item in ITEMS:
            gap = remaining_need[cid].get(item, 0.0)
            if gap > 0:
                shortages.append(
                    {
                        "camp_id": cid,
                        "item": item,
                        "gap": round(gap, 2),
                        "unit": UNITS[item],
                    }
                )

    # Note any depots that ran out of stock
    for did, orig_stock in initial_depot_stocks.items():
        for item, orig_qty in orig_stock.items():
            if orig_qty > 0 and local_depot_stocks[did].get(item, 0.0) == 0:
                notes.append(f"Depot {did} ran out of {item}.")

    plan_dict = {
        "plan_id": plan_id,
        "generated_at": as_of,
        "state_version": state_version,
        "allocations": allocations,
        "shortages": shortages,
        "notes": notes,
    }

    # Validate output with strict Pydantic model (extra fields forbidden)
    PlanModel(**plan_dict)

    return plan_dict


# ==============================================================================
# Subject Checkers (Task 5)
# ==============================================================================


def check_plan_exists(session, event: dict) -> bool:
    """Verify that the referenced plan exists in the plans table."""
    from app.events.store import PlanModel as SqlPlanModel

    subject = event.get("subject")
    return (
        session.query(SqlPlanModel).filter_by(plan_id=subject).first()
        is not None
    )


def check_delivery_allocation_exists(session, event: dict) -> bool:
    """Verify that an assigned delivery_update event for this allocation exists."""
    from app.events.store import EventModel

    subject = event.get("subject")
    events = (
        session.query(EventModel)
        .filter(
            EventModel.type == "delivery_update",
            EventModel.subject == subject,
        )
        .all()
    )
    for ev in events:
        p = json.loads(ev.payload_json or "{}")
        if p.get("status") == "assigned":
            return True
    return False


register_subject_checker("decision", check_plan_exists)
register_subject_checker("delivery_update", check_delivery_allocation_exists)
