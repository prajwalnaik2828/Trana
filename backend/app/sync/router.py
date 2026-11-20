"""Sync router.
Owner: Person A.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_session
from app.sync.join import router as join_router
from app.sync.photos import router as photos_router
from app.sync.service import sync_batch, SyncRequest, SyncResponse

router = APIRouter()
router.include_router(join_router)
router.include_router(photos_router)


@router.post("/sync", response_model=SyncResponse)
def sync(request: SyncRequest, session: Session = Depends(get_session)) -> SyncResponse:
    """Idempotent batch synchronization endpoint."""
    return sync_batch(session, request)
