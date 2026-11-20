"""Events and state router.
Owner: Person A.
What will be implemented: State query endpoints (/api/state/camps, /depots, /roads, /events) and SSE stream.
"""

from fastapi import APIRouter

router = APIRouter()
