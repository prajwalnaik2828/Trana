"""Confidence scoring, freshness, corroboration, and verification outcomes.
Owner: Person A.
"""

from datetime import datetime
import json
from typing import Any
import uuid

from app import settings
from app.events.models import age_minutes, observation_time, to_iso_z
from app.events.store import register_post_ingest

# Fixed UUID namespace constant for derived events
TRANA_DERIVED_NAMESPACE = uuid.UUID("3d4e5f6a-7b8c-4d0e-9f1a-2b3c4d5e6f7a")


def source_trust(event: dict) -> float:
    """Return trust score based on source and verification status.

    1.0 if verified_by is not null or type is verification_report,
    otherwise settings.SOURCE_TRUST[source], 0.0 if not listed (TODO(decision) D13).
    """
    if event.get("verified_by") is not None or event.get("type") == "verification_report":
        return 1.0

    src = event.get("source")
    return float(settings.SOURCE_TRUST.get(src, 0.0))


def half_life(type: str) -> float:
    """Return freshness half-life in scenario minutes for event type."""
    return float(settings.FRESHNESS_HALF_LIFE_MIN.get(type, 0))


def freshness(type: str, age_min: float) -> float:
    """Calculate freshness decay factor. 0.5 ** (age / half_life)."""
    hl = half_life(type)
    if hl <= 0:
        return 0.0
    return 0.5 ** (age_min / hl)


def band_for(confidence: float) -> str:
    """Map confidence score to band name: confirmed, unconfirmed, or uncertain."""
    if confidence >= settings.BAND_CONFIRMED_MIN:
        return "confirmed"
    if confidence >= settings.BAND_UNCONFIRMED_MIN:
        return "unconfirmed"
    return "uncertain"


def fact_confidence_basic(event: dict, now: datetime) -> float:
    """Basic fact confidence = min(CONFIDENCE_MAX, source_trust * freshness)."""
    st = source_trust(event)
    obs = observation_time(event)
    age_m = age_minutes(now, obs)
    fr = freshness(event.get("type", ""), age_m)
    return min(float(settings.CONFIDENCE_MAX), st * fr)


class ConfidenceDict(dict):
    """Dictionary mapping fact keys to per-fact confidence results."""

    def __getitem__(self, item: Any) -> Any:
        if item in self:
            return super().__getitem__(item)
        if isinstance(item, str):
            item = (item,)
        for k, v in self.items():
            if k == item:
                return v
            if isinstance(k, tuple):
                flat_k = (k[0], *k[1]) if len(k) == 2 and isinstance(k[1], tuple) else k
                if item == flat_k or (len(k) >= 2 and item == k[1]) or k[1:] == item:
                    return v
        raise KeyError(item)

    def get(self, item: Any, default: Any = None) -> Any:
        try:
            return self[item]
        except KeyError:
            return default


def _extract_fact_key(event: dict) -> tuple | None:
    """Extract standard (type, key_tuple) from an event."""
    t = event.get("type")
    subj = event.get("subject")
    p = event.get("payload", {})
    if not isinstance(p, dict):
        p = {}

    if t == "camp_status":
        return (t, (subj,))
    elif t == "stock_report":
        return (t, (subj, p.get("item")))
    elif t == "shortage_request":
        return (t, (subj, p.get("item")))
    elif t == "road_status":
        return (t, (subj,))
    elif t == "water_level":
        return (t, (subj,))
    elif t == "landslide_risk":
        return (t, (subj,))
    return None


def compute_confidences(events: list[dict], now: datetime) -> ConfidenceDict:
    """Compute per-fact confidences with corroboration, conflicts, and verification refresh.

    PURE function: does not access database, does not mutate events.
    """
    results = ConfidenceDict()
    conflicted_camps: set[str] = set()

    # 1. Identify camps and confirmed verification reports
    camps: set[str] = set()
    confirmed_reports: dict[str, datetime] = {}

    for ev in events:
        t = ev.get("type")
        subj = ev.get("subject")
        p = ev.get("payload", {})
        if not isinstance(p, dict):
            p = {}

        if t == "site_registered" and p.get("kind") == "camp":
            if subj:
                camps.add(subj)
        elif t in ("camp_status", "shortage_request"):
            if subj:
                camps.add(subj)
        elif t == "verification_report":
            c_id = p.get("camp_id") or subj
            if c_id:
                camps.add(c_id)
                if p.get("outcome") == "confirmed":
                    obs = observation_time(ev)
                    if c_id not in confirmed_reports or obs > confirmed_reports[c_id]:
                        confirmed_reports[c_id] = obs

    # 2. Group candidate fact events
    fact_groups: dict[tuple[str, tuple], list[dict]] = {}
    for ev in events:
        extracted = _extract_fact_key(ev)
        if extracted is not None:
            fact_groups.setdefault(extracted, []).append(ev)

    # 3. Process each fact group
    for (ev_type, key), group in fact_groups.items():
        if not group:
            continue

        # Sort group by observation_time ascending, breaking ties with seq / index
        # The latest event is the primary fact
        sorted_events = sorted(
            group,
            key=lambda e: (observation_time(e), e.get("seq", 0)),
        )
        fact_ev = sorted_events[-1]
        fact_obs = observation_time(fact_ev)
        fact_author = fact_ev.get("author_id")

        # Effective time: camp-scoped facts refreshed by confirmed verification report
        is_camp_scoped = False
        camp_id = None
        if ev_type in ("camp_status", "shortage_request"):
            is_camp_scoped = True
            camp_id = key[0]
        elif ev_type == "stock_report" and key[0] in camps:
            is_camp_scoped = True
            camp_id = key[0]

        if is_camp_scoped and camp_id in confirmed_reports:
            eff_time = max(fact_obs, confirmed_reports[camp_id])
        else:
            eff_time = fact_obs

        # Freshness and source trust
        age_m = age_minutes(now, eff_time)
        fr = freshness(ev_type, age_m)
        st = source_trust(fact_ev)

        # Corroboration from other authors on the same key within one half-life
        hl = half_life(ev_type)
        other_candidates_by_author: dict[str, dict] = {}

        for other_ev in group:
            other_author = other_ev.get("author_id")
            if other_author == fact_author:
                continue

            other_obs = observation_time(other_ev)
            diff_m = abs((fact_obs - other_obs).total_seconds()) / float(
                settings.SCENARIO_MINUTE_SECONDS
            )
            if diff_m <= hl:
                # Keep latest event per other author
                if (
                    other_author not in other_candidates_by_author
                    or other_obs > observation_time(other_candidates_by_author[other_author])
                ):
                    other_candidates_by_author[other_author] = other_ev

        agreed = False
        conflicted = False

        # Confirmed verification report counts as one agreeing independent source and resolves conflict
        if is_camp_scoped and camp_id in confirmed_reports:
            agreed = True
            conflicted = False

        # Check other candidate events
        p1 = fact_ev.get("payload", {})
        if not isinstance(p1, dict):
            p1 = {}

        for other_ev in other_candidates_by_author.values():
            p2 = other_ev.get("payload", {})
            if not isinstance(p2, dict):
                p2 = {}

            if ev_type == "camp_status":
                h1 = p1.get("headcount")
                h2 = p2.get("headcount")
                if h1 is not None and h2 is not None:
                    denom = max(abs(h1), abs(h2))
                    rel_diff = abs(h1 - h2) / denom if denom > 0 else 0.0
                    if rel_diff <= settings.AGREEMENT_TOLERANCE:
                        agreed = True
                    else:
                        conflicted = True

            elif ev_type == "stock_report":
                q1 = p1.get("quantity")
                q2 = p2.get("quantity")
                if q1 is not None and q2 is not None:
                    denom = max(abs(q1), abs(q2))
                    rel_diff = abs(q1 - q2) / denom if denom > 0 else 0.0
                    if rel_diff <= settings.AGREEMENT_TOLERANCE:
                        agreed = True
                    else:
                        conflicted = True

            elif ev_type == "shortage_request":
                m1 = bool(p1.get("medical_flag", False))
                m2 = bool(p2.get("medical_flag", False))
                if m1 != m2:
                    conflicted = True
                else:
                    q1 = p1.get("quantity_needed")
                    q2 = p2.get("quantity_needed")
                    if q1 is not None and q2 is not None:
                        denom = max(abs(q1), abs(q2))
                        rel_diff = abs(q1 - q2) / denom if denom > 0 else 0.0
                        if rel_diff <= settings.AGREEMENT_TOLERANCE:
                            agreed = True
                        else:
                            conflicted = True

            elif ev_type == "road_status":
                s1 = p1.get("status")
                s2 = p2.get("status")
                if s1 == "unknown" or s2 == "unknown":
                    pass  # neutral
                else:
                    closed_set = {"blocked", "flooded"}
                    c1 = s1 in closed_set
                    c2 = s2 in closed_set
                    if c1 == c2:
                        agreed = True
                    else:
                        conflicted = True

            elif ev_type == "water_level":
                levels = ["ankle", "knee", "waist", "chest", "above_chest"]
                l1 = p1.get("level")
                l2 = p2.get("level")
                if l1 in levels and l2 in levels:
                    diff = abs(levels.index(l1) - levels.index(l2))
                    if diff <= settings.ORDINAL_AGREE_STEPS:
                        agreed = True
                    else:
                        conflicted = True

            elif ev_type == "landslide_risk":
                risks = ["low", "medium", "high"]
                r1 = p1.get("risk")
                r2 = p2.get("risk")
                if r1 in risks and r2 in risks:
                    diff = abs(risks.index(r1) - risks.index(r2))
                    if diff <= settings.ORDINAL_AGREE_STEPS:
                        agreed = True
                    else:
                        conflicted = True

        # Confirmed verification report resolves any author conflicts
        if is_camp_scoped and camp_id in confirmed_reports:
            conflicted = False

        # Conflict wins, no agree multiplier
        if conflicted:
            corroboration = float(settings.CORROBORATION_CONFLICT_MULTIPLIER)
        elif agreed:
            corroboration = float(settings.CORROBORATION_AGREE_MULTIPLIER)
        else:
            corroboration = 1.0

        confidence = min(
            float(settings.CONFIDENCE_MAX),
            st * fr * corroboration,
        )
        band = band_for(confidence)

        res_item = {
            "event": fact_ev,
            "key": key,
            "type": ev_type,
            "confidence": confidence,
            "band": band,
            "trust": st,
            "freshness": fr,
            "corroboration": corroboration,
            "agreed": agreed,
            "conflicted": conflicted,
            "effective_time": to_iso_z(eff_time),
        }
        if conflicted and is_camp_scoped and camp_id:
            conflicted_camps.add(camp_id)

        results[(ev_type, *key)] = res_item
        if key not in results:
            results[key] = res_item

    results.conflicted_camps = conflicted_camps
    return results


def find_conflicted_camps(
    confidences: ConfidenceDict | dict,
    camps: set[str] | list[str] | None = None,
) -> set[str]:
    """Expose the set of camps with a conflicted latest fact."""
    if hasattr(confidences, "conflicted_camps"):
        c_set = set(confidences.conflicted_camps)
        if camps is not None:
            return c_set.intersection(camps)
        return c_set

    conflicted: set[str] = set()
    for k, item in confidences.items():
        if not isinstance(item, dict) or not item.get("conflicted"):
            continue
        ev_type = item.get("type")
        key = item.get("key")
        if not key:
            continue
        camp_id = key[0]
        if camps is not None and camp_id not in camps:
            continue
        if ev_type in ("camp_status", "shortage_request"):
            conflicted.add(camp_id)
        elif ev_type == "stock_report":
            if camps is None or camp_id in camps:
                conflicted.add(camp_id)
    return conflicted


def derive_events_from_verification(
    event: dict, known_headcount: int | None = None
) -> list[dict]:
    """Derive replacement camp_status and stock_report events from a verification report.

    PURE function: only creates events when outcome is 'differs'.
    """
    if event.get("type") != "verification_report":
        return []

    payload = event.get("payload", {})
    if not isinstance(payload, dict) or payload.get("outcome") != "differs":
        return []

    observed = payload.get("observed")
    if not observed or not isinstance(observed, dict):
        return []

    camp_id = payload.get("camp_id") or event.get("subject")
    author_id = event.get("author_id")
    device_time = event.get("device_time")
    report_id = event.get("id")

    derived: list[dict] = []

    # (a) camp_status
    headcount = observed.get("headcount")
    vulnerable_counts = observed.get("vulnerable_counts")

    cs_payload = None
    if headcount is not None:
        cs_payload = {"headcount": headcount}
        if vulnerable_counts is not None:
            cs_payload["vulnerable_counts"] = vulnerable_counts
    elif vulnerable_counts is not None and known_headcount is not None:
        cs_payload = {"headcount": known_headcount, "vulnerable_counts": vulnerable_counts}

    if cs_payload is not None:
        ev_id = str(uuid.uuid5(TRANA_DERIVED_NAMESPACE, f"{report_id}:camp_status"))
        derived.append(
            {
                "id": ev_id,
                "type": "camp_status",
                "subject": camp_id,
                "payload": cs_payload,
                "severity": "info",
                "source": "volunteer",
                "author_id": author_id,
                "verified_by": author_id,  # TODO(decision) D13: trust 1.0
                "device_time": device_time,
                "schema_version": "1",
            }
        )

    # (b) stock_report
    observed_stock = observed.get("stock", {})
    unit_map = {
        "water": "person_days",
        "food": "person_days",
        "medicine": "kits",
        "blankets": "pieces",
    }
    for item, qty in sorted(observed_stock.items()):
        unit = unit_map.get(item, "person_days")
        ev_id = str(uuid.uuid5(TRANA_DERIVED_NAMESPACE, f"{report_id}:stock_report:{item}"))
        derived.append(
            {
                "id": ev_id,
                "type": "stock_report",
                "subject": camp_id,
                "payload": {
                    "item": item,
                    "quantity": qty,
                    "unit": unit,
                },
                "severity": "info",
                "source": "volunteer",
                "author_id": author_id,
                "verified_by": author_id,  # TODO(decision) D13: trust 1.0
                "device_time": device_time,
                "schema_version": "1",
            }
        )

    return derived


def on_verification_report_post_ingest(session: Any, event_out: dict, ctx: dict):
    """Post-ingest hook: when verification_report with differs is stored, ingest derived events."""
    if event_out.get("type") != "verification_report":
        return
    payload = event_out.get("payload", {})
    if not isinstance(payload, dict) or payload.get("outcome") != "differs":
        return

    observed = payload.get("observed", {})
    known_hc = None
    if observed.get("headcount") is None and observed.get("vulnerable_counts") is not None:
        camp_id = event_out.get("subject")
        from app.events.store import EventModel

        latest_cs = (
            session.query(EventModel)
            .filter_by(type="camp_status", subject=camp_id)
            .order_by(EventModel.seq.desc())
            .first()
        )
        if latest_cs and latest_cs.payload_json:
            try:
                p = json.loads(latest_cs.payload_json)
                known_hc = p.get("headcount")
            except Exception:
                pass

    derived = derive_events_from_verification(event_out, known_headcount=known_hc)
    from app.events.store import ingest_event

    for dev in derived:
        ingest_event(session, dev, trusted=True)


# Register hook at module import
register_post_ingest(on_verification_report_post_ingest)
