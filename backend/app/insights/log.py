"""Decision log processor.
Owner: Person C (Command).

Extracts and formats decision events into structured DecisionLogEntry objects.
"""

from typing import Any, Dict, List, Union


def decision_log(events: Union[List[Dict[str, Any]], Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Extract decision log entries from append-only events.

    Args:
        events: List of event dicts, or a dict containing an 'events' list.

    Returns:
        List of dicts conforming to OpenAPI DecisionLogEntry schema:
        - timestamp (str): server_time or device_time
        - plan_id (str): plan ID that was approved/rejected
        - action (str): approval action (e.g. 'approved')
        - approved_by (str): user ID of approver
        - reasons (list of str): rule-based justification reasons
        Sorted newest first (TODO(decision)).
    """
    event_list = events.get("events", []) if isinstance(events, dict) else events
    if not isinstance(event_list, list):
        return []

    entries = []
    for ev in event_list:
        if not isinstance(ev, dict) or ev.get("type") != "decision":
            continue

        payload = ev.get("payload", {})
        if not isinstance(payload, dict):
            payload = {}

        timestamp = ev.get("server_time") or ev.get("device_time") or ""
        plan_id = payload.get("plan_id") or ev.get("subject") or ""
        action = payload.get("action") or ""
        approved_by = payload.get("approved_by") or ev.get("author_id") or ""
        reasons = payload.get("reasons")
        if not isinstance(reasons, list):
            reasons = []

        seq = ev.get("seq", 0)

        entries.append({
            "timestamp": timestamp,
            "plan_id": plan_id,
            "action": action,
            "approved_by": approved_by,
            "reasons": reasons,
            "_seq": seq,
        })

    # Sort newest first (by seq or timestamp descending)
    entries.sort(key=lambda x: (x["_seq"], x["timestamp"]), reverse=True)

    # Remove internal _seq helper key
    for e in entries:
        e.pop("_seq", None)

    return entries
