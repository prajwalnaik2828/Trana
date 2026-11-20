"""Tests for GET /api/insights and GET /api/report endpoints.
Owner: Person C (Command).
"""

import json
from app.insights.router import get_insights, get_report


class SimpleMonkeyPatch:
    """Helper to mock router accessors cleanly."""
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


def make_sample_state_and_plan():
    state = {
        "as_of": "2026-11-20T10:04:30Z",
        "state_version": "sv-0042",
        "camps": [
            {
                "camp_id": "camp-a",
                "name": "Camp A",
                "headcount": 100,
                "status": "normal",
                "confidence": 0.8,
                "stock": {"water": {"quantity": 100, "days_left": 1.0}},
                "priority": {"tier": "medium"},
            },
            {
                "camp_id": "camp-b",
                "name": "Camp B",
                "headcount": 100,
                "status": "normal",
                "confidence": 0.3,
                "silent": True,
                "stock": {"water": {"quantity": 0, "days_left": 0.0}},
                "priority": {"tier": "high"},
            },
        ],
        "depots": [
            {"depot_id": "depot-1", "name": "Depot 1", "stock": {"water": {"quantity": 500}}},
        ],
    }

    plan = {
        "plan_id": "plan-0007",
        "generated_at": "2026-11-20T10:04:30Z",
        "state_version": "sv-0042",
        "allocations": [
            {
                "allocation_id": "alloc-1",
                "camp_id": "camp-b",
                "item": "water",
                "quantity": 100,
                "unit": "person_days",
                "tier": "high",
                "provisional": True,
                "from_depot_id": "depot-1",
                "reasons": ["Minimum guarantee: camp is silent"],
            },
        ],
        "shortages": [],
        "notes": ["Demo allocation plan"],
    }

    events = [
        {
            "id": "ev-01",
            "type": "decision",
            "server_time": "2026-11-20T10:06:00Z",
            "payload": {
                "plan_id": "plan-0007",
                "action": "approved",
                "approved_by": "coord-01",
                "reasons": ["Urgent need verified"],
            },
        }
    ]

    return state, plan, events


def test_api_insights_response_keys():
    """GET /api/insights returns exact keys: as_of, equity { trana, baseline }, decision_log."""
    state, plan, events = make_sample_state_and_plan()

    mp = SimpleMonkeyPatch()
    try:
        mp.setattr("app.insights.router.get_current_state", lambda: state)
        mp.setattr("app.insights.router.get_current_events", lambda: events)
        mp.setattr("app.insights.router.get_recommended_plan", lambda s: plan)

        res = get_insights()

        assert "as_of" in res
        assert "equity" in res
        assert "decision_log" in res

        assert "trana" in res["equity"]
        assert "baseline" in res["equity"]

        for branch in ("trana", "baseline"):
            eq = res["equity"][branch]
            assert "min_guarantee_coverage" in eq
            assert "worst_days_of_supply" in eq
            assert "need_ratio_min" in eq
            assert "need_ratio_spread" in eq

        assert len(res["decision_log"]) == 1
        assert res["decision_log"][0]["plan_id"] == "plan-0007"
        assert res["decision_log"][0]["action"] == "approved"
    finally:
        mp.undo()


def test_api_report_csv():
    """GET /api/report?format=csv returns text/csv with comment-free header and SIMULATED label."""
    state, plan, events = make_sample_state_and_plan()

    mp = SimpleMonkeyPatch()
    try:
        mp.setattr("app.insights.router.get_current_state", lambda: state)
        mp.setattr("app.insights.router.get_current_events", lambda: events)
        mp.setattr("app.insights.router.get_recommended_plan", lambda s: plan)

        res = get_report(format="csv")

        assert res.media_type == "text/csv"
        assert "filename=trana_report.csv" in res.headers["Content-Disposition"]

        csv_text = res.body.decode("utf-8")
        lines = [line.strip() for line in csv_text.splitlines() if line.strip()]

        # Header check
        header = lines[0].split(",")
        assert header == [
            "camp_id",
            "camp_name",
            "tier",
            "item",
            "quantity",
            "unit",
            "provisional",
            "from_depot_id",
            "reasons",
            "data_label",
        ]

        # Row check
        assert len(lines) >= 2
        row_fields = lines[1].split(",")
        assert "SIMULATED" in row_fields[-1]
        assert "camp-b" in lines[1]
    finally:
        mp.undo()


def test_api_report_pdf():
    """GET /api/report?format=pdf returns application/pdf bytes starting with %PDF."""
    state, plan, events = make_sample_state_and_plan()

    mp = SimpleMonkeyPatch()
    try:
        mp.setattr("app.insights.router.get_current_state", lambda: state)
        mp.setattr("app.insights.router.get_current_events", lambda: events)
        mp.setattr("app.insights.router.get_recommended_plan", lambda s: plan)

        res = get_report(format="pdf")

        assert res.media_type == "application/pdf"
        assert "filename=trana_report.pdf" in res.headers["Content-Disposition"]

        pdf_bytes = res.body
        assert pdf_bytes.startswith(b"%PDF")
        assert len(pdf_bytes) > 500

        # Verify SIMULATED DATA label is present in the rendered PDF stream
        import zlib
        from reportlab.pdfbase.pdfutils import asciiBase85Decode
        start = pdf_bytes.find(b'stream\n') + len(b'stream\n')
        end = pdf_bytes.find(b'~>', start) + 2
        decomp = zlib.decompress(asciiBase85Decode(pdf_bytes[start:end])).decode('latin1')
        assert 'SIMULATED DATA: demo scenario' in decomp
        assert 'TRANA Situation Report' in decomp
    finally:
        mp.undo()


def test_api_report_invalid_format_returns_422():
    """Invalid or missing format parameter returns HTTP 422 validation_error."""
    # format=xml
    res_xml = get_report(format="xml")
    assert res_xml.status_code == 422
    body_xml = json.loads(res_xml.body.decode("utf-8"))
    assert body_xml["error"] == "validation_error"

    # format=None
    res_none = get_report(format=None)
    assert res_none.status_code == 422
    body_none = json.loads(res_none.body.decode("utf-8"))
    assert body_none["error"] == "validation_error"


if __name__ == "__main__":
    test_api_insights_response_keys()
    test_api_report_csv()
    test_api_report_pdf()
    test_api_report_invalid_format_returns_422()
    print("test_report.py: 4/4 tests passed (including PDF stream verification)")


