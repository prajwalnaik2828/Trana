"""Photos upload and fetch router.
Owner: Person A.
"""

import os
from pathlib import Path
import re

from fastapi import APIRouter, Request, Response
from app.events.models import ApiError

router = APIRouter()

UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def _get_photo_dir() -> Path:
    from app import db

    raw = os.environ.get("PHOTO_DIR", "backend/data/photos")
    p = Path(raw)
    if not p.is_absolute():
        p = db.REPO_ROOT / p
    p.mkdir(parents=True, exist_ok=True)
    return p


@router.put("/photos/{photo_id}", status_code=204)
async def upload_photo(photo_id: str, request: Request) -> Response:
    """Upload a photo. Idempotent by photo_id."""
    if not UUID_PATTERN.match(photo_id):
        raise ApiError(
            422, "validation_error", f"Invalid photo_id format: '{photo_id}'"
        )

    from app import settings

    content_type = request.headers.get("content-type", "")
    main_type = content_type.split(";")[0].strip().lower()
    if main_type != "image/jpeg":
        raise ApiError(
            422,
            "validation_error",
            f"Content-Type must be image/jpeg, got '{content_type}'",
        )

    body = await request.body()
    if not body.startswith(b"\xff\xd8\xff"):
        raise ApiError(
            422,
            "validation_error",
            "Body does not start with JPEG bytes FF D8 FF",
        )

    if len(body) > settings.PHOTO_MAX_BYTES:
        raise ApiError(
            422,
            "validation_error",
            f"Photo exceeds max size of {settings.PHOTO_MAX_BYTES} bytes (got {len(body)})",
        )

    photo_dir = _get_photo_dir()
    target_path = photo_dir / f"{photo_id}.jpg"
    if target_path.exists():
        return Response(status_code=204)

    temp_path = photo_dir / f"{photo_id}_{os.getpid()}.tmp"
    with open(temp_path, "wb") as f:
        f.write(body)
    os.replace(temp_path, target_path)

    return Response(status_code=204)


@router.get("/photos/{photo_id}")
def get_photo(photo_id: str) -> Response:
    """Fetch a photo by ID."""
    if not UUID_PATTERN.match(photo_id):
        raise ApiError(
            422, "validation_error", f"Invalid photo_id format: '{photo_id}'"
        )

    photo_dir = _get_photo_dir()
    target_path = photo_dir / f"{photo_id}.jpg"
    if not target_path.exists():
        raise ApiError(404, "not_found", f"Photo '{photo_id}' not found")

    data = target_path.read_bytes()
    return Response(content=data, media_type="image/jpeg")
