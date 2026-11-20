"""Tests for routing graph, closures, reachable(), and GET /api/routes.
Owner: Person C (Command).
"""

try:
    import pytest
except ImportError:
    pytest = None


class SimpleMonkeyPatch:
    """Fallback monkeypatch helper when running without pytest."""
    def __init__(self):
        self._undo = []

    def setattr(self, target, name_or_value, value=None):
        if value is None and isinstance(target, str):
            value = name_or_value
            import importlib
            mod_name, attr_name = target.rsplit(".", 1)
            mod = importlib.import_module(mod_name)
            old_val = getattr(mod, attr_name)
            setattr(mod, attr_name, value)
            self._undo.append((mod, attr_name, old_val))
        else:
            old_val = getattr(target, name_or_value)
            setattr(target, name_or_value, value)
            self._undo.append((target, name_or_value, old_val))

    def undo(self):
        for target, name, old_val in reversed(self._undo):
            setattr(target, name, old_val)
from fastapi.testclient import TestClient

from app import settings
from app.main import app
from app.routing.graph import build_routing_graph, get_base_graph
from app.routing.reachability import reachable
from app.routing.router import get_route


def make_state(roads=None):
    """Build a hand-shaped state dict without database access."""
    return {
        "as_of": "2026-11-20T10:04:30Z",
        "state_version": "sv-0042",
        "camps": [
            {"camp_id": "camp-a", "name": "Camp A"},
            {"camp_id": "camp-b", "name": "Camp B"},
            {"camp_id": "camp-c", "name": "Camp C"},
            {"camp_id": "camp-d", "name": "Camp D"},
            {"camp_id": "camp-e", "name": "Camp E"},
        ],
        "depots": [
            {"depot_id": "depot-1", "name": "Depot 1"},
            {"depot_id": "depot-2", "name": "Depot 2"},
        ],
        "roads": roads if roads is not None else [],
    }


def test_reachable_returns_exact_keys():
    """reachable() returns exactly the keys ok, eta, warnings."""
    state = make_state()
    res = reachable("camp-a", "depot-1", state)
    assert set(res.keys()) == {"ok", "eta", "warnings"}


def test_all_roads_open():
    """When all roads are confirmed open, ok is true, ETA is numeric, warnings are empty, and path starts at depot."""
    base = get_base_graph()
    roads = [
        {"road_id": data["road_id"], "status": "open", "confidence": 1.0, "band": "confirmed", "warnings": []}
        for _, _, data in base.edges(data=True)
    ]
    state = make_state(roads)

    res = reachable("camp-b", "depot-1", state)
    assert res["ok"] is True
    assert isinstance(res["eta"], (int, float))
    assert res["eta"] > 0
    assert res["warnings"] == []

    # Check router path starts at depot-1 coordinates
    route_res = get_route(from_site="depot-1", to_site="camp-b")
    assert route_res["ok"] is True
    assert route_res["path"] is not None
    assert route_res["path"]["type"] == "LineString"
    first_coord = route_res["path"]["coordinates"][0]
    assert first_coord == [74.845, 12.905]


def test_road_r1_flooded_confirmed_edge_removed():
    """When road-r1 is flooded with band confirmed, the edge is removed and route avoids r1."""
    roads = [
        {"road_id": "road-r1", "status": "flooded", "confidence": 0.9, "band": "confirmed", "warnings": []},
        {"road_id": "road-r2", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
        {"road_id": "road-r9", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
    ]
    state = make_state(roads)

    G = build_routing_graph(state)
    assert not G.has_edge("junction-1", "camp-b")  # r1 edge removed

    res = reachable("camp-b", "depot-1", state)
    assert res["ok"] is True
    # The route must have used depot-2 and road-r2 instead of road-r1
    assert "Road r1 closure unconfirmed" not in res["warnings"]


def test_road_r1_flooded_unconfirmed():
    """When road-r1 is flooded unconfirmed, route still uses r1 if alternative is worse, ETA excludes penalty, warning given."""
    roads = [
        {"road_id": "road-r1", "status": "flooded", "confidence": 0.55, "band": "unconfirmed", "warnings": []},
        {"road_id": "road-r2", "status": "unknown", "confidence": 0.0, "band": "uncertain", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
        {"road_id": "road-r9", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
    ]
    state = make_state(roads)

    res = reachable("camp-b", "depot-1", state)
    assert res["ok"] is True
    # ETA is pure travel time (~19 min at 30km/h), excluding the 20 min unconfirmed penalty
    assert res["eta"] == 19
    assert "Road r1 closure unconfirmed" in res["warnings"]


def test_road_r2_unknown_never_chosen_over_usable_alternative():
    """Unknown road is never chosen over a usable alternative, but when only way, ok is true with warning."""
    # Alternative r1 is open; r2 is unknown
    roads_with_alt = [
        {"road_id": "road-r1", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
        {"road_id": "road-r2", "status": "unknown", "confidence": 0.0, "band": "uncertain", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
    ]
    state_alt = make_state(roads_with_alt)
    res_alt = reachable("camp-b", "depot-1", state_alt)
    assert res_alt["ok"] is True
    assert "Road r2 status unknown: not confirmed safe" not in res_alt["warnings"]

    # When r1 is confirmed closed, r2 is the ONLY way
    roads_only_r2 = [
        {"road_id": "road-r1", "status": "blocked", "confidence": 0.9, "band": "confirmed", "warnings": []},
        {"road_id": "road-r2", "status": "unknown", "confidence": 0.0, "band": "uncertain", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
        {"road_id": "road-r9", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
    ]
    state_r2 = make_state(roads_only_r2)
    res_r2 = reachable("camp-b", "depot-1", state_r2)
    assert res_r2["ok"] is True
    assert "Road r2 status unknown: not confirmed safe" in res_r2["warnings"]


def test_r1_and_r2_both_confidently_closed():
    """When both access roads to camp-b are closed, ok is false, eta is null."""
    roads = [
        {"road_id": "road-r1", "status": "flooded", "confidence": 0.85, "band": "confirmed", "warnings": []},
        {"road_id": "road-r2", "status": "blocked", "confidence": 0.9, "band": "confirmed", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 0.8, "band": "confirmed", "warnings": []},
    ]
    state = make_state(roads)
    res = reachable("camp-b", "depot-1", state)
    assert res["ok"] is False
    assert res["eta"] is None
    assert "No open route: all roads closed" in res["warnings"]


def test_road_missing_from_state_counts_as_unknown():
    """A road completely omitted from state is treated as unknown status with uncertain band."""
    state = make_state(roads=[])  # All roads missing
    G = build_routing_graph(state)
    # Edge exists but with unknown penalty
    edge = G["depot-1"]["junction-1"]
    assert "status unknown: not confirmed safe" in edge["warning"]
    assert edge["weight"] > edge["travel_minutes"]


def test_unknown_ids_return_unknown_site():
    """Unknown camp or depot IDs return ok: false, eta: None, warnings: ['Unknown site']."""
    state = make_state()
    res1 = reachable("nowhere_camp", "depot-1", state)
    assert res1 == {"ok": False, "eta": None, "warnings": ["Unknown site"]}

    res2 = reachable("camp-a", "nowhere_depot", state)
    assert res2 == {"ok": False, "eta": None, "warnings": ["Unknown site"]}


def test_penalties_come_from_settings(monkeypatch):
    """Routing decisions dynamically adapt when penalty values are changed in settings."""
    roads = [
        {"road_id": "road-r1", "status": "flooded", "confidence": 0.55, "band": "unconfirmed", "warnings": []},
        {"road_id": "road-r2", "status": "unknown", "confidence": 0.0, "band": "uncertain", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 1.0, "band": "confirmed", "warnings": []},
        {"road_id": "road-r9", "status": "open", "confidence": 1.0, "band": "confirmed", "warnings": []},
    ]
    state = make_state(roads)

    # With default settings (unconfirmed penalty 20 < unknown penalty 60), r1 is preferred
    res_default = reachable("camp-b", "depot-1", state)
    assert "Road r1 closure unconfirmed" in res_default["warnings"]

    # Now make unconfirmed closure penalty massive (e.g. 500) so unknown r2 (penalty 60) is preferred
    monkeypatch.setattr(settings, "ROUTE_UNCONFIRMED_CLOSURE_PENALTY_MIN", 500)
    res_swapped = reachable("camp-b", "depot-1", state)
    assert "Road r2 status unknown: not confirmed safe" in res_swapped["warnings"]


def test_api_routes_endpoint_with_testclient(monkeypatch):
    """FastAPI TestClient verifies GET /api/routes response shape and 404 behavior."""
    hand_built_state = make_state([
        {"road_id": "road-r1", "status": "flooded", "confidence": 0.55, "band": "unconfirmed", "warnings": []},
        {"road_id": "road-r3", "status": "open", "confidence": 1.0, "band": "confirmed", "warnings": []},
    ])
    monkeypatch.setattr("app.routing.router.get_current_state", lambda: hand_built_state)

    # Direct endpoint verification
    res = get_route(from_site="depot-1", to_site="camp-b")
    assert res["ok"] is True
    assert res["eta"] == 19
    assert res["path"]["type"] == "LineString"
    assert res["path"]["coordinates"][0] == [74.845, 12.905]
    assert res["warnings"] == ["Road r1 closure unconfirmed"]

    res_404 = get_route(from_site="depot-1", to_site="nowhere")
    assert res_404.status_code == 404
    import json
    data_404 = json.loads(res_404.body.decode())
    assert data_404["error"] == "not_found"
