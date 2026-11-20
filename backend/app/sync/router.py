"""Sync router.
Owner: Person A.
What will be implemented: POST /api/sync idempotent batch sync endpoint. Includes join and photos routers.
"""

from fastapi import APIRouter
from app.sync.join import router as join_router
from app.sync.photos import router as photos_router

router = APIRouter()
router.include_router(join_router)
router.include_router(photos_router)
