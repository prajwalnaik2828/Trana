"""Unit tests for Trust Engine confidence scoring, freshness, corroboration, and bands.
Owner: Person A.
"""

from copy import deepcopy
from datetime import datetime, timezone

import pytest

from app import settings
from app.events.models import parse_time
from app.trust.confidence import (
    band_for,
    compute_confidences,
    freshness,
    half_life,
    source_trust,
)


def test_freshness_half_life():
    """Freshness is exactly 0.5 at one half-life."""
    for ev_type, hl in settings.FRESHNESS_HALF_LIFE_MIN.items():
        assert half_life(ev_type) == hl
        assert freshness(ev_type, hl) == 0.5
        assert freshness(ev_type, 0.0) == 1.0
        assert freshness(ev_type, 2 * hl) == 0.25


def test_source_trust_values():
    """Trust values match settings, verified_by is 1.0, unlisted source is 0.0."""
    # Specific sources
    assert source_trust({"source": "verification_report"}) == 1.0
    assert source_trust({"source": "camp_lead"}) == settings.SOURCE_TRUST["camp_lead"]
    assert source_trust({"source": "volunteer"}) == settings.SOURCE_TRUST["volunteer"]
    assert source_trust({"source": "simulated_sensor"}) == settings.SOURCE_TRUST["simulated_sensor"]
    assert source_trust({"source": "citizen"}) == settings.SOURCE_TRUST["citizen"]
    assert source_trust({"source": "coordinator"}) == settings.SOURCE_TRUST["coordinator"]

    # Any source with verified_by set becomes 1.0
    assert source_trust({"source": "citizen", "verified_by": "vol-123"}) == 1.0
    assert source_trust({"type": "verification_report", "source": "volunteer"}) == 1.0

    # Unlisted source falls back to 0.0
    assert source_trust({"source": "unknown_actor"}) == 0.0


def test_confidence_cap_at_one(make_event):
    """Confidence is capped at settings.CONFIDENCE_MAX (1.0)."""
    now = parse_time("2026-11-20T10:00:00Z")
    # ev1 has verified_by=1.0 and is the latest fact. ev2 is an agreeing report from another author.
    # 1.0 * 1.0 * 1.2 = 1.2 -> capped at 1.0.
    ev2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 105},
        author_id="lead-2",
        device_time="2026-11-20T09:59:00Z",
        server_time="2026-11-20T09:59:00Z",
        seq=1,
    )
    ev1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="lead-1",
        verified_by="lead-1",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
        seq=2,
    )
    res = compute_confidences([ev2, ev1], now)
    fact = res[("camp_status", "camp-a")]
    assert fact["agreed"] is True
    assert fact["corroboration"] == settings.CORROBORATION_AGREE_MULTIPLIER
    assert fact["confidence"] == settings.CONFIDENCE_MAX


def test_corroboration_agree_multiplier(make_event):
    """Second agreeing source within half-life multiplies confidence by CORROBORATION_AGREE_MULTIPLIER."""
    now = parse_time("2026-11-20T10:00:00Z")
    ev1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="user-1",
        source="volunteer",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    # Alone
    res_alone = compute_confidences([ev1], now)
    fact_alone = res_alone[("camp_status", "camp-a")]
    assert fact_alone["agreed"] is False
    assert fact_alone["corroboration"] == 1.0

    # With agreeing report from user-2 (relative diff 5/105 < 0.25)
    ev2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 105},
        author_id="user-2",
        source="volunteer",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res_agree = compute_confidences([ev1, ev2], now)
    fact_agree = res_agree[("camp_status", "camp-a")]
    assert fact_agree["agreed"] is True
    assert fact_agree["conflicted"] is False
    assert fact_agree["corroboration"] == settings.CORROBORATION_AGREE_MULTIPLIER
    assert fact_agree["confidence"] == pytest.approx(
        fact_alone["confidence"] * settings.CORROBORATION_AGREE_MULTIPLIER
    )


def test_corroboration_conflict_multiplier(make_event):
    """Conflicting report from another author multiplies confidence by CORROBORATION_CONFLICT_MULTIPLIER."""
    now = parse_time("2026-11-20T10:00:00Z")
    ev1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="user-1",
        source="volunteer",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    # Conflicting headcount (200 vs 100, rel diff 100/200 = 0.5 > 0.25)
    ev2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 200},
        author_id="user-2",
        source="volunteer",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res = compute_confidences([ev1, ev2], now)
    fact = res[("camp_status", "camp-a")]
    assert fact["conflicted"] is True
    assert fact["corroboration"] == settings.CORROBORATION_CONFLICT_MULTIPLIER
    expected = settings.SOURCE_TRUST["volunteer"] * settings.CORROBORATION_CONFLICT_MULTIPLIER
    assert fact["confidence"] == pytest.approx(expected)


def test_conflict_beats_agree(make_event):
    """When both agree and conflict exist from other authors, conflict wins."""
    now = parse_time("2026-11-20T10:02:00Z")
    ev_agree = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 102},
        author_id="user-2",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
        seq=1,
    )
    ev_conflict = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 400},
        author_id="user-3",
        device_time="2026-11-20T10:00:30Z",
        server_time="2026-11-20T10:00:30Z",
        seq=2,
    )
    # ev1 is latest primary fact with headcount 100
    ev1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="user-1",
        device_time="2026-11-20T10:01:00Z",
        server_time="2026-11-20T10:01:00Z",
        seq=3,
    )
    res = compute_confidences([ev_agree, ev_conflict, ev1], now)
    fact = res[("camp_status", "camp-a")]
    assert fact["agreed"] is True
    assert fact["conflicted"] is True
    assert fact["corroboration"] == settings.CORROBORATION_CONFLICT_MULTIPLIER


def test_same_author_does_not_corroborate_self(make_event):
    """Reports from the same author_id do not trigger agreement or conflict with oneself."""
    now = parse_time("2026-11-20T10:00:00Z")
    ev1 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 100},
        author_id="user-1",
        device_time="2026-11-20T09:58:00Z",
        server_time="2026-11-20T09:58:00Z",
        seq=1,
    )
    ev2 = make_event(
        "camp_status",
        "camp-a",
        {"headcount": 500},  # vastly different, but same author!
        author_id="user-1",
        device_time="2026-11-20T09:59:00Z",
        server_time="2026-11-20T09:59:00Z",
        seq=2,
    )
    res = compute_confidences([ev1, ev2], now)
    fact = res[("camp_status", "camp-a")]
    assert fact["agreed"] is False
    assert fact["conflicted"] is False
    assert fact["corroboration"] == 1.0


def test_band_boundaries():
    """Exact boundaries: >= 0.70 confirmed, 0.40 - 0.69 unconfirmed, < 0.40 uncertain."""
    assert settings.BAND_CONFIRMED_MIN == 0.70
    assert settings.BAND_UNCONFIRMED_MIN == 0.40

    assert band_for(0.70) == "confirmed"
    assert band_for(0.85) == "confirmed"
    assert band_for(0.6999) == "unconfirmed"
    assert band_for(0.40) == "unconfirmed"
    assert band_for(0.3999) == "uncertain"
    assert band_for(0.0) == "uncertain"


def test_road_closed_class_rule(make_event):
    """Road closed class: blocked and flooded agree with each other; open vs closed conflicts."""
    now = parse_time("2026-11-20T10:00:00Z")

    # 1. blocked vs flooded: both closed -> agree
    ev_blocked = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "blocked"},
        author_id="user-1",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    ev_flooded = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "flooded"},
        author_id="user-2",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res1 = compute_confidences([ev_blocked, ev_flooded], now)
    assert res1[("road_status", "road-r1")]["agreed"] is True
    assert res1[("road_status", "road-r1")]["conflicted"] is False

    # 2. open vs blocked -> conflict
    ev_open = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "open"},
        author_id="user-3",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res2 = compute_confidences([ev_blocked, ev_open], now)
    assert res2[("road_status", "road-r1")]["conflicted"] is True


def test_road_status_unknown_neutral(make_event):
    """Status 'unknown' is neutral: neither agrees nor conflicts."""
    now = parse_time("2026-11-20T10:00:00Z")
    ev_clear = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "open"},
        author_id="user-1",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    ev_unknown = make_event(
        "road_status",
        "road-r1",
        {"road_id": "road-r1", "status": "unknown"},
        author_id="user-2",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res = compute_confidences([ev_clear, ev_unknown], now)
    fact = res[("road_status", "road-r1")]
    assert fact["agreed"] is False
    assert fact["conflicted"] is False
    assert fact["corroboration"] == 1.0


def test_ordinal_agreement(make_event):
    """Ordinal fields agree within settings.ORDINAL_AGREE_STEPS steps, otherwise conflict."""
    assert settings.ORDINAL_AGREE_STEPS == 1
    now = parse_time("2026-11-20T10:00:00Z")

    # water_level: ankle (0) vs knee (1) -> agree (diff 1)
    ev_w1 = make_event(
        "water_level",
        "sec-1",
        {"sector_id": "sec-1", "level": "ankle"},
        author_id="u1",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    ev_w2 = make_event(
        "water_level",
        "sec-1",
        {"sector_id": "sec-1", "level": "knee"},
        author_id="u2",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res_w_agree = compute_confidences([ev_w1, ev_w2], now)
    assert res_w_agree[("water_level", "sec-1")]["agreed"] is True
    assert res_w_agree[("water_level", "sec-1")]["conflicted"] is False

    # water_level: ankle (0) vs waist (2) -> conflict (diff 2)
    ev_w3 = make_event(
        "water_level",
        "sec-1",
        {"sector_id": "sec-1", "level": "waist"},
        author_id="u3",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res_w_conflict = compute_confidences([ev_w1, ev_w3], now)
    assert res_w_conflict[("water_level", "sec-1")]["conflicted"] is True

    # landslide_risk: low (0) vs medium (1) -> agree; low (0) vs high (2) -> conflict
    ev_l1 = make_event(
        "landslide_risk",
        "sec-1",
        {"sector_id": "sec-1", "risk": "low"},
        author_id="u1",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    ev_l2 = make_event(
        "landslide_risk",
        "sec-1",
        {"sector_id": "sec-1", "risk": "medium"},
        author_id="u2",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res_l_agree = compute_confidences([ev_l1, ev_l2], now)
    assert res_l_agree[("landslide_risk", "sec-1")]["agreed"] is True

    ev_l3 = make_event(
        "landslide_risk",
        "sec-1",
        {"sector_id": "sec-1", "risk": "high"},
        author_id="u3",
        device_time="2026-11-20T10:00:00Z",
        server_time="2026-11-20T10:00:00Z",
    )
    res_l_conflict = compute_confidences([ev_l1, ev_l3], now)
    assert res_l_conflict[("landslide_risk", "sec-1")]["conflicted"] is True


def test_compute_confidences_purity(make_event, monkeypatch):
    """compute_confidences does not mutate its inputs and does not access the database."""
    events = [
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 100},
            author_id="u1",
            device_time="2026-11-20T10:00:00Z",
            server_time="2026-11-20T10:00:00Z",
        ),
        make_event(
            "camp_status",
            "camp-a",
            {"headcount": 110},
            author_id="u2",
            device_time="2026-11-20T10:01:00Z",
            server_time="2026-11-20T10:01:00Z",
        ),
    ]
    events_clone = deepcopy(events)

    def fail_on_db(*args, **kwargs):
        raise RuntimeError("Database access is forbidden in compute_confidences!")

    monkeypatch.setattr("app.db.SessionLocal", fail_on_db)

    now = parse_time("2026-11-20T10:05:00Z")
    res = compute_confidences(events, now)

    assert events == events_clone, "compute_confidences mutated input events!"
    assert ("camp_status", "camp-a") in res
