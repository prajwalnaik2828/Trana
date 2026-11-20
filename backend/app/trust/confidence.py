"""Confidence scoring and freshness calculations.
Owner: Person A.
"""

from datetime import datetime


def source_trust(event: dict) -> float:
    """Return trust score based on source and verification status.

    1.0 if verified_by is not null or type is verification_report,
    otherwise settings.SOURCE_TRUST[source], 0.0 if not listed (TODO(decision) D13).
    """
    from app import settings

    if event.get("verified_by") is not None or event.get("type") == "verification_report":
        return 1.0

    src = event.get("source")
    return float(settings.SOURCE_TRUST.get(src, 0.0))


def half_life(type: str) -> float:
    """Return freshness half-life in scenario minutes for event type."""
    from app import settings

    return float(settings.FRESHNESS_HALF_LIFE_MIN.get(type, 8))


def freshness(type: str, age_min: float) -> float:
    """Calculate freshness decay factor. 0.5 ** (age / half_life)."""
    hl = half_life(type)
    if hl <= 0:
        return 0.0
    return 0.5 ** (age_min / hl)


def band_for(confidence: float) -> str:
    """Map confidence score to band name: confirmed, unconfirmed, or uncertain."""
    from app import settings

    if confidence >= settings.BAND_CONFIRMED_MIN:
        return "confirmed"
    if confidence >= settings.BAND_UNCONFIRMED_MIN:
        return "unconfirmed"
    return "uncertain"


def fact_confidence_basic(event: dict, now: datetime) -> float:
    """Basic fact confidence = min(CONFIDENCE_MAX, source_trust * freshness)."""
    from app import settings
    from app.events.models import age_minutes, observation_time

    st = source_trust(event)
    obs = observation_time(event)
    age_m = age_minutes(now, obs)
    fr = freshness(event.get("type", ""), age_m)
    return min(float(settings.CONFIDENCE_MAX), st * fr)
