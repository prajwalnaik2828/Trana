"""Unit tests for silent camp detection, uncertain status, and silence_tick.
Owner: Person A.
"""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
import pytest

from app import db, settings
from app.events.camp_state import camp_state, load_state
from app.events.models import parse_time, to_iso_z
from app.events.store import append_event
from app.main import app
from app.trust import silence
from app.trust.silence import is_silent, silence_reference_time, silence_tick


def test_silent_threshold_2_9_vs_3_1(make_event, monkeypatch):
    """Camp reporting 2.9 min ago is not silent, 3.1 min ago is silent."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )
    ev_status = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=2,
    )
    events = [ev_camp, ev_status]

    # 2.9 minutes later -> not silent (2.9 <= 3.0)
    now_2_9 = t0 + timedelta(seconds=2.9 * 60)
    st_2_9 = camp_state(events, now=now_2_9)
    assert st_2_9["camps"][0]["silent"] is False

    # 3.1 minutes later -> silent (3.1 > 3.0)
    now_3_1 = t0 + timedelta(seconds=3.1 * 60)
    st_3_1 = camp_state(events, now=now_3_1)
    assert st_3_1["camps"][0]["silent"] is True


def test_silent_camp_status_uncertain_and_flags(make_event, monkeypatch):
    """Silent camp has status uncertain and flags ['silent', 'provisional']."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {
            "kind": "camp",
            "name": "Camp A",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )
    ev_status = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=2,
    )

    now_silent = t0 + timedelta(minutes=4)  # 4 min > 3 min
    st = camp_state([ev_camp, ev_status], now=now_silent)
    camp = st["camps"][0]

    assert camp["silent"] is True
    assert camp["status"] == "uncertain"
    assert camp["flags"] == ["silent", "provisional"]


def test_silent_camp_not_dropped_from_camps_list(make_event, monkeypatch):
    """A silent camp is NOT dropped from the camps list (never hidden or dropped)."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_c1 = make_event(
        "site_registered",
        "camp-a",
        {"kind": "camp", "name": "Camp A", "location": {"lat": 12.9, "lng": 74.8}, "capacity": 500, "access_difficulty": 0.2},
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )
    ev_c2 = make_event(
        "site_registered",
        "camp-b",
        {"kind": "camp", "name": "Camp B", "location": {"lat": 12.8, "lng": 74.7}, "capacity": 300, "access_difficulty": 0.1},
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=2,
    )
    # camp-a reported at t0 (becomes silent at 10:05)
    ev_s1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=3,
    )
    # camp-b reported at 10:04 (active)
    ev_s2 = make_event(
        "camp_status",
        "camp-b",
        {"headcount": 50},
        device_time=to_iso_z(t0 + timedelta(minutes=4)),
        server_time=to_iso_z(t0 + timedelta(minutes=4)),
        seq=4,
    )

    now = t0 + timedelta(minutes=5)
    st = camp_state([ev_c1, ev_c2, ev_s1, ev_s2], now=now)

    assert len(st["camps"]) == 2
    camps_by_id = {c["camp_id"]: c for c in st["camps"]}
    assert "camp-a" in camps_by_id
    assert "camp-b" in camps_by_id
    assert camps_by_id["camp-a"]["silent"] is True
    assert camps_by_id["camp-b"]["silent"] is False


def test_never_reported_camp_rules(make_event, monkeypatch):
    """Never-reported camp rules: confidence 0, uncertain, provisional, silent after SILENT_AFTER_MIN."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-new",
        {
            "kind": "camp",
            "name": "Camp New",
            "location": {"lat": 12.9, "lng": 74.8},
            "capacity": 500,
            "access_difficulty": 0.2,
        },
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )

    # 1. Before 3 min: confidence 0, uncertain, flags ['provisional'], silent is False, last_report_at is None
    now_fresh = t0 + timedelta(minutes=2)
    st_fresh = camp_state([ev_camp], now=now_fresh)
    c_fresh = st_fresh["camps"][0]
    assert c_fresh["confidence"] == 0.0
    assert c_fresh["status"] == "uncertain"
    assert c_fresh["silent"] is False
    assert c_fresh["flags"] == ["provisional"]
    assert c_fresh["last_report_at"] is None

    # 2. After 3 min (e.g. 4 min): silent is True, flags ['silent', 'provisional'], last_report_at is None
    now_silent = t0 + timedelta(minutes=4)
    st_silent = camp_state([ev_camp], now=now_silent)
    c_silent = st_silent["camps"][0]
    assert c_silent["confidence"] == 0.0
    assert c_silent["status"] == "uncertain"
    assert c_silent["silent"] is True
    assert c_silent["flags"] == ["silent", "provisional"]
    assert c_silent["last_report_at"] is None


def test_new_report_clears_silent(make_event, monkeypatch):
    """A new report clears silent status."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {"kind": "camp", "name": "Camp A", "location": {"lat": 12.9, "lng": 74.8}, "capacity": 500, "access_difficulty": 0.2},
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )
    ev_s1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=2,
    )

    # At 4 min: silent
    st_silent = camp_state([ev_camp, ev_s1], now=t0 + timedelta(minutes=4))
    assert st_silent["camps"][0]["silent"] is True

    # New report at 4.5 min
    t_new = t0 + timedelta(minutes=4, seconds=30)
    ev_s2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 110},
        author_id="lead-1",
        device_time=to_iso_z(t_new),
        server_time=to_iso_z(t_new),
        seq=3,
    )

    # At 5 min: not silent (only 0.5 min since new report)
    st_recovered = camp_state([ev_camp, ev_s1, ev_s2], now=t0 + timedelta(minutes=5))
    c_rec = st_recovered["camps"][0]
    assert c_rec["silent"] is False
    assert "silent" not in c_rec["flags"]


def test_state_version_changes_when_camp_becomes_silent(make_event, monkeypatch):
    """state_version changes when a camp transitions into silence."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    ev_camp = make_event(
        "site_registered",
        "camp-a",
        {"kind": "camp", "name": "Camp A", "location": {"lat": 12.9, "lng": 74.8}, "capacity": 500, "access_difficulty": 0.2},
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=1,
    )
    ev_status = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        device_time=to_iso_z(t0),
        server_time=to_iso_z(t0),
        seq=2,
    )
    events = [ev_camp, ev_status]

    st_active = camp_state(events, now=t0 + timedelta(minutes=2))
    st_silent = camp_state(events, now=t0 + timedelta(minutes=4))

    assert st_active["camps"][0]["silent"] is False
    assert st_silent["camps"][0]["silent"] is True
    assert st_active["state_version"] != st_silent["state_version"]


def test_silence_tick_publishes_state_changed_once_for_transition(
    tmp_db, make_event, monkeypatch
):
    """silence_tick publishes state_changed once for a transition and not again for the same state."""
    monkeypatch.setattr(settings, "SCENARIO_MINUTE_SECONDS", 60)
    t0 = parse_time("2026-11-20T10:00:00Z")

    append_event(
        tmp_db,
        make_event(
            "site_registered",
            "camp-a",
            {"kind": "camp", "name": "Camp A", "location": {"lat": 12.9, "lng": 74.8}, "capacity": 500, "access_difficulty": 0.2},
            device_time=to_iso_z(t0),
            server_time=to_iso_z(t0),
            seq=1,
        ),
    )
    append_event(
        tmp_db,
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            author_id="lead-1",
            device_time=to_iso_z(t0),
            server_time=to_iso_z(t0),
            seq=2,
        ),
    )

    published = []
    monkeypatch.setattr(
        "app.events.stream.broadcaster.publish",
        lambda name, data: published.append((name, data)),
    )

    # Reset module state
    silence._last_silent = set()

    # 1. At 2 min (not silent): no transition, no state_changed
    silence_tick(now=t0 + timedelta(minutes=2), session_factory=lambda: tmp_db)
    assert not any(name == "state_changed" for name, _ in published)

    # 2. At 4 min (camp becomes silent): publishes state_changed
    published.clear()
    silence_tick(now=t0 + timedelta(minutes=4), session_factory=lambda: tmp_db)
    state_changed_events = [data for name, data in published if name == "state_changed"]
    assert len(state_changed_events) == 1
    assert state_changed_events[0] == {"camp_ids": ["camp-a"]}

    # 3. At 4.5 min (still silent): no transition -> NOT published again
    published.clear()
    silence_tick(now=t0 + timedelta(minutes=4, seconds=30), session_factory=lambda: tmp_db)
    assert not any(name == "state_changed" for name, _ in published)


def test_scheduler_not_started_when_disabled(monkeypatch):
    """APScheduler is not started when TRANA_DISABLE_SCHEDULER=1."""
    monkeypatch.setenv("TRANA_DISABLE_SCHEDULER", "1")
    with TestClient(app, raise_server_exceptions=False):
        assert app.state.scheduler is None


def test_scheduler_started_when_enabled(monkeypatch):
    """APScheduler is started when TRANA_DISABLE_SCHEDULER is not 1."""
    monkeypatch.setenv("TRANA_DISABLE_SCHEDULER", "0")
    with TestClient(app, raise_server_exceptions=False):
        assert app.state.scheduler is not None
        assert app.state.scheduler.running is True
