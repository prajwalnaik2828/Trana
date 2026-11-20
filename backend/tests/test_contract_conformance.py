"""Contract conformance test for all endpoints built by Person A.
Verifies exact recursive key structure matching contracts/sample_responses/*.json.
Owner: Person A.
"""

from datetime import timedelta
import json
from pathlib import Path
import pytest

from app.events.models import to_iso_z, utc_now
from app.events.store import ingest_event
from app.tasks.service import TaskModel
from app.trust.silence import silence_tick


def assert_key_structure(actual, expected, path=""):
    """Recursively assert that actual and expected have the same key structure.

    For dicts: assert set(actual.keys()) == set(expected.keys()) and recurse on each key.
    For lists: if expected is non-empty, assert actual is non-empty and recurse on actual[0], expected[0].
    """
    if isinstance(expected, dict):
        assert isinstance(actual, dict), f"At {path}: expected dict, got {type(actual)}"
        assert set(actual.keys()) == set(expected.keys()), (
            f"At {path}: keys mismatch.\n"
            f"Expected: {sorted(expected.keys())}\n"
            f"Actual:   {sorted(actual.keys())}\n"
            f"Missing:  {set(expected.keys()) - set(actual.keys())}\n"
            f"Extra:    {set(actual.keys()) - set(expected.keys())}"
        )
        for k in expected.keys():
            # If both are None or primitive, value comparison is not required by structure test
            if isinstance(expected[k], (dict, list)):
                assert_key_structure(actual[k], expected[k], path=f"{path}.{k}" if path else k)
    elif isinstance(expected, list):
        assert isinstance(actual, list), f"At {path}: expected list, got {type(actual)}"
        if expected and isinstance(expected[0], (dict, list)):
            assert len(actual) > 0, f"At {path}: expected non-empty list"
            assert_key_structure(actual[0], expected[0], path=f"{path}[0]")


@pytest.fixture
def seeded_db(tmp_db, make_event):
    """Seed a database with all entities so all sample response keys are populated."""
    t0 = utc_now() - timedelta(minutes=60)

    # 1. Road status with location matching sample events
    ev_road = make_event(
        type="road_status",
        subject="road-r1",
        payload={
            "road_id": "road-r1",
            "status": "flooded",
            "photo_tags": ["road_flooded"],
            "photo_ref": "62c4d602-8da9-58cc-8c53-13db9fa1bfe8",
        },
        location={"lat": 12.92, "lng": 74.87},
        source="volunteer",
        author_id="vol-02",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    # 2. Register camp with location
    ev_c_reg = make_event(
        type="site_registered",
        subject="camp-a",
        payload={
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.915, "lng": 74.856},
            "access_difficulty": 0.1,
            "capacity": 200,
        },
        location={"lat": 12.915, "lng": 74.856},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
    )
    # 2. Register depot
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
    # 3. Camp status (headcount, vulnerable counts)
    ev_c_stat = make_event(
        type="camp_status",
        subject="camp-a",
        payload={
            "headcount": 100,
            "vulnerable_counts": {"elderly": 10, "children": 20, "medical": 0},
        },
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    # 4. Camp stock for all 4 items (matching state_camps.json)
    ev_c_stock_w = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "water", "quantity": 20, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_c_stock_f = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "food", "quantity": 30, "unit": "person_days"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_c_stock_m = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "medicine", "quantity": 5, "unit": "kits"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_c_stock_b = make_event(
        type="stock_report",
        subject="camp-a",
        payload={"item": "blankets", "quantity": 10, "unit": "pieces"},
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    # 5. Camp shortage request
    ev_c_req = make_event(
        type="shortage_request",
        subject="camp-a",
        payload={
            "item": "water",
            "quantity_needed": 200,
            "urgency": "high",
            "medical_flag": False,
        },
        source="camp_lead",
        author_id="lead-a1",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    # 6. Depot stock for all 4 items (matching state_depots.json)
    ev_d_stock_w = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "water", "quantity": 500, "unit": "person_days"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_d_stock_f = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "food", "quantity": 500, "unit": "person_days"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_d_stock_m = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "medicine", "quantity": 50, "unit": "kits"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )
    ev_d_stock_b = make_event(
        type="stock_report",
        subject="depot-1",
        payload={"item": "blankets", "quantity": 100, "unit": "pieces"},
        source="coordinator",
        author_id="coord-01",
        device_time=to_iso_z(t0 + timedelta(minutes=1)),
        server_time=to_iso_z(t0 + timedelta(minutes=1)),
    )

    ev_vol_loc = make_event(
        type="volunteer_location",
        subject="vol-01",
        payload={},
        location={"lat": 12.92, "lng": 74.86},
        source="volunteer",
        author_id="vol-01",
        device_time=to_iso_z(utc_now() - timedelta(minutes=2)),
        server_time=to_iso_z(utc_now() - timedelta(minutes=2)),
    )

    seeded_events = [
        ev_road,
        ev_vol_loc,
        ev_c_reg,
        ev_d_reg,
        ev_c_stat,
        ev_c_stock_w,
        ev_c_stock_f,
        ev_c_stock_m,
        ev_c_stock_b,
        ev_c_req,
        ev_d_stock_w,
        ev_d_stock_f,
        ev_d_stock_m,
        ev_d_stock_b,
    ]
    for ev in seeded_events:
        ingest_event(tmp_db, ev, trusted=True)
    tmp_db.commit()

    # Create verification task via silence_tick
    silence_tick(now=utc_now(), session_factory=lambda: tmp_db)
    tmp_db.commit()


def test_contract_conformance_for_all_person_a_endpoints(client, seeded_db, contracts_dir, capsys):
    """Test every sample response in contracts/sample_responses/ against live endpoint output."""
    sample_dir = contracts_dir / "sample_responses"
    priority_order = {
        "health_response.json": 1,
        "join_response.json": 2,
        "state_camps.json": 3,
        "state_depots.json": 4,
        "state_roads.json": 5,
        "events_page.json": 6,
        "tasks.json": 7,
        "sync_response.json": 8,
        "plan.json": 9,
        "approve_response.json": 10,
        "insights.json": 90,
        "route_response.json": 91,
        "sync_request.json": 92,
    }
    all_files = sorted(sample_dir.glob("*.json"), key=lambda p: priority_order.get(p.name, 99))

    skipped = []
    tested = []

    for sample_file in all_files:
        name = sample_file.name
        with open(sample_file, "r", encoding="utf-8") as f:
            expected = json.load(f)

        if name == "insights.json":
            skipped.append((name, "Person C endpoint /api/insights"))
            continue
        elif name == "route_response.json":
            skipped.append((name, "Person C endpoint /api/route"))
            continue
        elif name == "sync_request.json":
            skipped.append((name, "Request payload schema, not an endpoint response"))
            continue

        # Person A endpoints:
        if name == "health_response.json":
            res = client.get("/api/health")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "join_response.json":
            res = client.post("/api/join", json={"code": "VOL-01"})
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "state_camps.json":
            res = client.get("/api/state/camps")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "state_depots.json":
            res = client.get("/api/state/depots")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "state_roads.json":
            res = client.get("/api/state/roads")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "events_page.json":
            res = client.get("/api/state/events")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "tasks.json":
            res = client.get("/api/tasks")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "plan.json":
            res = client.get("/api/plan")
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "approve_response.json":
            plan_res = client.get("/api/plan").json()
            res = client.post(
                "/api/plan/approve",
                json={"plan_id": plan_res["plan_id"], "approved_by": "coord-01"},
            )
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        elif name == "sync_response.json":
            res = client.post(
                "/api/sync",
                json={
                    "device_id": "test-device",
                    "user_id": "vol-01",
                    "last_cursor": "0",
                    "events": [],
                },
            )
            assert res.status_code == 200
            actual = res.json()
            assert_key_structure(actual, expected, path=name)
            tested.append(name)

        else:
            skipped.append((name, "Unrecognized sample response"))

    # Print summary of tested and skipped files
    print("\n--- CONTRACT CONFORMANCE REPORT ---")
    print(f"Tested Person A sample responses ({len(tested)}):")
    for t in tested:
        print(f"  [OK] {t}")
    print(f"\nSkipped non-Person A files ({len(skipped)}):")
    for s, reason in skipped:
        print(f"  [SKIP] {s}: {reason}")
    print("-----------------------------------\n")

    assert len(tested) == 10
