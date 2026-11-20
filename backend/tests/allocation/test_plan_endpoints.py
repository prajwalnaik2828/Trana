"""Tests for Plan and Approval endpoints (Phase 9).
Owner: Person A.
"""

import json
import uuid
import pytest

from app.events.models import to_iso_z, utc_now
from app.events.store import ingest_event


@pytest.fixture
def setup_camp_and_depot(tmp_db, make_event):
    """Seed test camp and depot with stock."""
    # Register camp and depot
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
    )
    # Camp status: headcount 100
    ev_c_stat = make_event(
        type="camp_status",
        subject="camp-a",
        payload={
            "headcount": 100,
            "vulnerable_counts": {"elderly": 10, "children": 20, "medical": 0},
        },
        source="camp_lead",
        author_id="lead-a1",
    )
    # Camp stock: water 100 (target 3 days = 300, need = 200)
    ev_c_stock = make_event(
        type="stock_report",
        subject="camp-a",
        payload={
            "item": "water",
            "quantity": 100,
            "unit": "person_days",
        },
        source="camp_lead",
        author_id="lead-a1",
    )
    # Depot stock: water 500
    ev_d_stock = make_event(
        type="stock_report",
        subject="depot-1",
        payload={
            "item": "water",
            "quantity": 500,
            "unit": "person_days",
        },
        source="coordinator",
        author_id="coord-01",
    )

    for ev in (ev_c_reg, ev_d_reg, ev_c_stat, ev_c_stock, ev_d_stock):
        ingest_event(tmp_db, ev, trusted=True)
    tmp_db.commit()


def test_get_plan_twice_returns_same_stored_plan(client, setup_camp_and_depot):
    """GET /api/plan returns recommended plan and caches it in DB."""
    res1 = client.get("/api/plan")
    assert res1.status_code == 200
    plan1 = res1.json()

    assert "plan_id" in plan1
    assert "state_version" in plan1
    assert len(plan1["allocations"]) > 0

    res2 = client.get("/api/plan")
    assert res2.status_code == 200
    plan2 = res2.json()

    assert plan1 == plan2


def test_approve_writes_decision_and_deliveries(client, setup_camp_and_depot):
    """POST /api/plan/approve writes decision event and delivery_update events."""
    plan_res = client.get("/api/plan").json()
    plan_id = plan_res["plan_id"]

    body = {"plan_id": plan_id, "approved_by": "coord-01"}
    approve_res = client.post("/api/plan/approve", json=body)
    assert approve_res.status_code == 200

    data = approve_res.json()
    assert "decision_event" in data
    assert "delivery_events" in data

    dec = data["decision_event"]
    assert dec["type"] == "decision"
    assert dec["subject"] == plan_id
    assert dec["payload"]["action"] == "approved"
    assert dec["payload"]["approved_by"] == "coord-01"
    assert dec["source"] == "coordinator"

    delivs = data["delivery_events"]
    assert len(delivs) == len(plan_res["allocations"])
    for d in delivs:
        assert d["type"] == "delivery_update"
        assert d["payload"]["status"] == "assigned"
        assert d["source"] == "coordinator"
        assert d["author_id"] == "coord-01"


def test_approve_again_returns_409(client, setup_camp_and_depot):
    """Approving the same plan twice returns 409 because state changed upon delivery assignment."""
    plan_res = client.get("/api/plan").json()
    plan_id = plan_res["plan_id"]

    body = {"plan_id": plan_id, "approved_by": "coord-01"}
    res1 = client.post("/api/plan/approve", json=body)
    assert res1.status_code == 200

    res2 = client.post("/api/plan/approve", json=body)
    assert res2.status_code == 409
    err = res2.json()
    assert err["error"] == "plan_out_of_date"
    assert "details" in err
    assert "plan_state_version" in err["details"]
    assert "current_state_version" in err["details"]


def test_new_report_between_get_and_approve_returns_409(client, setup_camp_and_depot, make_event, tmp_db):
    """When a new event changes state_version after plan was retrieved, approve returns 409."""
    plan_res = client.get("/api/plan").json()
    plan_id = plan_res["plan_id"]

    # Ingest a new camp status with altered headcount
    ev_new = make_event(
        type="camp_status",
        subject="camp-a",
        payload={
            "headcount": 150,
            "vulnerable_counts": {"elderly": 10, "children": 20, "medical": 0},
        },
        source="camp_lead",
        author_id="lead-a1",
    )
    ingest_event(tmp_db, ev_new, trusted=True)
    tmp_db.commit()

    # Now attempt approval with old plan_id
    res = client.post("/api/plan/approve", json={"plan_id": plan_id, "approved_by": "coord-01"})
    assert res.status_code == 409
    assert res.json()["error"] == "plan_out_of_date"


def test_unknown_plan_404(client):
    """Non-existent plan_id returns 404 not_found."""
    res = client.post("/api/plan/approve", json={"plan_id": "plan-nonexistent", "approved_by": "coord-01"})
    assert res.status_code == 404
    assert res.json()["error"] == "not_found"


def test_non_coordinator_approved_by_422(client, setup_camp_and_depot):
    """Approval by non-coordinator returns 422 validation_error."""
    plan_res = client.get("/api/plan").json()
    plan_id = plan_res["plan_id"]

    # vol-01 is a volunteer, not coordinator
    res1 = client.post("/api/plan/approve", json={"plan_id": plan_id, "approved_by": "vol-01"})
    assert res1.status_code == 422
    assert res1.json()["error"] == "validation_error"

    # arbitrary user
    res2 = client.post("/api/plan/approve", json={"plan_id": plan_id, "approved_by": "unknown-user"})
    assert res2.status_code == 422
    assert res2.json()["error"] == "validation_error"


def test_in_transit_accounting_in_next_plan(client, setup_camp_and_depot):
    """After approval, the next plan accounts for in_transit and does not re-allocate the same need."""
    plan1 = client.get("/api/plan").json()
    # Camp needed 200 water, plan1 allocated 200 water
    camp_water_alloc = [a for a in plan1["allocations"] if a["camp_id"] == "camp-a" and a["item"] == "water"]
    assert len(camp_water_alloc) == 1
    assert camp_water_alloc[0]["quantity"] == 200

    # Approve plan1
    client.post("/api/plan/approve", json={"plan_id": plan1["plan_id"], "approved_by": "coord-01"})

    # Fetch next plan
    plan2 = client.get("/api/plan").json()
    assert plan2["plan_id"] != plan1["plan_id"]

    # Since 200 water is now in_transit, need is 300 - 100 - 200 = 0!
    camp_water_alloc2 = [a for a in plan2["allocations"] if a["camp_id"] == "camp-a" and a["item"] == "water"]
    assert len(camp_water_alloc2) == 0


def test_delivered_events_via_sync(client, setup_camp_and_depot):
    """Syncing a delivered event updates camp stock and clears in_transit."""
    plan1 = client.get("/api/plan").json()
    alloc = plan1["allocations"][0]
    alloc_id = alloc["allocation_id"]

    # Approve
    client.post("/api/plan/approve", json={"plan_id": plan1["plan_id"], "approved_by": "coord-01"})

    # Sync delivered event from coordinator/dashboard
    delivered_event = {
        "id": str(uuid.uuid4()),
        "type": "delivery_update",
        "subject": alloc_id,
        "payload": {
            "allocation_id": alloc_id,
            "camp_id": "camp-a",
            "item": "water",
            "quantity": 200,
            "status": "delivered",
        },
        "severity": "info",
        "source": "coordinator",
        "author_id": "coord-01",
        "device_time": to_iso_z(utc_now()),
        "schema_version": "1",
    }
    sync_res = client.post(
        "/api/sync",
        json={
            "device_id": "dashboard",
            "user_id": "coord-01",
            "last_cursor": None,
            "events": [delivered_event],
        },
    )
    assert sync_res.status_code == 200
    assert len(sync_res.json()["rejected"]) == 0

    # Inspect camp state
    camps_res = client.get("/api/state/camps").json()
    camp_a = camps_res["camps"][0]
    # Stock should now be 100 (initial) + 200 (delivered) = 300
    assert camp_a["stock"]["water"]["quantity"] == 300


def test_delivered_event_unapproved_rejected(client, setup_camp_and_depot):
    """A delivered event for an unapproved allocation is rejected as unknown_subject."""
    unapproved_event = {
        "id": str(uuid.uuid4()),
        "type": "delivery_update",
        "subject": "plan-fake:camp-a:water:depot-1",
        "payload": {
            "allocation_id": "plan-fake:camp-a:water:depot-1",
            "camp_id": "camp-a",
            "item": "water",
            "quantity": 100,
            "status": "delivered",
        },
        "severity": "info",
        "source": "coordinator",
        "author_id": "coord-01",
        "device_time": to_iso_z(utc_now()),
        "schema_version": "1",
    }
    sync_res = client.post(
        "/api/sync",
        json={
            "device_id": "dashboard",
            "user_id": "coord-01",
            "last_cursor": None,
            "events": [unapproved_event],
        },
    )
    assert sync_res.status_code == 200
    rejected = sync_res.json()["rejected"]
    assert len(rejected) == 1
    assert rejected[0]["reason"] == "unknown_subject"


def test_response_keys_contract_matching(client, setup_camp_and_depot):
    """Verify response keys match the contract schemas for Plan and ApproveResponse."""
    plan_res = client.get("/api/plan")
    assert plan_res.status_code == 200
    plan_data = plan_res.json()
    assert set(plan_data.keys()) == {
        "plan_id",
        "generated_at",
        "state_version",
        "allocations",
        "shortages",
        "notes",
    }

    approve_res = client.post("/api/plan/approve", json={"plan_id": plan_data["plan_id"], "approved_by": "coord-01"})
    assert approve_res.status_code == 200
    appr_data = approve_res.json()
    assert set(appr_data.keys()) == {"decision_event", "delivery_events"}
