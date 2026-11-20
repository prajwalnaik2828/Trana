"""Plain-language reason generator for priority.
Owner: Person A.
"""

from datetime import datetime
from app import settings
from app.events.models import age_minutes, parse_time


def build_reasons(
    camp: dict,
    camp_internal: dict,
    components: dict,
    tier: str,
    override_reasons: list[str],
    uncertain_raised: bool = False,
    now: datetime | None = None,
    water_days: float | None = None,
    food_days: float | None = None,
    supply_unknown: bool = False,
) -> list[str]:
    """Build a list of plain-language strings explaining priority.

    Rules:
    - Override reason comes first when override applies.
    - Plain language with actual numeric values embedded.
    - Non-empty list of strings.
    """
    reasons: list[str] = []

    # 1. Hard override reasons first
    for r in override_reasons:
        if r not in reasons:
            reasons.append(r)

    # 2. Uncertain floor reason
    if uncertain_raised:
        reasons.append("No recent report: treated as uncertain, not low priority.")

    # 3. Supply / Shortfall reason
    headcount = camp.get("headcount")
    if supply_unknown:
        reasons.append("Drinking water and food: supply unknown.")
    else:
        target = settings.TARGET_DAYS
        if water_days is not None and food_days is not None:
            msg = f"Drinking water: {water_days:.1f} days left, food: {food_days:.1f} days left for {headcount} people (target {target} days)."
        elif water_days is not None:
            msg = f"Drinking water: {water_days:.1f} days left for {headcount} people (target {target} days)."
        elif food_days is not None:
            msg = f"Food: {food_days:.1f} days left for {headcount} people (target {target} days)."
        else:
            msg = f"Stock supply: {components.get('shortfall', 0.0):.2f} shortfall score."

        if msg not in reasons:
            reasons.append(msg)

    # 4. Vulnerable population reason
    if headcount is not None and headcount > 0:
        vuln = camp.get("vulnerable_counts") or {}
        elderly = vuln.get("elderly") or 0
        children = vuln.get("children") or 0
        medical = vuln.get("medical") or 0
        vuln_pct = round(((elderly + children + medical) / headcount) * settings.SCORE_MAX, 1)
        reasons.append(
            f"Vulnerable share: {vuln_pct:.1f}% ({elderly} elderly, {children} children, {medical} medical for {headcount} people)."
        )
    else:
        reasons.append("Vulnerable share: 0.0% (headcount unknown).")

    # 5. Last delivery reason
    last_delivery_at = camp_internal.get("last_delivery_at")
    if last_delivery_at is None:
        reasons.append("No delivery recorded yet.")
    else:
        if now is not None:
            deliv_dt = parse_time(last_delivery_at) if isinstance(last_delivery_at, str) else last_delivery_at
            age = age_minutes(now, deliv_dt)
            reasons.append(f"Last delivery: {age:.1f} minutes ago.")
        else:
            reasons.append(f"Last delivery recorded at {last_delivery_at}.")

    # 6. Access difficulty reason
    access_diff = float(camp.get("access_difficulty", 0.0))
    reasons.append(f"Access difficulty: {access_diff:.2f} (1 = cut off).")

    # Fallback to ensure list is non-empty
    if not reasons:
        reasons.append(f"Priority tier: {tier}.")

    return reasons
