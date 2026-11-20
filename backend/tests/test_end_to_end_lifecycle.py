"""Full End-to-End Disaster Relief Lifecycle Test.
Flow:
  register sites -> initial report -> silent camp -> verification task ->
  verification differs -> recommend plan -> approve plan -> delivered ->
  new plan shows lower shortage.
Owner: Person A.
"""

from datetime import datetime, timedelta
import uuid
import pytest

from app import settings
from app.events.models import to_iso_z, utc_now
from app.events.store import ingest_event
from app.tasks.service import TaskModel
from app.trust.silence import silence_tick


def test_full_lifecycle_e2e(client, tmp_db, make_event):
    """Verify complete end-to-end flow across events, tasks, trust, and allocation."""
    t0 = utc_now() - timedelta(minutes=30)

    # 1. Register sites: Camp A and Depot 1
    ev_c_reg = make_event(
        type="site_registered",
        subject="camp-a",
        payload={
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.915, "lng": 74.856},
            "access_difficulty": 0.1,
        },
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    ev_d_reg = make_event(
        type="site_registered",
        subject="depot-1",
        payload={
            "kind": "depot",
            "name": "Depot 1",
            "location": {"lat": 12.900, "lng": 74.840},
        },
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    # Depot reports plentiful stock
    ev_d_stock_w = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "water", "quantity": 1000, "unit": "person_days"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    ev_d_stock_f = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "food", "quantity": 1000, "unit": "person_days"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )

    for ev in (ev_c_reg, ev_d_reg, ev_d_stock_w, ev_d_stock_f):
        ingest_event(tmp_db, ev, trusted=True)
    tmp_db.commit()

    # 2. Camp A reports initial status and stock at t0 + 2 min
    t_rep = t0 + timedelta(minutes=2)
    ev_c_stat = make_event(
        type="camp_status",
        subject="camp-a",
        payload={
            "headcount": 100,
            "vulnerable_counts": {"elderly": 10, "children": 20, "medical": 0},
        },
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_rep),
        server_time=to_iso_z(t_rep),
    )
    ev_c_stock = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 100, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t_rep),
        server_time=to_iso_z(t_rep),
    )
    for ev in (ev_c_stat, ev_c_stock):
        ingest_event(tmp_db, ev, trusted=True)
    tmp_db.commit()

    # 3. Silent camp check
    # Check camp state: last report was 28 minutes ago (> settings.SILENT_AFTER_MIN = 3 min)
    # Camp is silent and status is uncertain
    camps_res = client.get("/api/state/camps").json()["camps"]
    camp_a = next(c for c in camps_res if c["camp_id"] == "camp-a")
    assert camp_a["silent"] is True
    assert camp_a["status"] == "uncertain"
    assert "silent" in camp_a["flags"]
    assert "provisional" in camp_a["flags"]

    # 4. Create and accept verification task via silence_tick
    silence_tick(now=utc_now(), session_factory=lambda: tmp_db)
    tmp_db.commit()
    tasks = tmp_db.query(TaskModel).filter_by(camp_id="camp-a").all()
    assert len(tasks) > 0
    task_id = tasks[0].task_id

    # Volunteer accepts task via sync
    ev_accept = make_event(
        type="task_accepted",
        subject=task_id,
        payload={"task_id": task_id, "volunteer_id": "vol-01"},
        source="volunteer",
        author_id="vol-01",
    )
    sync_res = client.post(
        "/api/sync",
        json={
            "device_id": "phone-vol-01",
            "user_id": "vol-01",
            "last_cursor": "0",
            "events": [ev_accept],
        },
    )
    assert sync_res.status_code == 200

    # 5. Volunteer submits verification_report with outcome "differs"
    ev_vr = make_event(
        type="verification_report",
        subject=task_id,
        payload={
            "task_id": task_id,
            "camp_id": "camp-a",
            "outcome": "differs",
            "observed": {
                "headcount": 120,
                "stock": [
                    {"item": "water", "quantity": 60, "unit": "person_days"},
                ],
            },
        },
        source="volunteer",
        author_id="vol-01",
    )
    vr_res = client.post(
        "/api/sync",
        json={
            "device_id": "phone-vol-01",
            "user_id": "vol-01",
            "last_cursor": sync_res.json()["cursor"],
            "events": [ev_vr],
        },
    )
    assert vr_res.status_code == 200

    # 6. GET /api/plan recommends plan based on verified data
    plan_res1 = client.get("/api/plan")
    assert plan_res1.status_code == 200
    plan1 = plan_res1.json()
    assert len(plan1["allocations"]) > 0

    # Record shortages before approval & delivery
    shortages_before = {s["item"]: s["gap"] for s in plan1["shortages"] if s["camp_id"] == "camp-a"}
    water_shortage_before = shortages_before.get("water", 0)
    assert water_shortage_before > 0

    # 7. Approve plan
    body_approve = {"plan_id": plan1["plan_id"], "approved_by": "coord-01"}
    app_res = client.post("/api/plan/approve", json=body_approve)
    assert app_res.status_code == 200
    app_data = app_res.json()
    assert len(app_data["delivery_events"]) > 0

    # 8. Volunteer delivers the assigned allocation
    deliv_alloc = app_data["delivery_events"][0]
    alloc_id = deliv_alloc["payload"]["allocation_id"]
    ev_delivered = make_event(
        type="delivery_update",
        subject=alloc_id,
        payload={
            "allocation_id": alloc_id,
            "status": "delivered",
            "camp_id": "camp-a",
            "item": "water",
            "quantity": deliv_alloc["payload"]["quantity"],
        },
        source="volunteer",
        author_id="vol-01",
    )
    deliv_res = client.post(
        "/api/sync",
        json={
            "device_id": "phone-vol-01",
            "user_id": "vol-01",
            "last_cursor": vr_res.json()["cursor"],
            "events": [ev_delivered],
        },
    )
    assert deliv_res.status_code == 200

    # 9. New plan shows lower shortage for Camp A
    plan_res2 = client.get("/api/plan")
    assert plan_res2.status_code == 200
    plan2 = plan_res2.json()
    shortages_after = {s["item"]: s["gap"] for s in plan2["shortages"] if s["camp_id"] == "camp-a"}
    water_shortage_after = shortages_after.get("water", 0)

    # Water shortage must be strictly lower now that water was delivered
    assert water_shortage_after < water_shortage_before
