"""Allocation test fixtures.
Owner: Person A.
"""

import pytest
import app.routing.reachability as reachability_mod


@pytest.fixture(autouse=True)
def default_reachable(monkeypatch):
    """Ensure reachability stub is active for synthetic test camps unless explicitly overridden."""
    monkeypatch.setattr(
        reachability_mod,
        "reachable",
        lambda c, d, s: {"ok": True, "eta": None, "warnings": []},
    )
