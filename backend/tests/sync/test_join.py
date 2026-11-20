"""Tests for POST /api/join.
Owner: Person A.
"""

import json
from pathlib import Path
from app import settings


def test_each_settings_code_returns_200(client):
    """Every code in settings.JOIN_CODES returns 200 with all 4 required keys."""
    expected_keys = {"user_id", "role", "camp_id", "display_name"}
    for code, info in settings.JOIN_CODES.items():
        res = client.post("/api/join", json={"code": code})
        assert res.status_code == 200, f"Code {code} failed with {res.text}"
        data = res.json()
        assert expected_keys.issubset(data.keys())
        assert data["user_id"] == info["user_id"]
        assert data["role"] == info["role"]
        assert data["camp_id"] == info["camp_id"]
        assert data["display_name"] == info["display_name"]


def test_join_code_normalization(client):
    """Lower-case and leading/trailing whitespace codes are normalized successfully."""
    res = client.post("/api/join", json={"code": "  vol-01  "})
    assert res.status_code == 200
    data = res.json()
    assert data["user_id"] == "vol-01"
    assert data["role"] == "volunteer"


def test_unknown_code_returns_404_invalid_code(client):
    """Unknown join code returns 404 with error invalid_code."""
    res = client.post("/api/join", json={"code": "UNKNOWN-CODE-999"})
    assert res.status_code == 404
    data = res.json()
    assert data["error"] == "invalid_code"
    assert "message" in data


def test_join_matches_sample_response(client, contracts_dir):
    """The response for the code matching join_response.json equals that file."""
    sample_file = contracts_dir / "sample_responses" / "join_response.json"
    with open(sample_file, "r", encoding="utf-8") as f:
        expected = json.load(f)

    res = client.post("/api/join", json={"code": "VOL-01"})
    assert res.status_code == 200
    actual = res.json()
    assert actual == expected
    assert set(expected.keys()).issubset(set(actual.keys()))
