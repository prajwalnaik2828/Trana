"""Event models, time helpers, and geographic utilities.
Owner: Person A.
"""

from datetime import datetime, timezone
import json
import math
from typing import Any

from pydantic import BaseModel, Field


def parse_time(val: str) -> datetime:
    """Parse contract ISO-8601 UTC time string with trailing Z into aware UTC datetime."""
    if not isinstance(val, str):
        raise ValueError(f"Expected time string, got {type(val)}")
    if val.endswith("Z"):
        val = val[:-1] + "+00:00"
    dt = datetime.fromisoformat(val)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def to_iso_z(dt: datetime) -> str:
    """Format datetime to ISO-8601 UTC string ending in Z."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt_utc = dt.astimezone(timezone.utc)
    iso = dt_utc.isoformat()
    if iso.endswith("+00:00"):
        return iso.removesuffix("+00:00") + "Z"
    if not iso.endswith("Z"):
        return iso + "Z"
    return iso


def utc_now() -> datetime:
    """Current UTC datetime."""
    return datetime.now(timezone.utc)


def observation_time(event: dict) -> datetime:
    """Observation time of an event = min(device_time, server_time).

    If server_time is missing or None, use device_time.
    """
    device_time = parse_time(event["device_time"])
    server_time_str = event.get("server_time")
    if server_time_str:
        server_time = parse_time(server_time_str)
        return min(device_time, server_time)
    return device_time


def age_minutes(now: datetime, t: datetime) -> float:
    """Age in scenario minutes = (now - t).total_seconds() / settings.SCENARIO_MINUTE_SECONDS.

    Never negative. Settings are always read as settings.NAME at call time.
    """
    from app import settings

    diff_sec = (now - t).total_seconds()
    return max(0.0, diff_sec / settings.SCENARIO_MINUTE_SECONDS)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two points in kilometers."""
    from app import settings

    r = settings.EARTH_RADIUS_KM
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return r * c


class ApiError(Exception):
    """API exception mapping to standard TRANA Error schema."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        details: dict | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


class ErrorBody(BaseModel):
    """Standard error response payload."""

    error: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


def event_to_out(row_dict: dict) -> dict:
    """Convert event row dictionary to contract EventOut shape.

    Omits 'location' when absent or None; always includes verified_by, server_time, seq.
    """
    payload = row_dict["payload"]
    if isinstance(payload, str):
        payload = json.loads(payload)

    out = {
        "id": row_dict["id"],
        "type": row_dict["type"],
        "subject": row_dict["subject"],
        "payload": payload,
        "severity": row_dict["severity"],
        "source": row_dict["source"],
        "author_id": row_dict["author_id"],
        "device_time": row_dict["device_time"],
        "server_time": row_dict["server_time"],
        "seq": row_dict["seq"],
        "verified_by": row_dict.get("verified_by"),
        "schema_version": row_dict["schema_version"],
    }

    loc = row_dict.get("location")
    if loc is not None:
        if isinstance(loc, str):
            loc = json.loads(loc)
        out["location"] = loc

    return out
