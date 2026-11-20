"""Tiered priority engine.
Owner: Person A.
"""

from datetime import datetime
from app import settings
from app.events.models import age_minutes, parse_time, utc_now
from app.priority.reasons import build_reasons


def compute_priority(
    camp: dict,
    camp_internal: dict,
    now: datetime | None = None,
) -> dict:
    """Compute tiered priority, transparent score (0..100), and plain-language reasons.

    PURE function: does not access the database or mutate inputs.
    """
    if now is None:
        now = utc_now()
    elif isinstance(now, str):
        now = parse_time(now)

    headcount = camp.get("headcount")
    stock = camp.get("stock") or {}

    # 1. Recompute days of supply from stock quantity and headcount
    # Do not trust stock[item].days_left since what-if tool may alter headcount.
    water_days: float | None = None
    food_days: float | None = None

    if headcount is not None and headcount > 0:
        if "water" in stock and stock["water"].get("quantity") is not None:
            w_qty = float(stock["water"]["quantity"])
            unit = stock["water"].get("unit", "person_days")
            if unit in ("litres", "liters", "L"):
                water_days = w_qty / (headcount * settings.WATER_LITRES_PER_PERSON_DAY)
            else:
                water_days = w_qty / headcount

        if "food" in stock and stock["food"].get("quantity") is not None:
            f_qty = float(stock["food"]["quantity"])
            unit = stock["food"].get("unit", "person_days")
            if unit in ("rations",):
                food_days = f_qty / (headcount * settings.FOOD_RATIONS_PER_PERSON_DAY)
            else:
                food_days = f_qty / headcount

    # 2. Hard override checks
    override_reasons: list[str] = []

    # (a) Confirmed medical emergency:
    # A request with medical_flag true, or item medicine with urgency critical,
    # whose request_confidence is at least settings.BAND_CONFIRMED_MIN.
    req_confs = camp_internal.get("request_confidence") or {}
    for req in camp.get("requests") or []:
        is_med = bool(
            req.get("medical_flag")
            or (req.get("item") == "medicine" and req.get("urgency") == "critical")
        )
        if is_med:
            item = req.get("item", "medicine")
            urgency = req.get("urgency", "unknown")
            conf = float(req_confs.get(item, req.get("confidence", 0.0)))
            if conf >= settings.BAND_CONFIRMED_MIN:
                override_reasons.append(
                    f"Confirmed medical emergency reported ({item}, {urgency}, confidence {conf:.2f})."
                )

    # (b) Drinking water below settings.OVERRIDE_WATER_DAYS of supply,
    # UNLESS status is uncertain (decision 4 / D4: unknown water does not trigger override).
    camp_status = camp.get("status")
    if camp_status != "uncertain":
        if water_days is not None and water_days < settings.OVERRIDE_WATER_DAYS:
            override_reasons.append(
                f"Drinking water: {water_days:.1f} days left for {headcount} people (target {settings.TARGET_DAYS} days)."
            )

    is_override = len(override_reasons) > 0

    # 3. Transparent score (0 to 100)
    # Four clamped components in [0.0, 1.0]:

    # Shortfall component:
    supply_unknown = False
    if headcount is None or headcount <= 0:
        shortfall = 1.0
        supply_unknown = True
    else:
        known_days = [d for d in (water_days, food_days) if d is not None]
        if not known_days:
            shortfall = 1.0
            supply_unknown = True
        else:
            min_days = min(known_days)
            shortfall = (settings.TARGET_DAYS - min_days) / settings.TARGET_DAYS
            shortfall = max(0.0, min(1.0, shortfall))

    # Vulnerable component:
    if headcount is not None and headcount > 0:
        vuln = camp.get("vulnerable_counts") or {}
        elderly = vuln.get("elderly") or 0
        children = vuln.get("children") or 0
        medical = vuln.get("medical") or 0
        vulnerable = (elderly + children + medical) / headcount
        vulnerable = max(0.0, min(1.0, vulnerable))
    else:
        vulnerable = 0.0

    # Delivery age component:
    last_delivery_at = camp_internal.get("last_delivery_at")
    if last_delivery_at is None:
        delivery_age = 1.0
    else:
        deliv_dt = (
            parse_time(last_delivery_at)
            if isinstance(last_delivery_at, str)
            else last_delivery_at
        )
        age = age_minutes(now, deliv_dt)
        full_score_min = settings.DELIVERY_AGE_FULL_SCORE_MIN
        delivery_age = (
            max(0.0, min(1.0, age / full_score_min)) if full_score_min > 0 else 1.0
        )

    # Access component:
    access_diff = float(camp.get("access_difficulty", 0.0))
    access = max(0.0, min(1.0, access_diff))

    components = {
        "shortfall": shortfall,
        "vulnerable": vulnerable,
        "delivery_age": delivery_age,
        "access": access,
    }

    # Score calculation:
    weights = settings.SCORE_WEIGHTS
    weighted_sum = sum(weights.get(k, 0.0) * components[k] for k in components)
    raw_score = settings.SCORE_MAX * weighted_sum
    score = max(0.0, min(float(settings.SCORE_MAX), round(raw_score, 1)))

    # 4. Tier cut-offs:
    if is_override:
        tier = "override"
    else:
        if score >= settings.TIER_HIGH_MIN:
            tier = "high"
        elif score >= settings.TIER_MEDIUM_MIN:
            tier = "medium"
        else:
            tier = "low"

    # Uncertain floor (decision 5 / D5):
    # If camp status is uncertain, tier is never lower than UNCERTAIN_MIN_TIER ("medium").
    tier_ranks = {t: i for i, t in enumerate(["low", "medium", "high", "override"])}
    min_tier = getattr(settings, "UNCERTAIN_MIN_TIER", "medium")
    uncertain_raised = False
    if camp_status == "uncertain":
        if tier_ranks.get(tier, 0) < tier_ranks.get(min_tier, 1):
            tier = min_tier
            uncertain_raised = True

    # 5. Plain-language reasons
    reasons = build_reasons(
        camp=camp,
        camp_internal=camp_internal,
        components=components,
        tier=tier,
        override_reasons=override_reasons,
        uncertain_raised=uncertain_raised,
        now=now,
        water_days=water_days,
        food_days=food_days,
        supply_unknown=supply_unknown,
    )

    return {
        "tier": tier,
        "score": score,
        "reasons": reasons,
    }
