"""Routing router.
Owner: Person C (Command).

Exposes GET /api/routes endpoint returning shortest path geometries,
travel ETAs, and road condition warnings.
"""

from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
import networkx as nx
from sqlalchemy.orm import Session

from app.db import get_session, session_scope
from app.routing.graph import build_routing_graph, get_base_graph

router = APIRouter()


def get_current_state(session: Optional[Session] = None) -> Dict[str, Any]:
    """Retrieve current state from Person A's accessor."""
    try:
        from app.events.camp_state import load_state, public_view

        if isinstance(session, Session):
            return public_view(load_state(session))
        with session_scope() as s:
            return public_view(load_state(s))
    except Exception:
        return {}


@router.get("/routes")
def get_route(
    from_site: str = Query(..., alias="from", description="Site ID (depot or camp)"),
    to_site: str = Query(..., alias="to", description="Site ID (depot or camp)"),
    session: Optional[Session] = Depends(get_session),
):
    """Calculate the shortest route between two sites taking road closures into account.

    Query parameters:
    - from: Origin site ID (camp or depot)
    - to: Destination site ID (camp or depot)

    Returns:
    - 200 RouteResponse: { ok, eta, path, warnings }
    - 404 Error: { error: 'not_found', message, details }
    """
    base = get_base_graph()

    # Unknown site validation -> HTTP 404 not_found
    if from_site not in base:
        return JSONResponse(
            status_code=404,
            content={
                "error": "not_found",
                "message": f"Unknown site: {from_site}",
                "details": {"site_id": from_site},
            },
        )
    if to_site not in base:
        return JSONResponse(
            status_code=404,
            content={
                "error": "not_found",
                "message": f"Unknown site: {to_site}",
                "details": {"site_id": to_site},
            },
        )

    # Identical start and destination
    if from_site == to_site:
        return {
            "ok": True,
            "eta": 0,
            "path": {
                "type": "LineString",
                "coordinates": [],
            },
            "warnings": [],
        }

    # Fetch current State
    try:
        state = get_current_state(session)
    except TypeError:
        state = get_current_state()
    G = build_routing_graph(state)

    # Connectivity check
    if from_site not in G or to_site not in G or not nx.has_path(G, from_site, to_site):
        return {
            "ok": False,
            "eta": None,
            "path": None,
            "warnings": ["No open route: all roads closed"],
        }

    # Dijkstra shortest path
    path_nodes = nx.dijkstra_path(G, source=from_site, target=to_site, weight="weight")

    full_coords = []
    sum_travel_minutes = 0.0
    warnings_set = set()

    for i in range(len(path_nodes) - 1):
        u = path_nodes[i]
        v = path_nodes[i + 1]
        edge_data = G[u][v]
        sum_travel_minutes += edge_data.get("travel_minutes", 0.0)
        w = edge_data.get("warning")
        if w:
            warnings_set.add(w)

        coords = edge_data.get("coordinates", [])
        from_node = edge_data.get("from_node")

        # Fix orientation so LineString runs from origin (u) to destination (v)
        segment = list(coords) if u == from_node else list(reversed(coords))
        if not full_coords:
            full_coords.extend(segment)
        else:
            full_coords.extend(segment[1:])

    return {
        "ok": True,
        "eta": round(sum_travel_minutes),
        "path": {
            "type": "LineString",
            "coordinates": full_coords,
        },
        "warnings": sorted(list(warnings_set)),
    }
