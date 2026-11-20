"""Rule-based duplicate report detection.
Owner: Person A.
"""

from datetime import datetime
from typing import Any

from app import settings
from app.events.models import observation_time


def find_possible_duplicates(
    events: list[dict],
    now: datetime | None = None,
) -> set[str]:
    """Find camp IDs that have duplicate reports within the expected report interval.

    PURE function:
      - Rule: for the fact types camp_status, stock_report and shortage_request,
        two or more distinct events with the same type, subject and key (stock and
        shortage: item) AND identical payload, whose observation times are within
        settings.EXPECTED_REPORT_INTERVAL_MIN scenario minutes of each other, mark
        that camp (use the stock_report subject when it is a camp).
      - Verification-derived events (verified_by not null) are ignored by this rule.
      - Duplicates only set flags; they must not change confidence, priority or
        allocation in any way.
    """
    # 1. Identify camps from site_registered, camp_status, shortage_request
    camps: set[str] = set()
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

    # 2. Filter candidate events and group by (type, subject, item_key)
    # Group key: (type, subject, item_or_empty)
    fact_groups: dict[tuple[str, str, Any], list[dict]] = {}

    for ev in events:
        # Ignore verification-derived events
        if ev.get("verified_by") is not None:
            continue
        t = ev.get("type")
        if t not in ("camp_status", "stock_report", "shortage_request"):
            continue

        subj = ev.get("subject")
        if not subj:
            continue

        p = ev.get("payload", {})
        if not isinstance(p, dict):
            p = {}

        if t == "camp_status":
            group_key = (t, subj, None)
        elif t == "stock_report":
            # Only consider when subject is a camp
            if subj not in camps:
                continue
            group_key = (t, subj, p.get("item"))
        elif t == "shortage_request":
            group_key = (t, subj, p.get("item"))
        else:
            continue

        fact_groups.setdefault(group_key, []).append(ev)

    # 3. Check for duplicates within each group
    duplicate_camps: set[str] = set()
    scenario_min_sec = float(settings.SCENARIO_MINUTE_SECONDS)
    window_min = float(settings.EXPECTED_REPORT_INTERVAL_MIN)

    for (t, subj, _item), group in fact_groups.items():
        if len(group) < 2:
            continue

        n = len(group)
        is_dup_group = False
        for i in range(n):
            ev1 = group[i]
            p1 = ev1.get("payload", {})
            obs1 = observation_time(ev1)
            id1 = ev1.get("id")

            for j in range(i + 1, n):
                ev2 = group[j]
                id2 = ev2.get("id")
                if id1 and id2 and id1 == id2:
                    continue  # Same event

                p2 = ev2.get("payload", {})
                if p1 == p2:
                    obs2 = observation_time(ev2)
                    diff_m = abs((obs1 - obs2).total_seconds()) / scenario_min_sec
                    if diff_m <= window_min:
                        is_dup_group = True
                        break
            if is_dup_group:
                break

        if is_dup_group:
            duplicate_camps.add(subj)

    return duplicate_camps
