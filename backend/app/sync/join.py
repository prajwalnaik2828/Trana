"""Join router.
Owner: Person A.
"""

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field
from app.events.models import ApiError

router = APIRouter()


class JoinRequest(BaseModel):
    """Join request model."""

    model_config = ConfigDict(extra="forbid")
    code: str = Field(..., min_length=1)


class JoinResponse(BaseModel):
    """Join response model."""

    user_id: str
    role: str
    camp_id: str | None = None
    display_name: str


@router.post("/join", response_model=JoinResponse)
def join(body: JoinRequest) -> JoinResponse:
    """Join with code, returning identity and role."""
    from app import settings

    # Normalize with strip() and upper() (TODO(decision) D15)
    normalized_code = body.code.strip().upper()
    if normalized_code not in settings.JOIN_CODES:
        raise ApiError(
            status=404,
            code="invalid_code",
            message=f"Invalid join code: '{body.code}'",
        )

    info = settings.JOIN_CODES[normalized_code]
    return JoinResponse(
        user_id=info["user_id"],
        role=info["role"],
        camp_id=info["camp_id"],
        display_name=info["display_name"],
    )
