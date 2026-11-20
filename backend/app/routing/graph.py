"""Road network graph.
Owner: Person C (Command).

Builds and manages NetworkX graph of roads from scenario/roads.geojson,
applying dynamic road closures, confidence bands, and travel penalties.
"""

import json
from pathlib import Path
from typing import Any, Dict, Optional
import networkx as nx

from app import settings


def get_roads_geojson_path() -> Path:
    """Return the absolute path to scenario/roads.geojson in repo root."""
    return Path(__file__).resolve().parents[3] / "scenario" / "roads.geojson"


def load_road_network(geojson_path: Optional[Path] = None) -> nx.Graph:
    """Load base road network topology from roads.geojson into a NetworkX Graph.

    Each feature becomes an undirected edge with:
    - road_id (str)
    - length_km (float)
    - coordinates (list of [lng, lat])
    - from_node (str)
    - to_node (str)
    """
    path = geojson_path or get_roads_geojson_path()
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    G = nx.Graph()
    for feature in data.get("features", []):
        props = feature.get("properties", {})
        u = props.get("from_node")
        v = props.get("to_node")
        if not u or not v:
            continue

        road_id = props.get("road_id")
        length_km = float(props.get("length_km", 0.0))
        geometry = feature.get("geometry", {})
        coordinates = geometry.get("coordinates", [])

        G.add_edge(
            u,
            v,
            road_id=road_id,
            length_km=length_km,
            coordinates=coordinates,
            from_node=u,
            to_node=v,
        )

    return G


# Cached base graph instance for efficient reuse
_CACHED_BASE_GRAPH: Optional[nx.Graph] = None


def get_base_graph() -> nx.Graph:
    """Return cached base graph or load it if not initialized."""
    global _CACHED_BASE_GRAPH
    if _CACHED_BASE_GRAPH is None:
        _CACHED_BASE_GRAPH = load_road_network()
    return _CACHED_BASE_GRAPH


def build_routing_graph(
    state: Optional[Dict[str, Any]] = None,
    cfg: Optional[Any] = None,
    base_graph: Optional[nx.Graph] = None,
) -> nx.Graph:
    """Construct an active routing graph from current state and road conditions.

    Rules:
    - A road missing from state is treated as 'unknown'.
    - Blocked/flooded with confirmed band: confidently closed, edge removed.
    - Blocked/flooded with unconfirmed band: edge weight = travel_minutes + ROUTE_UNCONFIRMED_CLOSURE_PENALTY_MIN,
      warning "Road <label> closure unconfirmed".
    - Unknown status, or band uncertain (no fresh data): edge weight = travel_minutes + ROUTE_UNKNOWN_ROAD_PENALTY_MIN,
      warning "Road <label> status unknown: not confirmed safe".
    - Open status (with band confirmed/unconfirmed): travel_minutes only, no warning.
    - Travel minutes = (length_km / ROUTE_AVG_SPEED_KMH) * MINUTES_PER_HOUR.
    """
    config = cfg if cfg is not None else settings
    base = base_graph if base_graph is not None else get_base_graph()

    speed_kmh = config.ROUTE_AVG_SPEED_KMH
    penalty_unconfirmed = config.ROUTE_UNCONFIRMED_CLOSURE_PENALTY_MIN
    penalty_unknown = config.ROUTE_UNKNOWN_ROAD_PENALTY_MIN
    minutes_per_hour = config.MINUTES_PER_HOUR

    # Build road state lookup
    state_roads = (state or {}).get("roads", [])
    road_states = {
        r.get("road_id"): r
        for r in state_roads
        if isinstance(r, dict) and "road_id" in r
    }

    G_routing = nx.Graph()

    for u, v, data in base.edges(data=True):
        road_id = data["road_id"]
        length_km = data["length_km"]
        coords = data["coordinates"]
        from_node = data["from_node"]
        to_node = data["to_node"]

        # Travel minutes without penalties
        travel_minutes = (length_km / speed_kmh) * minutes_per_hour

        # Determine status and band
        if road_id not in road_states:
            status = "unknown"
            band = "uncertain"
        else:
            r_info = road_states[road_id]
            status = r_info.get("status", "unknown")
            band = r_info.get("band", "uncertain")

        # Label without "road-" prefix (e.g. "road-r1" -> "r1")
        label = road_id[len("road-"):] if road_id.startswith("road-") else road_id

        # Classification
        if status in ("blocked", "flooded") and band == "confirmed":
            # Confidently closed: edge removed
            continue

        elif status in ("blocked", "flooded") and band == "unconfirmed":
            # Unconfirmed closure
            weight = travel_minutes + penalty_unconfirmed
            warning = f"Road {label} closure unconfirmed"

        elif status == "unknown" or band == "uncertain":
            # Unknown or uncertain
            weight = travel_minutes + penalty_unknown
            warning = f"Road {label} status unknown: not confirmed safe"

        else:
            # Confirmed/unconfirmed open
            weight = travel_minutes
            warning = None

        G_routing.add_edge(
            u,
            v,
            road_id=road_id,
            length_km=length_km,
            travel_minutes=travel_minutes,
            weight=weight,
            warning=warning,
            coordinates=coords,
            from_node=from_node,
            to_node=to_node,
        )

    return G_routing
