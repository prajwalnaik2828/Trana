"""Pure camp state projection engine.
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
from typing import Any, Callable

from app.events.models import observation_time, parse_time, to_iso_z
from app.priority.engine import compute_priority
from app.trust.confidence import band_for, compute_confidences
from app.trust.silence import is_silent, silence_reference_time

# Non-pure state decorators registry
STATE_DECORATORS: list[Callable] = []


def register_state_decorator(fn: Callable):
    """Register a state decorator function (session, state) -> state."""
    STATE_DECORATORS.append(fn)


def _plan_inputs(camps: list[dict], depots: list[dict], roads: list[dict]) -> dict:
    """Extract plan-relevant inputs per N5.

    Never include confidence numbers, scores, timestamps, or open_task_id.
    """
    plan_camps = []
    for c in camps:
        stock_quantities = {
            item: entry["quantity"]
            for item, entry in sorted(c.get("stock", {}).items())
        }
        reqs = [
            {
                "item": r["item"],
                "quantity_needed": r["quantity_needed"],
                "urgency": r["urgency"],
                "medical_flag": r["medical_flag"],
            }
            for r in sorted(c.get("requests", []), key=lambda x: x["item"])
        ]
        plan_camps.append(
            {
                "camp_id": c["camp_id"],
                "headcount": c.get("headcount"),
                "vulnerable_counts": c.get("vulnerable_counts") or {},
                "access_difficulty": c.get("access_difficulty", 0.0),
                "stock": stock_quantities,
                "requests": reqs,
                "status_band": c.get("status"),
                "silent": c.get("silent", False),
                "priority_tier": c.get("priority", {}).get("tier", "low"),
                "in_transit": 0,  # placeholder per N5
            }
        )

    plan_depots = []
    for d in depots:
        stock_quantities = {
            item: entry["quantity"]
            for item, entry in sorted(d.get("stock", {}).items())
        }
        plan_depots.append(
            {
                "depot_id": d["depot_id"],
                "stock": stock_quantities,
            }
        )

    plan_roads = []
    for r in roads:
        plan_roads.append(
            {
                "road_id": r["road_id"],
                "status": r.get("status"),
                "band": r.get("band"),
            }
        )

    return {
        "camps": sorted(plan_camps, key=lambda x: x["camp_id"]),
        "depots": sorted(plan_depots, key=lambda x: x["depot_id"]),
        "roads": sorted(plan_roads, key=lambda x: x["road_id"]),
    }


def camp_state(events: list[dict], now: datetime | None = None) -> dict:
    """Derive current camp, depot, and road state from append-only events.

    Pure function: no database calls, no clock (unless now is None, in which case
    the latest server_time/device_time in events is used), no mutation of input.
    """
    # Defensive copy to ensure zero mutation
    events_list = [dict(e) for e in events]
    # Sort ordered by seq (list order if seq is missing)
    sorted_events = sorted(
        events_list,
        key=lambda e: (e.get("seq") is None, e.get("seq", 0)),
    )

    # Determine reference time 'now' if not provided (TODO(decision) D12)
    if now is None:
        latest_t: datetime | None = None
        for ev in sorted_events:
            t_str = ev.get("server_time") or ev.get("device_time")
            if t_str:
                try:
                    dt = parse_time(t_str)
                    if latest_t is None or dt > latest_t:
                        latest_t = dt
                except Exception:
                    pass
        now = latest_t if latest_t is not None else datetime.now(timezone.utc)

    # Compute confidences for all facts in the event stream
    confidences = compute_confidences(sorted_events, now)

    # 1. Sites: first site_registered per subject defines camp or depot
    camps_meta: dict[str, dict] = {}
    depots_meta: dict[str, dict] = {}

    for ev in sorted_events:
        if ev.get("type") == "site_registered":
            subject = ev.get("subject")
            if not subject or subject in camps_meta or subject in depots_meta:
                continue  # Later ones are ignored: TODO(decision)
            payload = ev.get("payload", {})
            kind = payload.get("kind")
            if kind == "camp":
                camps_meta[subject] = {
                    "camp_id": subject,
                    "name": payload.get("name", subject),
                    "location": payload.get("location"),
                    "access_difficulty": float(
                        payload.get("access_difficulty", 0.0)
                    ),
                    "capacity": payload.get("capacity"),
                    "registered_at": observation_time(ev),
                }
            elif kind == "depot":
                depots_meta[subject] = {
                    "depot_id": subject,
                    "name": payload.get("name", subject),
                    "location": payload.get("location"),
                }

    # 2. Track facts per camp and depot
    camp_statuses: dict[str, tuple[datetime, dict]] = {}
    camp_stocks: dict[str, dict[str, tuple[datetime, dict]]] = {}
    camp_requests: dict[str, dict[str, tuple[datetime, dict]]] = {}
    camp_deliveries: dict[str, datetime] = {}

    depot_stocks: dict[str, dict[str, tuple[datetime, dict]]] = {}
    road_statuses: dict[str, tuple[datetime, dict]] = {}

    for ev in sorted_events:
        ev_type = ev.get("type")
        subject = ev.get("subject")
        payload = ev.get("payload", {})

        if ev_type == "camp_status":
            if subject in camps_meta:
                obs = observation_time(ev)
                prev = camp_statuses.get(subject)
                if prev is None or obs >= prev[0]:
                    camp_statuses[subject] = (obs, ev)

        elif ev_type == "stock_report":
            item = payload.get("item")
            if item:
                obs = observation_time(ev)
                if subject in camps_meta:
                    stocks = camp_stocks.setdefault(subject, {})
                    prev = stocks.get(item)
                    if prev is None or obs >= prev[0]:
                        stocks[item] = (obs, ev)
                elif subject in depots_meta:
                    stocks = depot_stocks.setdefault(subject, {})
                    prev = stocks.get(item)
                    if prev is None or obs >= prev[0]:
                        stocks[item] = (obs, ev)

        elif ev_type == "shortage_request":
            if subject in camps_meta:
                item = payload.get("item")
                if item:
                    obs = observation_time(ev)
                    reqs = camp_requests.setdefault(subject, {})
                    prev = reqs.get(item)
                    if prev is None or obs >= prev[0]:
                        reqs[item] = (obs, ev)

        elif ev_type == "delivery_update":
            c_id = payload.get("camp_id")
            if c_id in camps_meta and payload.get("status") == "delivered":
                obs = observation_time(ev)
                prev_deliv = camp_deliveries.get(c_id)
                if prev_deliv is None or obs >= prev_deliv:
                    camp_deliveries[c_id] = obs

        elif ev_type == "road_status":
            road_id = payload.get("road_id") or subject
            if road_id:
                obs = observation_time(ev)
                prev = road_statuses.get(road_id)
                if prev is None or obs >= prev[0]:
                    road_statuses[road_id] = (obs, ev)

    # 3. Assemble CampState
    camps_list = []
    internal: dict[str, dict] = {}

    for camp_id, meta in camps_meta.items():
        # camp_status fact
        status_info = camp_statuses.get(camp_id)
        if status_info:
            _, status_ev = status_info
            p = status_ev.get("payload", {})
            headcount = p.get("headcount")
            capacity = p.get("capacity", meta.get("capacity"))
            vulnerable_counts = p.get("vulnerable_counts", {})
        else:
            headcount = None
            capacity = meta.get("capacity")
            vulnerable_counts = None

        # stock entries
        stock_dict: dict[str, dict] = {}
        items_stock = camp_stocks.get(camp_id, {})
        for item, (obs, ev) in items_stock.items():
            qty = ev.get("payload", {}).get("quantity", 0)
            unit = ev.get("payload", {}).get("unit", "")
            if item in ("water", "food") and headcount is not None and headcount > 0:
                days_left = round(qty / headcount, 2)
            else:
                days_left = None
            stock_dict[item] = {
                "quantity": qty,
                "unit": unit,
                "days_left": days_left,
                "as_of": to_iso_z(obs),
            }

        # requests list
        requests_list = []
        items_req = camp_requests.get(camp_id, {})
        for item, (obs, ev) in items_req.items():
            p = ev.get("payload", {})
            requests_list.append(
                {
                    "item": item,
                    "quantity_needed": p.get("quantity_needed", 0),
                    "urgency": p.get("urgency", "low"),
                    "medical_flag": bool(p.get("medical_flag", False)),
                    "reported_at": to_iso_z(obs),
                }
            )
        requests_list.sort(key=lambda x: x["item"])

        # Confidence: highest among camp's latest active facts (D3), 0.0 if none
        active_confs: list[float] = []
        obs_times: list[datetime] = []
        fact_times: dict[str, str] = {}
        request_confidence: dict[str, float] = {}

        if status_info:
            obs, ev = status_info
            obs_times.append(obs)
            fact_times["camp_status"] = to_iso_z(obs)
            cf = confidences.get(("camp_status", camp_id))
            if cf:
                active_confs.append(cf["confidence"])

        for item, (obs, ev) in items_stock.items():
            obs_times.append(obs)
            fact_times[f"stock_{item}"] = to_iso_z(obs)
            cf = confidences.get(("stock_report", camp_id, item))
            if cf:
                active_confs.append(cf["confidence"])

        for item, (obs, ev) in items_req.items():
            obs_times.append(obs)
            fact_times[f"request_{item}"] = to_iso_z(obs)
            cf = confidences.get(("shortage_request", camp_id, item))
            if cf:
                active_confs.append(cf["confidence"])
                request_confidence[item] = round(cf["confidence"], 3)

        if active_confs:
            camp_conf = max(active_confs)
            last_rep = to_iso_z(max(obs_times))
        else:
            camp_conf = 0.0
            last_rep = None

        status_band = band_for(camp_conf)

        # Verification reports for this camp
        vr_events_for_camp = [
            ev
            for ev in sorted_events
            if ev.get("type") == "verification_report"
            and (
                ev.get("subject") == camp_id
                or ev.get("payload", {}).get("camp_id") == camp_id
            )
        ]

        # Silence check (Phase 6):
        # Report-bearing events: camp_status, stock_report, shortage_request, verification_report
        report_obs_times = list(obs_times)
        for vr in vr_events_for_camp:
            report_obs_times.append(observation_time(vr))

        camp_facts_last_report = max(report_obs_times) if report_obs_times else None
        reg_time = meta.get("registered_at", now)
        ref_time = silence_reference_time(camp_facts_last_report, reg_time)
        silent = is_silent(ref_time, now)

        if silent:
            status_band = "uncertain"

        # Unreachable rule (Task 5):
        # if the camp's latest verification_report has outcome "unreachable"
        # and no later camp-originated fact exists (a non-verification event about the camp with observation time later than that report and verified_by null),
        # force the camp status to "uncertain" regardless of confidence.
        if vr_events_for_camp:
            latest_vr = max(vr_events_for_camp, key=observation_time)
            if latest_vr.get("payload", {}).get("outcome") == "unreachable":
                unreach_time = observation_time(latest_vr)
                has_later_camp_fact = any(
                    ev.get("subject") == camp_id
                    and ev.get("type") in ("camp_status", "stock_report", "shortage_request")
                    and ev.get("verified_by") is None
                    and observation_time(ev) > unreach_time
                    for ev in sorted_events
                )
                if not has_later_camp_fact:
                    status_band = "uncertain"

        flags: list[str] = []
        if silent:
            flags.append("silent")
        if status_band == "uncertain":
            flags.append("provisional")

        camp_obj = {
            "camp_id": camp_id,
            "name": meta["name"],
            "location": meta["location"],
            "access_difficulty": meta["access_difficulty"],
            "headcount": headcount,
            "capacity": capacity,
            "vulnerable_counts": vulnerable_counts,
            "stock": stock_dict,
            "requests": requests_list,
            "status": status_band,
            "confidence": round(camp_conf, 3),
            "last_report_at": last_rep,
            "silent": silent,
            "flags": flags,
            "open_task_id": None,
            "priority": {
                "tier": "low",
                "score": 0,
                "reasons": [],
            },
        }

        internal[camp_id] = {
            "last_delivery_at": (
                to_iso_z(camp_deliveries[camp_id])
                if camp_id in camp_deliveries
                else None
            ),
            "request_confidence": request_confidence,
            "fact_times": fact_times,
        }

        camp_obj["priority"] = compute_priority(camp_obj, internal[camp_id], now)
        camps_list.append(camp_obj)

    camps_list.sort(key=lambda c: c["camp_id"])

    # 4. Assemble DepotState
    depots_list = []
    for depot_id, meta in depots_meta.items():
        depot_stock_dict: dict[str, dict] = {}
        for item, (obs, ev) in depot_stocks.get(depot_id, {}).items():
            qty = ev.get("payload", {}).get("quantity", 0)
            unit = ev.get("payload", {}).get("unit", "")
            depot_stock_dict[item] = {
                "quantity": qty,
                "unit": unit,
                "days_left": None,
                "as_of": to_iso_z(obs),
            }
        depots_list.append(
            {
                "depot_id": depot_id,
                "name": meta["name"],
                "location": meta["location"],
                "stock": depot_stock_dict,
            }
        )
    depots_list.sort(key=lambda d: d["depot_id"])

    # 5. Assemble RoadState
    roads_list = []
    for road_id, (obs, ev) in road_statuses.items():
        raw_status = ev.get("payload", {}).get("status", "unknown")
        road_fact = confidences.get(("road_status", road_id))
        if road_fact:
            conf = road_fact["confidence"]
            band = road_fact["band"]
        else:
            conf = 0.0
            band = "uncertain"

        warnings = []
        if band == "uncertain":
            reported_status = "unknown"
            warnings.append(f"No fresh data: status unknown (last report: {raw_status})")
        else:
            reported_status = raw_status
            if band == "unconfirmed" and raw_status in ("blocked", "flooded"):
                warnings.append(f"Closure not confirmed (confidence {round(conf, 3)})")

        roads_list.append(
            {
                "road_id": road_id,
                "status": reported_status,
                "confidence": round(conf, 3),
                "band": band,
                "last_report_at": to_iso_z(obs),
                "warnings": warnings,
            }
        )
    roads_list.sort(key=lambda r: r["road_id"])

    # 6. Compute state_version
    canonical_json = json.dumps(
        _plan_inputs(camps_list, depots_list, roads_list),
        sort_keys=True,
        separators=(",", ":"),
    )
    state_version = hashlib.sha1(canonical_json.encode("utf-8")).hexdigest()[:12]

    res = {
        "camps": camps_list,
        "depots": depots_list,
        "roads": roads_list,
        "state_version": state_version,
    }
    if camps_list or depots_list or roads_list:
        res["internal"] = internal

    return res


def public_view(state: dict) -> dict:
    """Return public view of state, stripping internal working data."""
    view = dict(state)
    view.pop("internal", None)
    return view


def load_state(session, now: datetime | None = None) -> dict:
    """Non-pure companion: load all events from session and apply state decorators."""
    from app.events.store import all_events

    events = all_events(session)
    state = camp_state(events, now=now)
    for decorator in STATE_DECORATORS:
        state = decorator(session, state)
    return state
