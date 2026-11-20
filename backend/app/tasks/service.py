"""Verification task service and lifecycle management.
Owner: Person A.
"""

from datetime import datetime, timedelta
import json
from typing import Any, Callable
import uuid

from sqlalchemy import Column, String, Text
from sqlalchemy.orm import Session

from app import db, settings
from app.events.camp_state import register_state_decorator
from app.events.models import (
    age_minutes,
    haversine_km,
    observation_time,
    parse_time,
    to_iso_z,
    utc_now,
)
from app.events.store import (
    EventModel,
    register_post_ingest,
)
from app.events.stream import broadcaster
from app.events.validation import register_subject_checker
from app.trust.silence import register_tick


class TaskModel(db.Base):
    """Mutable working state table for verification tasks."""

    __tablename__ = "tasks"

    task_id = Column(String(64), primary_key=True)
    camp_id = Column(String(64), nullable=False, index=True)
    status = Column(String(32), nullable=False, index=True)
    assigned_to = Column(String(64), nullable=True, index=True)
    reason = Column(Text, nullable=False)
    created_at = Column(String(32), nullable=False)
    assigned_at = Column(String(32), nullable=True)
    accepted_at = Column(String(32), nullable=True)
    accept_by = Column(String(32), nullable=True)
    complete_by = Column(String(32), nullable=True)
    excluded_json = Column(Text, nullable=False, default="[]")


VALID_TASK_STATUSES = {
    "unassigned",
    "assigned",
    "accepted",
    "completed",
    "unreachable",
    "expired",
}

OPEN_TASK_STATUSES = {"unassigned", "assigned", "accepted"}


def publish_task_updated(ctx: Any, task_id: str, status: str):
    """Publish task_updated event to SSE broadcaster and context notification queue."""
    msg_data = {"task_id": task_id, "status": status}
    broadcaster.publish("task_updated", msg_data)

    if isinstance(ctx, dict):
        notifications = ctx.setdefault("notifications", [])
        notifications.append({"name": "task_updated", "data": msg_data})
    elif hasattr(ctx, "notify"):
        try:
            ctx.notify("task_updated", msg_data)
        except Exception:
            pass


def find_nearest_volunteer(
    session: Session,
    camp_location: dict,
    excluded: set[str],
    now: datetime,
) -> str | None:
    """Find the nearest available volunteer to camp_location within staleness limit.

    Candidates: settings.volunteer_user_ids() minus excluded.
    Ties broken by user_id ascending. Busy volunteers are NOT excluded (D9).
    """
    candidates = [
        u for u in settings.volunteer_user_ids()
        if u not in excluded
    ]
    if not candidates:
        return None

    usable: list[tuple[float, str]] = []

    for user_id in candidates:
        # Find latest volunteer_location event for this user
        ev_model = (
            session.query(EventModel)
            .filter_by(type="volunteer_location", subject=user_id)
            .order_by(EventModel.seq.desc())
            .first()
        )
        if not ev_model:
            continue

        ev_dict = {
            "device_time": ev_model.device_time,
            "server_time": ev_model.server_time,
        }
        obs = observation_time(ev_dict)
        age_m = age_minutes(now, obs)

        # Usable only if age <= settings.VOLUNTEER_LOCATION_MAX_AGE_MIN
        if age_m > float(settings.VOLUNTEER_LOCATION_MAX_AGE_MIN):
            continue

        if not ev_model.location_json:
            continue

        try:
            loc = json.loads(ev_model.location_json)
            dist = haversine_km(
                loc["lat"], loc["lng"],
                camp_location["lat"], camp_location["lng"],
            )
            usable.append((dist, user_id))
        except Exception:
            continue

    if not usable:
        return None

    # Nearest distance wins, tie broken by user_id
    usable.sort(key=lambda item: (item[0], item[1]))
    return usable[0][1]


def try_assign_task(
    session: Session,
    task: TaskModel,
    camp_location: dict,
    now: datetime,
    ctx: Any = None,
) -> bool:
    """Attempt to assign a task to the nearest candidate volunteer.

    Returns True if assigned, False if it remains unassigned.
    """
    excluded = set(json.loads(task.excluded_json or "[]"))
    cand = find_nearest_volunteer(session, camp_location, excluded, now)

    if cand is not None:
        task.assigned_to = cand
        task.assigned_at = to_iso_z(now)
        task.status = "assigned"
        timeout_sec = float(settings.TASK_ACCEPT_TIMEOUT_MIN) * float(
            settings.SCENARIO_MINUTE_SECONDS
        )
        task.accept_by = to_iso_z(now + timedelta(seconds=timeout_sec))
        session.flush()
        publish_task_updated(ctx, task.task_id, task.status)
        return True
    else:
        task.assigned_to = None
        task.assigned_at = None
        task.status = "unassigned"
        task.accept_by = None
        session.flush()
        return False


def task_tick_handler(
    session: Session,
    state: dict,
    now: datetime,
    ctx: dict,
):
    """Background tick handler for task creation, assignment retry, and timeouts."""
    camp_locations = {
        c["camp_id"]: c.get("location") or {"lat": 0.0, "lng": 0.0}
        for c in state.get("camps", [])
    }

    # 1. Create verification tasks for camps that need them
    for camp in state.get("camps", []):
        camp_id = camp["camp_id"]
        camp_name = camp.get("name", camp_id)
        camp_loc = camp_locations.get(camp_id, {"lat": 0.0, "lng": 0.0})
        silent = camp.get("silent", False)
        status = camp.get("status")
        last_rep = camp.get("last_report_at")

        # Needs verification: silent, or uncertain and reported at least once
        needs_verif = silent or (status == "uncertain" and last_rep is not None)
        if not needs_verif:
            continue

        # Check if camp already has an open task
        open_task = (
            session.query(TaskModel)
            .filter(
                TaskModel.camp_id == camp_id,
                TaskModel.status.in_(OPEN_TASK_STATUSES),
            )
            .first()
        )
        if open_task is not None:
            continue

        # Check latest task for this camp (D9: no automatic re-task if unreachable)
        latest_task = (
            session.query(TaskModel)
            .filter_by(camp_id=camp_id)
            .order_by(TaskModel.created_at.desc())
            .first()
        )
        if latest_task is not None and latest_task.status == "unreachable":
            continue

        # Exclude previous assignee if previous task expired
        excluded: list[str] = []
        if latest_task is not None and latest_task.status == "expired":
            if latest_task.assigned_to:
                excluded.append(latest_task.assigned_to)

        # Formulate plain-language reason
        expected_m = settings.EXPECTED_REPORT_INTERVAL_MIN
        if silent:
            if last_rep:
                elapsed_m = round(age_minutes(now, parse_time(last_rep)), 1)
            else:
                elapsed_m = round(float(settings.SILENT_AFTER_MIN), 1)
            reason = (
                f"No report from {camp_name} for {elapsed_m} scenario minutes "
                f"(expected every {expected_m}); please visit and confirm headcount and stock."
            )
        else:
            reason = (
                f"Camp {camp_name} status is uncertain; "
                f"please visit and confirm headcount and stock."
            )

        task_id = "task-" + uuid.uuid4().hex[:8]
        new_task = TaskModel(
            task_id=task_id,
            camp_id=camp_id,
            status="unassigned",
            assigned_to=None,
            reason=reason,
            created_at=to_iso_z(now),
            assigned_at=None,
            accepted_at=None,
            accept_by=None,
            complete_by=None,
            excluded_json=json.dumps(excluded),
        )
        session.add(new_task)
        session.flush()

        # Try to assign immediately
        assigned = try_assign_task(session, new_task, camp_loc, now, ctx)
        if not assigned:
            publish_task_updated(ctx, new_task.task_id, "unassigned")

    # 2. (a) Retry assignment for "unassigned" tasks
    unassigned_tasks = (
        session.query(TaskModel)
        .filter_by(status="unassigned")
        .all()
    )
    for t_task in unassigned_tasks:
        camp_loc = camp_locations.get(t_task.camp_id, {"lat": 0.0, "lng": 0.0})
        try_assign_task(session, t_task, camp_loc, now, ctx)

    # 3. (b) Assigned tasks past accept_by: escalate to next nearest
    assigned_tasks = (
        session.query(TaskModel)
        .filter_by(status="assigned")
        .all()
    )
    for a_task in assigned_tasks:
        if a_task.accept_by and parse_time(a_task.accept_by) < now:
            excluded_set = set(json.loads(a_task.excluded_json or "[]"))
            if a_task.assigned_to:
                excluded_set.add(a_task.assigned_to)
            a_task.excluded_json = json.dumps(sorted(excluded_set))

            camp_loc = camp_locations.get(a_task.camp_id, {"lat": 0.0, "lng": 0.0})
            reassigned = try_assign_task(session, a_task, camp_loc, now, ctx)
            if not reassigned:
                a_task.status = "unassigned"
                a_task.assigned_to = None
                a_task.assigned_at = None
                a_task.accept_by = None
                a_task.excluded_json = "[]"  # Clear excluded list so next tick can try again
                session.flush()
                publish_task_updated(ctx, a_task.task_id, "unassigned")

    # 4. (c) Accepted tasks past complete_by: expire
    accepted_tasks = (
        session.query(TaskModel)
        .filter_by(status="accepted")
        .all()
    )
    for acc_task in accepted_tasks:
        if acc_task.complete_by and parse_time(acc_task.complete_by) < now:
            acc_task.status = "expired"
            session.flush()
            publish_task_updated(ctx, acc_task.task_id, "expired")


# Register tick handler with silence scheduler
register_tick(task_tick_handler)


# ------------------------------------------------------------------------------
# Subject Checkers and Event Hooks
# ------------------------------------------------------------------------------

def _check_task_accepted_subject(session: Any, event: dict) -> bool:
    """Validate task_accepted event subject is an existing task."""
    task_id = event.get("subject")
    if not task_id:
        return False
    return (
        session.query(TaskModel)
        .filter_by(task_id=task_id)
        .first()
        is not None
    )


def _check_verification_task_subject(session: Any, event: dict) -> bool:
    """Validate verification_report event payload task_id is an existing task."""
    payload = event.get("payload", {})
    task_id = payload.get("task_id")
    if not task_id:
        return False
    return (
        session.query(TaskModel)
        .filter_by(task_id=task_id)
        .first()
        is not None
    )


register_subject_checker("task_accepted", _check_task_accepted_subject)
register_subject_checker("verification_task", _check_verification_task_subject)


def on_task_accepted_post_ingest(session: Session, event_out: dict, ctx: dict):
    """Update task to accepted upon valid task_accepted event."""
    if event_out.get("type") != "task_accepted":
        return

    task_id = event_out.get("subject")
    task = session.query(TaskModel).filter_by(task_id=task_id).first()
    if not task:
        return

    # Accept only if currently assigned to the event author
    if task.status == "assigned" and task.assigned_to == event_out.get("author_id"):
        task.status = "accepted"
        obs_t = observation_time(event_out)
        srv_time = to_iso_z(obs_t)
        task.accepted_at = srv_time
        timeout_sec = float(settings.TASK_COMPLETE_TIMEOUT_MIN) * float(
            settings.SCENARIO_MINUTE_SECONDS
        )
        task.complete_by = to_iso_z(obs_t + timedelta(seconds=timeout_sec))
        session.flush()
        publish_task_updated(ctx, task.task_id, "accepted")
    # Otherwise: event stays stored with no effect on the task (late offline accept)


def on_verification_report_task_post_ingest(session: Session, event_out: dict, ctx: dict):
    """Update task to completed or unreachable on verification_report event."""
    if event_out.get("type") != "verification_report":
        return

    payload = event_out.get("payload", {})
    task_id = payload.get("task_id")
    if not task_id:
        return

    task = session.query(TaskModel).filter_by(task_id=task_id).first()
    if not task or task.status == "completed":
        return

    outcome = payload.get("outcome")
    if outcome in ("confirmed", "differs"):
        task.status = "completed"
        session.flush()
        publish_task_updated(ctx, task.task_id, "completed")
    elif outcome == "unreachable":
        task.status = "unreachable"
        session.flush()
        publish_task_updated(ctx, task.task_id, "unreachable")


def on_volunteer_location_post_ingest(session: Session, event_out: dict, ctx: dict):
    """Try to assign unassigned tasks immediately when a volunteer location syncs."""
    if event_out.get("type") != "volunteer_location":
        return

    unassigned = session.query(TaskModel).filter_by(status="unassigned").all()
    if not unassigned:
        return

    from app.events.camp_state import load_state

    now = observation_time(event_out)
    st = load_state(session, now=now)
    camp_locations = {
        c["camp_id"]: c.get("location") or {"lat": 0.0, "lng": 0.0}
        for c in st.get("camps", [])
    }
    for t_task in unassigned:
        loc = camp_locations.get(t_task.camp_id, {"lat": 0.0, "lng": 0.0})
        try_assign_task(session, t_task, loc, now, ctx)


register_post_ingest(on_task_accepted_post_ingest)
register_post_ingest(on_verification_report_task_post_ingest)
register_post_ingest(on_volunteer_location_post_ingest)


# ------------------------------------------------------------------------------
# State Decorator
# ------------------------------------------------------------------------------

def decorate_camp_open_tasks(session: Session, state: dict) -> dict:
    """State decorator: populate open_task_id on each camp in state."""
    open_tasks = (
        session.query(TaskModel)
        .filter(TaskModel.status.in_(OPEN_TASK_STATUSES))
        .all()
    )
    camp_open_map = {t.camp_id: t.task_id for t in open_tasks}

    for camp in state.get("camps", []):
        camp["open_task_id"] = camp_open_map.get(camp["camp_id"])

    return state


register_state_decorator(decorate_camp_open_tasks)


# ------------------------------------------------------------------------------
# Service Query Functions
# ------------------------------------------------------------------------------

def task_to_dict(task: TaskModel, state: dict | None = None) -> dict:
    """Format TaskModel into the exact OpenAPI Task schema contract."""
    camp_name = task.camp_id
    camp_location = {"lat": 0.0, "lng": 0.0}

    if state:
        for c in state.get("camps", []):
            if c.get("camp_id") == task.camp_id:
                camp_name = c.get("name", task.camp_id)
                camp_location = c.get("location") or camp_location
                break

    return {
        "task_id": task.task_id,
        "kind": "verify_camp",
        "camp_id": task.camp_id,
        "camp_name": camp_name,
        "camp_location": camp_location,
        "status": task.status,
        "assigned_to": task.assigned_to,
        "reason": task.reason,
        "created_at": task.created_at,
        "accept_by": task.accept_by,
        "complete_by": task.complete_by,
    }


def open_tasks_for(session: Session, user_id: str) -> list[dict]:
    """Retrieve open tasks assigned to or accepted by the given user_id."""
    tasks = (
        session.query(TaskModel)
        .filter(
            TaskModel.assigned_to == user_id,
            TaskModel.status.in_(["assigned", "accepted"]),
        )
        .order_by(TaskModel.created_at.asc())
        .all()
    )
    from app.events.camp_state import load_state

    st = load_state(session)
    return [task_to_dict(t, st) for t in tasks]


def list_tasks(
    session: Session,
    assignee: str | None = None,
    status: str | None = None,
) -> list[dict]:
    """List verification tasks filtered by assignee and status."""
    q = session.query(TaskModel)
    if assignee:
        q = q.filter(TaskModel.assigned_to == assignee)
    if status:
        q = q.filter(TaskModel.status == status)

    tasks = q.order_by(TaskModel.created_at.asc()).all()
    from app.events.camp_state import load_state

    st = load_state(session)
    return [task_to_dict(t, st) for t in tasks]
