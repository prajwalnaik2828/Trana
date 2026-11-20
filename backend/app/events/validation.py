"""Event validation logic according to schema and Decision 22.
Owner: Person A.
"""

from typing import Any, Callable
from jsonschema.exceptions import best_match

from app.events.schemas import EVENT_TYPES, validator
from app.events.store import is_registered

# Subject checker registry for external domain object existence
SUBJECT_CHECKERS: dict[str, Callable[[Any, dict], bool]] = {}


def register_subject_checker(name: str, fn: Callable[[Any, dict], bool]):
    """Register a domain subject checker function."""
    SUBJECT_CHECKERS[name] = fn


def validate_event(
    session, raw: dict, trusted: bool = False
) -> tuple[str, str] | None:
    """Validate raw event.

    Returns None if valid, else (reason, detail) where reason is one of:
      - invalid_schema
      - unknown_type
      - unknown_subject
    """
    # (a) raw not a dict, or no "type" -> invalid_schema; type not in EVENT_TYPES -> unknown_type
    if not isinstance(raw, dict) or "type" not in raw:
        return ("invalid_schema", "Event must be an object with a 'type' field")

    ev_type = raw.get("type")
    if ev_type not in EVENT_TYPES:
        return ("unknown_type", f"Unknown event type: {ev_type}")

    # (b) jsonschema validation (best_match error text as detail) -> invalid_schema
    errors = list(validator.iter_errors(raw))
    if errors:
        best = best_match(errors)
        detail = best.message if best else "Schema validation failed"
        return ("invalid_schema", detail)

    # (c) payload ID must equal subject, otherwise invalid_schema
    subject = raw.get("subject")
    payload = raw.get("payload", {})
    if not isinstance(payload, dict):
        return ("invalid_schema", "Payload must be an object")

    payload_id_field = {
        "road_status": "road_id",
        "water_level": "sector_id",
        "landslide_risk": "sector_id",
        "team_dispatch": "sector_id",
        "task_accepted": "task_id",
        "verification_report": "camp_id",
        "delivery_update": "allocation_id",
        "decision": "plan_id",
    }.get(ev_type)

    if payload_id_field is not None:
        p_id = payload.get(payload_id_field)
        if p_id != subject:
            return (
                "invalid_schema",
                f"Payload {payload_id_field} '{p_id}' must equal subject '{subject}'",
            )

    # (d) Subject existence, otherwise unknown_subject, exactly as decision-22
    if ev_type == "volunteer_location":
        if subject != raw.get("author_id"):
            return (
                "unknown_subject",
                f"volunteer_location subject '{subject}' must equal author_id '{raw.get('author_id')}'",
            )

    if not trusted:
        if ev_type == "site_registered":
            pass  # creates the site, nothing to check
        elif ev_type in ("camp_status", "shortage_request"):
            if not is_registered(session, subject, kind="camp"):
                return ("unknown_subject", f"Camp '{subject}' is not registered")
        elif ev_type == "stock_report":
            if not is_registered(session, subject, kind=None):
                return (
                    "unknown_subject",
                    f"Site '{subject}' is not registered as camp or depot",
                )
        elif ev_type in (
            "road_status",
            "water_level",
            "landslide_risk",
            "team_dispatch",
        ):
            pass  # not validated (IDs come from /scenario/ids.json)
        elif ev_type == "task_accepted":
            checker = SUBJECT_CHECKERS.get("task_accepted", lambda s, e: False)
            if not checker(session, raw):
                return ("unknown_subject", f"Task '{subject}' does not exist")
        elif ev_type == "verification_report":
            if not is_registered(session, subject, kind="camp"):
                return ("unknown_subject", f"Camp '{subject}' is not registered")
            task_id = payload.get("task_id")
            task_checker = SUBJECT_CHECKERS.get(
                "verification_task", lambda s, e: False
            )
            if not task_checker(session, raw):
                return (
                    "unknown_subject",
                    f"Verification task '{task_id}' does not exist",
                )
        elif ev_type == "delivery_update":
            checker = SUBJECT_CHECKERS.get("delivery_update", lambda s, e: False)
            if not checker(session, raw):
                return (
                    "unknown_subject",
                    f"Allocation '{subject}' does not exist",
                )
        elif ev_type == "decision":
            checker = SUBJECT_CHECKERS.get("decision", lambda s, e: False)
            if not checker(session, raw):
                return ("unknown_subject", f"Plan '{subject}' does not exist")

    return None
