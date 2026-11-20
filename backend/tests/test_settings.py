"""Tests for backend/app/settings.py (SECTION A)."""

import json
from pathlib import Path
import pytest
from app import settings


def test_join_codes_structure_and_unique_user_ids():
    """Every JOIN_CODES entry has the four keys and a valid role; user_ids are unique."""
    valid_roles = {"camp_lead", "volunteer", "coordinator"}
    required_keys = {"role", "user_id", "camp_id", "display_name"}

    user_ids = []
    for code, info in settings.JOIN_CODES.items():
        assert required_keys.issubset(
            info.keys()
        ), f"Missing keys in {code}: {info.keys()}"
        assert (
            info["role"] in valid_roles
        ), f"Invalid role {info['role']} in {code}"
        user_ids.append(info["user_id"])

    assert len(user_ids) == len(
        set(user_ids)
    ), "user_id values in JOIN_CODES must be unique"


def test_join_codes_match_sample_response():
    """user_id, role, camp_id and display_name in join_response.json match settings.JOIN_CODES."""
    sample_path = (
        Path(__file__).resolve().parents[2]
        / "contracts"
        / "sample_responses"
        / "join_response.json"
    )
    with open(sample_path, "r", encoding="utf-8") as f:
        sample_data = json.load(f)

    user_id = sample_data["user_id"]
    matching_code = None
    for code, info in settings.JOIN_CODES.items():
        if info["user_id"] == user_id:
            matching_code = code
            break

    assert matching_code is not None, f"user_id {user_id} not found in JOIN_CODES"
    matched_entry = settings.JOIN_CODES[matching_code]
    assert matched_entry["role"] == sample_data["role"]
    assert matched_entry["camp_id"] == sample_data["camp_id"]
    assert matched_entry["display_name"] == sample_data["display_name"]


def test_score_weights_sum_to_one():
    """SCORE_WEIGHTS sum to 1.0 (using pytest.approx)."""
    assert sum(settings.SCORE_WEIGHTS.values()) == pytest.approx(1.0)


def test_silent_after_min():
    """SILENT_AFTER_MIN == 3.0 with defaults."""
    assert settings.SILENT_AFTER_MIN == 3.0


def test_confidence_bands_order():
    """BAND_UNCONFIRMED_MIN < BAND_CONFIRMED_MIN."""
    assert settings.BAND_UNCONFIRMED_MIN < settings.BAND_CONFIRMED_MIN


def test_volunteer_user_ids():
    """volunteer_user_ids() returns 3 ids, sorted."""
    vol_ids = settings.volunteer_user_ids()
    assert len(vol_ids) == 3
    assert vol_ids == sorted(vol_ids)
    assert vol_ids == ["vol-01", "vol-02", "vol-03"]


def test_source_trust_no_system_key():
    """SOURCE_TRUST has no 'system' key."""
    assert "system" not in settings.SOURCE_TRUST
