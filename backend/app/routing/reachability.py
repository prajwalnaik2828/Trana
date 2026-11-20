"""Reachability checking module.
Owner: Person C (Command).

Calculates shortest path reachability and travel ETAs between depots and camps
using Dijkstra algorithm on the active road network.
"""

from typing import Any, Dict, Optional
import networkx as nx

from app.routing.graph import build_routing_graph, get_base_graph


def reachable(camp_id: str, depot_id: str, state: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Check reachability and compute estimated travel time between a camp and a depot.

    Args:
        camp_id: Target camp ID (e.g. 'camp-b').
        depot_id: Origin depot ID (e.g. 'depot-1').
        state: Current state dictionary with road conditions.

    Returns:
        Dict with keys:
        - ok (bool): True if an open or usable path exists, False otherwise.
        - eta (int or None): Travel minutes excluding penalty weights, or None.
        - warnings (list of str): Deduplicated, sorted warnings for roads on the chosen path.

    Never raises for bad input.
    """
    try:
        base = get_base_graph()

        # Unknown camp or depot validation
        if not camp_id or not depot_id or camp_id not in base or depot_id not in base:
            return {"ok": False, "eta": None, "warnings": ["Unknown site"]}

        # Build dynamic routing graph from state
        G = build_routing_graph(state)

        # Check connectivity in active graph
        if camp_id not in G or depot_id not in G or not nx.has_path(G, depot_id, camp_id):
            return {"ok": False, "eta": None, "warnings": ["No open route: all roads closed"]}

        # Shortest path by Dijkstra using penalty-weighted edge weights
        path_nodes = nx.dijkstra_path(G, source=depot_id, target=camp_id, weight="weight")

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

        eta = round(sum_travel_minutes)
        return {
            "ok": True,
            "eta": eta,
            "warnings": sorted(list(warnings_set)),
        }

    except Exception:
        return {"ok": False, "eta": None, "warnings": ["No open route: all roads closed"]}
