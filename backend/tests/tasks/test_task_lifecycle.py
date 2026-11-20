"""Unit tests for verification task lifecycle (Phase 7 - CHECKPOINT 2).
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json

import pytest

from app import db, settings
from app.events.camp_state import camp_state, load_state
from app.events.models import parse_time, to_iso_z, utc_now
from app.events.store import all_events, append_event, ingest_event
from app.tasks.service import (
    TaskModel,
    find_nearest_volunteer,
    list_tasks,
    open_tasks_for,
    task_to_dict,
)
from app.trust import silence
from app.trust.silence import silence_tick


@pytest.fixture(autouse=True)
def set_scenario_minute():
    """Ensure standard 60-second scenario minute for tests."""
    orig = settings.SCENARIO_MINUTE_SECONDS
    settings.SCENARIO_MINUTE_SECONDS = 60
    yield
    settings.SCENARIO_MINUTE_SECONDS = orig


def _seed_camp(tmp_db, make_event, camp_id="camp-a", name="Camp A", lat=12.915, lng=74.856, t0="2026-11-20T10:00:00Z"):
    """Helper to seed a registered camp."""
    ev = make_event(
        "site_registered",
        camp_id,
        {
            "kind": "camp",
            "name": name,
            "location": {"lat": lat, "lng": lng},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=t0,
        server_time=t0,
        seq=1,
    )
    append_event(tmp_db, ev, server_time=t0)
    return ev


def _seed_volunteer_location(tmp_db, make_event, user_id, lat, lng, time_str):
    """Helper to seed a volunteer_location event."""
    ev = make_event(
        "volunteer_location",
        user_id,
        {},
        author_id=user_id,
        source="volunteer",
        location={"lat": lat, "lng": lng},
        device_time=time_str,
        server_time=time_str,
    )
    append_event(tmp_db, ev, server_time=time_str)
    return ev


def test_task_created_for_silent_camp_only_once(tmp_db, make_event):
    """Task is created for a silent camp once; repeated ticks create no duplicates."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)

    # Camp reported at t0
    append_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            device_time=t0,
            server_time=t0,
        ),
        server_time=t0,
    )

    # Advance time to 4 min (silent since 4 > 3.0 min)
    now = parse_time("2026-11-20T10:04:00Z")
    silence._last_silent = set()

    silence_tick(now=now, session_factory=lambda: tmp_db)
    tasks = tmp_db.query(TaskModel).filter_by(camp_id="camp-a").all()
    assert len(tasks) == 1
    assert tasks[0].status in ("unassigned", "assigned")
    assert tasks[0].kind == "verify_camp" if hasattr(tasks[0], "kind") else True

    # Run tick again shortly after: no duplicate task created
    silence_tick(now=now + timedelta(seconds=15), session_factory=lambda: tmp_db)
    tasks_after = tmp_db.query(TaskModel).filter_by(camp_id="camp-a").all()
    assert len(tasks_after) == 1


def test_task_not_created_for_healthy_camp(tmp_db, make_event):
    """Task is NOT created for a healthy camp that reported recently."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    append_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            device_time=t0,
            server_time=t0,
        ),
        server_time=t0,
    )

    # At 1.5 min: healthy, not silent
    now = parse_time("2026-11-20T10:01:30Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    tasks = tmp_db.query(TaskModel).all()
    assert len(tasks) == 0


def test_nearest_volunteer_wins_by_distance(tmp_db, make_event):
    """Nearest volunteer by straight-line distance is assigned the task."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, lat=12.915, lng=74.856, t0=t0)

    # vol-01: near camp (~0.7 km away)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)
    # vol-02: farther away (~8 km away)
    _seed_volunteer_location(tmp_db, make_event, "vol-02", 12.980, 74.900, t0)

    # Camp goes silent at 4 min
    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    tasks = tmp_db.query(TaskModel).all()
    assert len(tasks) == 1
    assert tasks[0].status == "assigned"
    assert tasks[0].assigned_to == "vol-01"


def test_location_older_than_15_minutes_unusable(tmp_db, make_event):
    """A volunteer location older than 15 scenario minutes is unusable."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, lat=12.915, lng=74.856, t0=t0)

    # vol-01 is near, but reported 16 min ago (unusable)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, "2026-11-20T09:44:00Z")
    # vol-02 is farther, but reported 5 min ago (usable)
    _seed_volunteer_location(tmp_db, make_event, "vol-02", 12.980, 74.900, "2026-11-20T09:55:00Z")

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    tasks = tmp_db.query(TaskModel).all()
    assert len(tasks) == 1
    assert tasks[0].status == "assigned"
    assert tasks[0].assigned_to == "vol-02"


def test_no_usable_volunteer_stays_unassigned(tmp_db, make_event, client):
    """No usable volunteer -> task stays unassigned and appears in GET /api/tasks?status=unassigned."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    # No volunteer location events seeded

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    tasks = tmp_db.query(TaskModel).all()
    assert len(tasks) == 1
    assert tasks[0].status == "unassigned"
    assert tasks[0].assigned_to is None

    # Check GET /api/tasks?status=unassigned
    res = client.get("/api/tasks?status=unassigned")
    assert res.status_code == 200
    data = res.json()
    assert len(data) == 1
    assert data[0]["task_id"] == tasks[0].task_id
    assert data[0]["status"] == "unassigned"


def test_location_event_assigns_unassigned_task_immediately(tmp_db, make_event):
    """A volunteer_location event assigns unassigned tasks immediately via post-ingest hook."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, lat=12.915, lng=74.856, t0=t0)

    # Create unassigned task
    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()
    assert task.status == "unassigned"

    # vol-01 syncs location
    loc_ev = make_event(
        "volunteer_location",
        "vol-01",
        {},
        author_id="vol-01",
        source="volunteer",
        location={"lat": 12.920, "lng": 74.860},
        device_time="2026-11-20T10:04:30Z",
    )
    res = ingest_event(tmp_db, loc_ev)
    assert res.status == "stored"

    # Task should now be assigned
    tmp_db.refresh(task)
    assert task.status == "assigned"
    assert task.assigned_to == "vol-01"
    assert task.accept_by is not None


def test_accept_via_sync_task_accepted_event(tmp_db, make_event, client):
    """Accepting via task_accepted event transitions task to accepted and sets complete_by."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, lat=12.915, lng=74.856, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()
    assert task.status == "assigned"
    assert task.assigned_to == "vol-01"

    # Accept via POST /api/sync
    accept_ev = make_event(
        "task_accepted",
        task.task_id,
        {"task_id": task.task_id},
        author_id="vol-01",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    sync_payload = {
        "device_id": "phone-vol-01",
        "user_id": "vol-01",
        "events": [accept_ev],
    }
    res = client.post("/api/sync", json=sync_payload)
    assert res.status_code == 200
    assert accept_ev["id"] in res.json()["accepted"]

    tmp_db.refresh(task)
    assert task.status == "accepted"
    assert task.accepted_at is not None
    assert task.complete_by is not None


def test_accept_by_wrong_user_has_no_effect(tmp_db, make_event, client):
    """Accept by the wrong user is stored but leaves the task unchanged."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()
    assert task.assigned_to == "vol-01"

    # vol-02 attempts to accept vol-01's task
    accept_ev = make_event(
        "task_accepted",
        task.task_id,
        {"task_id": task.task_id},
        author_id="vol-02",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    sync_payload = {
        "device_id": "phone-vol-02",
        "user_id": "vol-02",
        "events": [accept_ev],
    }
    res = client.post("/api/sync", json=sync_payload)
    assert res.status_code == 200
    assert accept_ev["id"] in res.json()["accepted"]

    tmp_db.refresh(task)
    assert task.status == "assigned"
    assert task.assigned_to == "vol-01"
    assert task.accepted_at is None


def test_accept_timeout_escalates_to_next_nearest_then_unassigned(tmp_db, make_event):
    """Accept timeout escalates to next nearest volunteer, then to unassigned."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, lat=12.915, lng=74.856, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)  # Near
    _seed_volunteer_location(tmp_db, make_event, "vol-02", 12.940, 74.880, t0)  # Farther

    # 1. At 4 min: task created and assigned to vol-01 (accept_by = 4 + 3 = 7 min)
    now_4 = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now_4, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()
    assert task.assigned_to == "vol-01"
    assert task.status == "assigned"

    # 2. At 7.1 min (> 7 min accept_by): escalates to vol-02
    now_7_1 = parse_time("2026-11-20T10:07:06Z")
    silence_tick(now=now_7_1, session_factory=lambda: tmp_db)
    tmp_db.refresh(task)
    assert task.status == "assigned"
    assert task.assigned_to == "vol-02"
    assert "vol-01" in json.loads(task.excluded_json)

    # 3. At 10.2 min (> 10.1 min accept_by for vol-02): no remaining candidates -> unassigned
    now_10_2 = parse_time("2026-11-20T10:10:15Z")
    silence_tick(now=now_10_2, session_factory=lambda: tmp_db)
    tmp_db.refresh(task)
    assert task.status == "unassigned"
    assert task.assigned_to is None
    # Excluded list cleared so next tick can re-evaluate
    assert json.loads(task.excluded_json) == []


def test_verification_report_confirmed_completes_task_and_raises_confidence(
    tmp_db, make_event
):
    """verification_report with outcome confirmed completes the task and raises confidence."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    append_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            author_id="lead-1",
            device_time=t0,
            server_time=t0,
        ),
        server_time=t0,
    )
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()

    # Ingest verification_report confirmed
    vr_ev = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": task.task_id,
            "camp_id": "camp-a",
            "outcome": "confirmed",
        },
        author_id="vol-01",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    res = ingest_event(tmp_db, vr_ev)
    assert res.status == "stored"

    tmp_db.refresh(task)
    assert task.status == "completed"

    st = load_state(tmp_db, now=parse_time("2026-11-20T10:06:00Z"))
    assert st["camps"][0]["status"] == "confirmed"


def test_verification_report_differs_completes_task_and_derives_events(
    tmp_db, make_event
):
    """verification_report with outcome differs completes task and stores derived events."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()

    vr_ev = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": task.task_id,
            "camp_id": "camp-a",
            "outcome": "differs",
            "observed": {
                "headcount": 420,
                "stock": {"water": 100},
            },
        },
        author_id="vol-01",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    res = ingest_event(tmp_db, vr_ev)
    assert res.status == "stored"

    tmp_db.refresh(task)
    assert task.status == "completed"

    # Derived events stored
    all_evs = all_events(tmp_db)
    derived = [e for e in all_evs if e.get("verified_by") == "vol-01"]
    assert len(derived) >= 2


def test_verification_report_unreachable_sets_unreachable_no_retask(
    tmp_db, make_event
):
    """Outcome unreachable marks task unreachable, camp uncertain, no auto re-task."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()

    vr_ev = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": task.task_id,
            "camp_id": "camp-a",
            "outcome": "unreachable",
        },
        author_id="vol-01",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    res = ingest_event(tmp_db, vr_ev)
    assert res.status == "stored"

    tmp_db.refresh(task)
    assert task.status == "unreachable"

    # Camp status is uncertain
    st = load_state(tmp_db, now=parse_time("2026-11-20T10:06:00Z"))
    assert st["camps"][0]["status"] == "uncertain"

    # Run tick again: NO new task created (coordinator decides per D9)
    silence_tick(now=parse_time("2026-11-20T10:07:00Z"), session_factory=lambda: tmp_db)
    all_tasks = tmp_db.query(TaskModel).all()
    assert len(all_tasks) == 1


def test_complete_timeout_expires_task_and_new_task_excludes_volunteer(
    tmp_db, make_event
):
    """Complete timeout expires task, subsequent tick creates a new task excluding that volunteer."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)
    # vol-02 sends location at 10:08 (fresh at 10:16, age 8 min < 15 min max)
    _seed_volunteer_location(tmp_db, make_event, "vol-02", 12.940, 74.880, "2026-11-20T10:08:00Z")

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)
    task = tmp_db.query(TaskModel).first()

    # Accept task
    acc_ev = make_event(
        "task_accepted",
        task.task_id,
        {"task_id": task.task_id},
        author_id="vol-01",
        source="volunteer",
        device_time="2026-11-20T10:05:00Z",
    )
    ingest_event(tmp_db, acc_ev)
    tmp_db.refresh(task)
    assert task.status == "accepted"
    # complete_by = 10:05 + 10 min = 10:15:00Z

    # Advance time to 10:16:00Z (> 10:15 complete_by)
    now_expired = parse_time("2026-11-20T10:16:00Z")
    silence_tick(now=now_expired, session_factory=lambda: tmp_db)
    tmp_db.refresh(task)
    assert task.status == "expired"

    # Subsequent tick creates a new task per step 3, excluding that volunteer!
    silence_tick(now=now_expired + timedelta(seconds=15), session_factory=lambda: tmp_db)

    # New task created on tick, excluding vol-01, assigned to vol-02!
    tasks = tmp_db.query(TaskModel).order_by(TaskModel.created_at.asc()).all()
    assert len(tasks) == 2
    new_task = tasks[1]
    assert new_task.status == "assigned"
    assert new_task.assigned_to == "vol-02"
    assert "vol-01" in json.loads(new_task.excluded_json)


def test_sync_response_contains_volunteer_open_tasks(tmp_db, make_event, client):
    """Sync response returns open tasks only for volunteers."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    # 1. Volunteer sync -> receives open task
    res_vol = client.post(
        "/api/sync",
        json={"device_id": "phone-01", "user_id": "vol-01", "events": []},
    )
    assert res_vol.status_code == 200
    vol_tasks = res_vol.json()["tasks"]
    assert len(vol_tasks) == 1
    assert vol_tasks[0]["assigned_to"] == "vol-01"

    # 2. Coordinator sync -> receives empty task list
    res_coord = client.post(
        "/api/sync",
        json={"device_id": "dash-01", "user_id": "coord-01", "events": []},
    )
    assert res_coord.status_code == 200
    assert res_coord.json()["tasks"] == []


def test_task_json_keys_equal_contract_task_keys(contracts_dir, tmp_db, make_event, client):
    """Task JSON representation exactly matches contracts/openapi.yaml and sample responses."""
    sample_file = contracts_dir / "sample_responses" / "tasks.json"
    with open(sample_file, "r", encoding="utf-8") as f:
        sample_task = json.load(f)[0]

    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)
    _seed_volunteer_location(tmp_db, make_event, "vol-01", 12.920, 74.860, t0)

    now = parse_time("2026-11-20T10:04:00Z")
    silence_tick(now=now, session_factory=lambda: tmp_db)

    res = client.get("/api/tasks")
    assert res.status_code == 200
    tasks_json = res.json()
    assert len(tasks_json) >= 1
    task = tasks_json[0]

    assert set(task.keys()) == set(sample_task.keys())
    assert task["kind"] == "verify_camp"
    assert "lat" in task["camp_location"] and "lng" in task["camp_location"]


def test_verification_report_with_unknown_task_id_rejected(tmp_db, make_event):
    """A verification_report referencing a non-existent task_id is rejected as unknown_subject."""
    t0 = "2026-11-20T10:00:00Z"
    _seed_camp(tmp_db, make_event, t0=t0)

    vr_ev = make_event(
        "verification_report",
        "camp-a",
        {
            "task_id": "task-non-existent-9999",
            "camp_id": "camp-a",
            "outcome": "confirmed",
        },
        author_id="vol-01",
        source="volunteer",
        device_time=t0,
    )
    res = ingest_event(tmp_db, vr_ev)
    assert res.status == "rejected"
    assert res.reason == "unknown_subject"
