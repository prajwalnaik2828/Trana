"""Tests for PUT and GET /api/photos/{photo_id}.
Owner: Person A.
"""

from pathlib import Path
import uuid
import pytest


@pytest.fixture
def temp_photo_dir(tmp_path, monkeypatch):
    """Isolate photo storage to a temp directory."""
    photo_dir = tmp_path / "photos"
    photo_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("PHOTO_DIR", str(photo_dir))
    return photo_dir


def test_put_valid_jpeg_and_idempotency(client, temp_photo_dir):
    """PUT valid JPEG returns 204; re-uploading returns 204 and leaves file untouched."""
    photo_id = str(uuid.uuid4())
    jpeg_bytes = b"\xff\xd8\xff" + b"\x00" * 100

    # First PUT -> 204
    res1 = client.put(
        f"/api/photos/{photo_id}",
        content=jpeg_bytes,
        headers={"Content-Type": "image/jpeg"},
    )
    assert res1.status_code == 204
    target = temp_photo_dir / f"{photo_id}.jpg"
    assert target.exists()
    assert target.read_bytes() == jpeg_bytes

    mtime_before = target.stat().st_mtime_ns

    # Second PUT with same ID -> 204, idempotent (not rewritten)
    res2 = client.put(
        f"/api/photos/{photo_id}",
        content=jpeg_bytes + b"extra",
        headers={"Content-Type": "image/jpeg"},
    )
    assert res2.status_code == 204
    mtime_after = target.stat().st_mtime_ns
    assert mtime_before == mtime_after
    assert target.read_bytes() == jpeg_bytes


def test_get_photo_success_and_not_found(client, temp_photo_dir):
    """GET returns the same bytes or 404 not_found for unknown ID."""
    photo_id = str(uuid.uuid4())
    jpeg_bytes = b"\xff\xd8\xff" + b"image_payload_data"

    # Upload
    client.put(
        f"/api/photos/{photo_id}",
        content=jpeg_bytes,
        headers={"Content-Type": "image/jpeg"},
    )

    # Fetch -> 200
    res = client.get(f"/api/photos/{photo_id}")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/jpeg"
    assert res.content == jpeg_bytes

    # Fetch unknown -> 404
    unknown_id = str(uuid.uuid4())
    res_unknown = client.get(f"/api/photos/{unknown_id}")
    assert res_unknown.status_code == 404
    data = res_unknown.json()
    assert data["error"] == "not_found"


def test_photo_validation_errors(client, temp_photo_dir, monkeypatch):
    """Invalid photo ID, wrong content type, oversize, or bad magic bytes return 422."""
    valid_id = str(uuid.uuid4())
    valid_bytes = b"\xff\xd8\xff" + b"test"

    # Bad ID format
    res_bad_id = client.put(
        "/api/photos/bad-id-not-uuid",
        content=valid_bytes,
        headers={"Content-Type": "image/jpeg"},
    )
    assert res_bad_id.status_code == 422
    assert res_bad_id.json()["error"] == "validation_error"

    res_get_bad_id = client.get("/api/photos/bad-id-not-uuid")
    assert res_get_bad_id.status_code == 422
    assert res_get_bad_id.json()["error"] == "validation_error"

    # Wrong content type
    res_wrong_type = client.put(
        f"/api/photos/{valid_id}",
        content=valid_bytes,
        headers={"Content-Type": "text/plain"},
    )
    assert res_wrong_type.status_code == 422
    assert res_wrong_type.json()["error"] == "validation_error"

    # Missing magic bytes
    res_bad_magic = client.put(
        f"/api/photos/{valid_id}",
        content=b"not-a-jpeg-file",
        headers={"Content-Type": "image/jpeg"},
    )
    assert res_bad_magic.status_code == 422
    assert res_bad_magic.json()["error"] == "validation_error"

    # Oversize photo
    monkeypatch.setattr("app.settings.PHOTO_MAX_BYTES", 10)
    res_oversize = client.put(
        f"/api/photos/{valid_id}",
        content=valid_bytes + b"longer-than-10-bytes",
        headers={"Content-Type": "image/jpeg"},
    )
    assert res_oversize.status_code == 422
    assert res_oversize.json()["error"] == "validation_error"
