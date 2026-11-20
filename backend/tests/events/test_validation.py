"""Tests for event schema and Decision 22 validation.
Owner: Person A.
"""

from pathlib import Path
import pytest
from app.events.models import to_iso_z, utc_now
from app.events.store import append_event, ingest_event
from app.events.validation import SUBJECT_CHECKERS, validate_event


def _seed_sites(tmp_db, make_event):
    """Seed standard camps and depots for validation testing."""
    for camp_id, name in [
        ("camp-a", "Camp A"),
        ("camp-b", "Camp B"),
        ("camp-c", "Camp C"),
        ("camp-d", "Camp D"),
        ("camp-e", "Camp E"),
    ]:
        ev = make_event(
            "site_registered",
            camp_id,
            {
                "kind": "camp",
                "name": name,
                "location": {"lat": 12.9, "lng": 74.8},
                "capacity": 500,
                "access_difficulty": 0.5,
            },
            source="coordinator",
            author_id="coord-01",
        )
        append_event(tmp_db, ev)

    for depot_id, name in [("depot-north", "North Depot"), ("depot-1", "Depot 1")]:
        ev = make_event(
            "site_registered",
            depot_id,
            {
                "kind": "depot",
                "name": name,
                "location": {"lat": 12.95, "lng": 74.85},
            },
            source="coordinator",
            author_id="coord-01",
        )
        append_event(tmp_db, ev)


def test_sample_events_validate(tmp_db, contracts_dir, make_event, monkeypatch):
    """Every file in contracts/sample_events/ validates once sites exist."""
    _seed_sites(tmp_db, make_event)

    # Register fake checkers for task, allocation and decision
    monkeypatch.setitem(SUBJECT_CHECKERS, "task_accepted", lambda s, e: True)
    monkeypatch.setitem(SUBJECT_CHECKERS, "verification_task", lambda s, e: True)
    monkeypatch.setitem(SUBJECT_CHECKERS, "delivery_update", lambda s, e: True)
    monkeypatch.setitem(SUBJECT_CHECKERS, "decision", lambda s, e: True)

    sample_dir = contracts_dir / "sample_events"
    for sample_file in sample_dir.glob("*.json"):
        import json

        with open(sample_file, "r", encoding="utf-8") as f:
            data = json.load(f)

        if isinstance(data, list):
            for item in data:
                err = validate_event(tmp_db, item)
                assert err is None, f"Failed in {sample_file.name}: {err}"
        else:
            err = validate_event(tmp_db, data)
            assert err is None, f"Failed in {sample_file.name}: {err}"


def test_unknown_type(tmp_db, make_event):
    """Event with unknown type produces unknown_type reason."""
    ev = make_event("unknown_custom_type", "camp-a", {})
    err = validate_event(tmp_db, ev)
    assert err is not None
    assert err[0] == "unknown_type"


def test_missing_required_fields(tmp_db, make_event):
    """Each missing required field produces invalid_schema."""
    required = [
        "id",
        "type",
        "subject",
        "payload",
        "severity",
        "source",
        "author_id",
        "device_time",
        "schema_version",
    ]
    for field in required:
        ev = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
        del ev[field]
        err = validate_event(tmp_db, ev)
        assert err is not None, f"Expected error when missing {field}"
        assert err[0] == "invalid_schema", f"Field {field} got {err}"


def test_extra_field_produces_invalid_schema(tmp_db, make_event):
    """Extra unexpected field violates additionalProperties: false."""
    ev = make_event("road_status", "r1", {"road_id": "r1", "status": "open"})
    ev["extra_unexpected_field"] = "forbidden"
    err = validate_event(tmp_db, ev)
    assert err is not None
    assert err[0] == "invalid_schema"


def test_payload_id_mismatch_produces_invalid_schema(tmp_db, make_event):
    """Payload ID != subject produces invalid_schema for each of the 8 types."""
    cases = [
        ("road_status", "r1", {"road_id": "r2", "status": "open"}),
        ("water_level", "s1", {"sector_id": "s2", "level": "knee"}),
        ("landslide_risk", "s1", {"sector_id": "s2", "risk": "low"}),
        (
            "team_dispatch",
            "s1",
            {"sector_id": "s2", "team_name": "T1", "action": "departed"},
        ),
        ("task_accepted", "t1", {"task_id": "t2"}),
        (
            "verification_report",
            "camp-a",
            {"camp_id": "camp-b", "task_id": "t1", "outcome": "confirmed"},
        ),
        (
            "delivery_update",
            "alloc-1",
            {
                "allocation_id": "alloc-2",
                "camp_id": "camp-a",
                "item": "water",
                "quantity": 10,
                "status": "assigned",
            },
        ),
        (
            "decision",
            "plan-1",
            {
                "plan_id": "plan-2",
                "action": "approved",
                "reasons": [],
                "approved_by": "coord-01",
            },
        ),
    ]

    for ev_type, subject, payload in cases:
        ev = make_event(ev_type, subject, payload)
        err = validate_event(tmp_db, ev)
        assert err is not None, f"Expected error for {ev_type}"
        assert err[0] == "invalid_schema", f"{ev_type} expected invalid_schema, got {err}"


def test_unknown_subject_camp_status(tmp_db, make_event):
    """camp_status for unregistered camp returns unknown_subject."""
    ev = make_event(
        "camp_status",
        "unregistered-camp",
        {"headcount": 100, "capacity": 200, "vulnerable_counts": {}},
    )
    err = validate_event(tmp_db, ev)
    assert err is not None
    assert err[0] == "unknown_subject"


def test_stock_report_for_registered_camp_and_depot(tmp_db, make_event):
    """stock_report accepted for registered camp and for registered depot."""
    _seed_sites(tmp_db, make_event)

    ev_camp = make_event(
        "stock_report",
        "camp-a",
        {"item": "water", "quantity": 100, "unit": "person_days"},
    )
    assert validate_event(tmp_db, ev_camp) is None

    ev_depot = make_event(
        "stock_report",
        "depot-north",
        {"item": "water", "quantity": 500, "unit": "person_days"},
    )
    assert validate_event(tmp_db, ev_depot) is None

    ev_unreg = make_event(
        "stock_report",
        "unknown-site",
        {"item": "water", "quantity": 100, "unit": "person_days"},
    )
    err = validate_event(tmp_db, ev_unreg)
    assert err is not None
    assert err[0] == "unknown_subject"


def test_volunteer_location_validation(tmp_db, make_event):
    """volunteer_location subject must equal author_id and location is required."""
    # Mismatched subject and author_id -> unknown_subject
    ev_mismatch = make_event(
        "volunteer_location",
        "vol-01",
        {},
        source="volunteer",
        author_id="vol-02",
        location={"lat": 12.9, "lng": 74.8},
    )
    err = validate_event(tmp_db, ev_mismatch)
    assert err is not None
    assert err[0] == "unknown_subject"

    # Missing location -> invalid_schema
    ev_no_loc = make_event(
        "volunteer_location",
        "vol-01",
        {},
        source="volunteer",
        author_id="vol-01",
    )
    err_loc = validate_event(tmp_db, ev_no_loc)
    assert err_loc is not None
    assert err_loc[0] == "invalid_schema"

    # Valid
    ev_valid = make_event(
        "volunteer_location",
        "vol-01",
        {},
        source="volunteer",
        author_id="vol-01",
        location={"lat": 12.9, "lng": 74.8},
    )
    assert validate_event(tmp_db, ev_valid) is None


def test_task_accepted_subject_checker_toggle(tmp_db, make_event, monkeypatch):
    """task_accepted rejected with unknown_subject by default and accepted after registering checker."""
    ev = make_event(
        "task_accepted",
        "task-9999",
        {"task_id": "task-9999"},
        source="volunteer",
        author_id="vol-01",
    )
    # Default: unknown_subject
    err = validate_event(tmp_db, ev)
    assert err is not None
    assert err[0] == "unknown_subject"

    # Register checker via monkeypatch
    monkeypatch.setitem(SUBJECT_CHECKERS, "task_accepted", lambda s, e: True)
    assert validate_event(tmp_db, ev) is None


def test_client_sent_server_time_and_seq_ignored(tmp_db, make_event):
    """Client-sent server_time and seq pass schema validation and are overwritten on ingest."""
    ev = make_event(
        "road_status",
        "r1",
        {"road_id": "r1", "status": "open"},
        server_time="2020-01-01T00:00:00Z",
        seq=99999,
    )
    assert validate_event(tmp_db, ev) is None

    result = ingest_event(tmp_db, ev)
    assert result.status == "stored"
    assert result.event_out["seq"] == 1
    assert result.event_out["server_time"] != "2020-01-01T00:00:00Z"
