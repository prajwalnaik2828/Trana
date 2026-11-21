"""Insights and report router.
Owner: Person C (Command).

Exposes:
- GET /api/insights: Decision log and four equity metrics (TRANA vs Baseline).
- GET /api/report: Situation report download in PDF (ReportLab) or CSV format.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.insights.baseline import baseline_allocate
from app.insights.equity import equity_metrics
from app.insights.log import decision_log
from app.insights.report import generate_csv_report, generate_pdf_report

router = APIRouter()


def get_current_state(session: Optional[Session] = None) -> Dict[str, Any]:
    """Retrieve current state through Person A's accessor."""
    try:
        from app.events.camp_state import load_state, public_view
        if isinstance(session, Session):
            return public_view(load_state(session))
        from app.db import session_scope
        with session_scope() as s:
            return public_view(load_state(s))
    except Exception:
        return {}


def get_current_events(session: Optional[Session] = None) -> List[Dict[str, Any]]:
    """Retrieve append-only events list through Person A's store."""
    try:
        from app.events.store import all_events
        if isinstance(session, Session):
            return all_events(session)
        from app.db import session_scope
        with session_scope() as s:
            return all_events(s)
    except Exception:
        return []


def get_recommended_plan(state: Dict[str, Any]) -> Dict[str, Any]:
    """Call Person A's recommend(state) function to obtain recommended aid allocation."""
    try:
        from app.allocation.engine import recommend
        return recommend(state)
    except Exception:
        # Fallback empty plan if Person A's recommend engine is not yet implemented
        return {
            "plan_id": "plan-stub",
            "generated_at": state.get("as_of", datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")),
            "state_version": state.get("state_version", "sv-0001"),
            "allocations": [],
            "shortages": [],
            "notes": ["Allocation recommendation pending engine implementation"],
        }


@router.get("/insights")
def get_insights():
    """Return decision log and side-by-side equity comparison against request-count baseline.

    Conforms to OpenAPI InsightsResponse schema.
    """
    state = get_current_state()
    events = get_current_events()

    # Obtain Trana plan and pure Python baseline plan
    plan = get_recommended_plan(state)
    baseline = baseline_allocate(state)

    trana_equity = equity_metrics(state, plan)
    baseline_equity = equity_metrics(state, baseline)

    dec_log = decision_log(events)

    as_of = (
        state.get("as_of")
        or plan.get("generated_at")
        or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    )

    return {
        "as_of": as_of,
        "equity": {
            "trana": trana_equity,
            "baseline": baseline_equity,
        },
        "decision_log": dec_log,
    }


@router.get("/report")
def get_report(format: Optional[str] = Query(None, description="Report format: pdf or csv")):
    """Generate and download situation report in PDF or CSV format.

    Returns:
    - 200 with application/pdf or text/csv attachment.
    - 422 with validation_error if format is missing or invalid.
    """
    fmt = (format or "").strip().lower()

    if fmt not in ("pdf", "csv"):
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Query parameter 'format' must be 'pdf' or 'csv'",
                "details": {"format": format},
            },
        )

    state = get_current_state()
    events = get_current_events()
    plan = get_recommended_plan(state)

    if fmt == "csv":
        csv_bytes = generate_csv_report(state, plan)
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={
                "Content-Disposition": "attachment; filename=trana_report.csv",
            },
        )

    # Format is PDF
    baseline = baseline_allocate(state)
    equity_data = {
        "trana": equity_metrics(state, plan),
        "baseline": equity_metrics(state, baseline),
    }
    decisions = decision_log(events)

    pdf_bytes = generate_pdf_report(state, plan, equity_data, decisions)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": "attachment; filename=trana_report.pdf",
        },
    )
