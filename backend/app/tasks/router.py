"""Verification tasks router.
Owner: Person A.
"""

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_session
from app.tasks.service import list_tasks

router = APIRouter()


@router.get("/tasks")
def get_tasks(
    assignee: str | None = Query(None, description="user_id to filter by"),
    status: str | None = Query(None, description="Task status to filter by"),
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    """List verification tasks with optional assignee and status filters."""
    return list_tasks(session, assignee=assignee, status=status)
