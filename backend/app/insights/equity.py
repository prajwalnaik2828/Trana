"""Equity metrics calculation module.
Owner: Person C (Command).

Calculates four core equity metrics comparing TRANA allocations with
the request-count baseline allocation:
1. min_guarantee_coverage
2. worst_days_of_supply
3. need_ratio_min
4. need_ratio_spread
"""

from typing import Any, Dict, Optional
from app import settings


def equity_metrics(
    state: Dict[str, Any],
    plan: Dict[str, Any],
    cfg: Optional[Any] = None,
) -> Dict[str, float]:
    """Calculate the four equity metrics for a given allocation plan.

    TODO(decision): Default scope evaluates drinking water only in person_days.

    Args:
        state: Current state dictionary with 'camps' and 'depots'.
        plan: Allocation plan dictionary with 'allocations'.
        cfg: Configuration module, defaults to app.settings.

    Returns:
        Dict with exactly the keys:
        - min_guarantee_coverage (float)
        - worst_days_of_supply (float)
        - need_ratio_min (float)
        - need_ratio_spread (float)
    """
    config = cfg if cfg is not None else settings

    target_days = config.TARGET_DAYS
    min_guarantee_days = config.MIN_GUARANTEE_DAYS
    daily_need_per_person_day = getattr(config, "WATER_DAILY_NEED_PERSON_DAYS", 1)

    camps = state.get("camps", [])
    allocations = plan.get("allocations", [])

    # Map allocations of water per camp
    water_alloc_by_camp = {}
    for alloc in allocations:
        if alloc.get("item") == "water":
            cid = alloc.get("camp_id")
            qty = alloc.get("quantity", 0)
            water_alloc_by_camp[cid] = water_alloc_by_camp.get(cid, 0) + qty

    # Track metrics data for camps with headcount > 0
    priority_camps = []
    days_of_supply_list = []
    need_ratios = []

    for camp in camps:
        cid = camp.get("camp_id")
        people = camp.get("headcount") or 0
        if people <= 0:
            continue

        # Stock quantity for water
        stock_dict = camp.get("stock", {})
        if isinstance(stock_dict, dict) and "water" in stock_dict:
            stock = stock_dict["water"].get("quantity", 0)
        else:
            stock = 0

        # Allocated water for this camp
        allocated = water_alloc_by_camp.get(cid, 0)

        # Same need formula and settings as baseline.py
        need = max(0, target_days * people * daily_need_per_person_day - stock)

        # Priority tier
        tier = (
            camp.get("priority", {}).get("tier")
            or camp.get("tier")
            or "low"
        ).lower()

        # (a) min_guarantee_coverage evaluation
        if tier in ("override", "high"):
            min_guarantee_needed = min(min_guarantee_days * people, need)
            covered = allocated >= min_guarantee_needed
            priority_camps.append(covered)

        # (b) worst_days_of_supply calculation
        # Days of supply = (current water quantity + allocated) / headcount
        days_of_supply = (stock + allocated) / people
        days_of_supply_list.append(days_of_supply)

        # (c) need_ratio evaluation
        if need > 0:
            ratio = min(1.0, allocated / need)
            need_ratios.append(ratio)

    # (a) min_guarantee_coverage:
    # Among override and high-tier camps, share whose allocated >= min(guarantee, need).
    # TODO(decision): If there are no such camps, return 1.0.
    if not priority_camps:
        min_guarantee_coverage = 1.0
    else:
        min_guarantee_coverage = round(sum(priority_camps) / len(priority_camps), 2)

    # (b) worst_days_of_supply:
    # Minimum over camps of (current water + allocated) / headcount.
    if not days_of_supply_list:
        worst_days_of_supply = 0.0
    else:
        worst_days_of_supply = round(min(days_of_supply_list), 2)

    # (c) need_ratio_min and need_ratio_spread:
    # Per camp with need > 0, min ratio and (max - min). If no camp has need > 0, return 1.0 and 0.0.
    if not need_ratios:
        need_ratio_min = 1.0
        need_ratio_spread = 0.0
    else:
        need_ratio_min = round(min(need_ratios), 2)
        need_ratio_spread = round(max(need_ratios) - min(need_ratios), 2)

    return {
        "min_guarantee_coverage": min_guarantee_coverage,
        "worst_days_of_supply": worst_days_of_supply,
        "need_ratio_min": need_ratio_min,
        "need_ratio_spread": need_ratio_spread,
    }
