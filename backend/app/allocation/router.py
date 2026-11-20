"""Allocation router.
Owner: Person A.
"""

from http import HTTPStatus
import json
from typing import Any
import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app import settings
from app.allocation.engine import recommend
from app.db import get_session
from app.events.camp_state import load_state
from app.events.models import ApiError, to_iso_z, utc_now
from app.events.store import AFTER_COMMIT_HOOKS, PlanModel as SqlPlanModel, ingest_event
from app.events.stream import publish_state_if_changed

router = APIRouter()


class ApproveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_id: str
    approved_by: str


@router.get("/plan")
def get_plan(session: Session = Depends(get_session)) -> dict[str, Any]:
    """Current recommended aid allocation plan.

    If a plan for the current state_version already exists in the registry,
    returns the stored plan. Otherwise computes recommend(state), stores it,
    publishes plan_updated if state_version changed, and returns it.
    """
    st = load_state(session)
    state_version = st["state_version"]
    plan_id = f"plan-{state_version}"

    stored = session.query(SqlPlanModel).filter_by(plan_id=plan_id).first()
    if stored:
        return json.loads(stored.plan_json)

    plan_dict = recommend(st)
    now_str = to_iso_z(utc_now())

    new_plan = SqlPlanModel(
        plan_id=plan_id,
        state_version=state_version,
        plan_json=json.dumps(plan_dict),
        created_at=now_str,
    )
    session.add(new_plan)
    session.commit()

    publish_state_if_changed(state_version)
    return plan_dict


@router.post("/plan/approve")
def approve_plan(
    body: ApproveRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Approve a recommended aid allocation plan.

    Writes a decision event and one delivery_update (assigned) per allocation line.
    Returns 404 if plan_id is unknown, 422 if approved_by is not a coordinator,
    and 409 if plan state_version differs from current state_version.
    """
    # 1. Plan must exist in plans table
    stored = session.query(SqlPlanModel).filter_by(plan_id=body.plan_id).first()
    if not stored:
        raise ApiError(
            status=HTTPStatus.NOT_FOUND,
            code="not_found",
            message=f"Plan '{body.plan_id}' not found",
        )

    # 2. approved_by must be a coordinator user_id from settings.JOIN_CODES
    coord_user_ids = {
        v["user_id"]
        for v in settings.JOIN_CODES.values()
        if v.get("role") == "coordinator"
    }
    if body.approved_by not in coord_user_ids:
        raise ApiError(
            status=HTTPStatus.UNPROCESSABLE_ENTITY,
            code="validation_error",
            message=f"approved_by must be a coordinator user_id, got '{body.approved_by}'",
        )

    # 3. State version check: must match current state_version
    curr_st = load_state(session)
    curr_version = curr_st["state_version"]
    if stored.state_version != curr_version:
        raise ApiError(
            status=HTTPStatus.CONFLICT,
            code="plan_out_of_date",
            message="Plan inputs changed since plan was generated",
            details={
                "plan_state_version": stored.state_version,
                "current_state_version": curr_version,
            },
        )

    # 4. Ingest decision event and delivery_update events in ONE transaction
    plan_data = json.loads(stored.plan_json)
    now_str = to_iso_z(utc_now())

    decision_raw = {
        "id": str(uuid.uuid4()),
        "type": "decision",
        "subject": stored.plan_id,
        "source": "coordinator",
        "author_id": body.approved_by,
        "device_time": now_str,
        "severity": "info",
        "schema_version": "1",
        "payload": {
            "plan_id": stored.plan_id,
            "action": "approved",
            "reasons": plan_data.get("notes", []),
            "approved_by": body.approved_by,
        },
    }

    delivery_raws = []
    for alloc in plan_data.get("allocations", []):
        delivery_raws.append(
            {
                "id": str(uuid.uuid4()),
                "type": "delivery_update",
                "subject": alloc["allocation_id"],
                "source": "coordinator",
                "author_id": body.approved_by,
                "device_time": now_str,
                "severity": "info",
                "schema_version": "1",
                "payload": {
                    "allocation_id": alloc["allocation_id"],
                    "camp_id": alloc["camp_id"],
                    "item": alloc["item"],
                    "quantity": alloc["quantity"],
                    "status": "assigned",
                },
            }
        )

    stored_events = []
    contexts = []

    res_dec = ingest_event(session, decision_raw, trusted=True)
    if res_dec.status == "stored":
        stored_events.append(res_dec.event_out)
        contexts.append(res_dec.ctx)

    deliv_outs = []
    for d_raw in delivery_raws:
        res_d = ingest_event(session, d_raw, trusted=True)
        if res_d.status == "stored":
            stored_events.append(res_d.event_out)
            contexts.append(res_d.ctx)
            deliv_outs.append(res_d.event_out)

    session.commit()

    notifications = []
    for ctx in contexts:
        notifications.extend(ctx.notifications)

    for hook in AFTER_COMMIT_HOOKS:
        hook(stored_events, notifications)

    return {
        "decision_event": res_dec.event_out,
        "delivery_events": deliv_outs,
    }
