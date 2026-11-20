"""TRANA System Smoke Test (Checkpoint 1).

Replays initial scenario events against a running backend and verifies core API endpoints.
Owner: Person C (Command).

NOTE: This smoke test writes simulated scenario events into the running backend database.
For consistent test results, always run against a freshly reset database:
  Remove-Item -Path backend/data/trana.db -ErrorAction SilentlyContinue
"""

import argparse
import json
import pathlib
import sys
import urllib.error
import urllib.request

# Add scenario directory to sys.path so replay and scenario data can be loaded
scenario_dir = pathlib.Path(__file__).resolve().parent.parent / "scenario"
if str(scenario_dir) not in sys.path:
    sys.path.insert(0, str(scenario_dir))

try:
    import replay
except ImportError as e:
    print(f"FAIL: could not import replay module from {scenario_dir}: {e}")
    sys.exit(1)

HTTP_TIMEOUT_S = 10


def http_request(url: str, method: str = "GET", body: dict = None, timeout: float = HTTP_TIMEOUT_S, accept: str = "application/json"):
    """Execute an HTTP request using urllib.request and return (status_code, response_data, error_msg)."""
    req_data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Accept": accept}
    if req_data is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=req_data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            content_type = resp.headers.get("Content-Type", "")
            content = resp.read().decode("utf-8")
            if "application/json" in content_type:
                data = json.loads(content) if content else None
            else:
                # text/csv or other raw content
                data = content
            return resp.status, data, None
    except urllib.error.HTTPError as e:
        content = e.read().decode("utf-8")
        data = None
        if content:
            try:
                data = json.loads(content)
            except Exception:
                data = content
        return e.code, data, None
    except Exception as e:
        return None, None, str(e)


def main():
    parser = argparse.ArgumentParser(description="TRANA System Smoke Test")
    parser.add_argument("--base-url", default="http://localhost:8000", help="Backend base URL")
    parser.add_argument("--timeout", type=float, default=HTTP_TIMEOUT_S, help="HTTP request timeout in seconds")
    parser.add_argument("--full", action="store_true", help="Include full suite checks (plan, tasks)")
    args = parser.parse_args()

    base_url = args.base_url.rstrip("/")
    timeout = args.timeout

    # Pre-flight check: can we reach the server at all?
    status, data, err = http_request(f"{base_url}/api/health", method="GET", timeout=timeout)
    if status is None:
        print(f"FAIL: cannot reach the server at {base_url}. Start it from the backend folder as documented in backend/README.md (for example: uvicorn app.main:app --host 0.0.0.0 --port 8000)")
        sys.exit(1)

    passed_count = 0
    failed_count = 0

    def record_pass(name: str, detail: str = ""):
        nonlocal passed_count
        passed_count += 1
        msg = f"PASS {name}"
        if detail:
            msg += f" ({detail})"
        print(msg)

    def record_fail(name: str, reason: str):
        nonlocal failed_count
        failed_count += 1
        print(f"FAIL {name}: {reason}")

    # Load scenario fixtures for verification
    try:
        scenario_data = replay.load_scenario(scenario_dir)
        ids_data = scenario_data["ids"]
        camps_data = {c["id"]: c for c in scenario_data["camps"]}
        depots_data = {d["id"]: d for d in scenario_data["depots"]}
        seed = scenario_data["meta"].get("seed", "trana-demo")
    except Exception as e:
        print(f"FAIL: could not load scenario data: {e}")
        sys.exit(1)

    # --------------------------------------------------------------------------
    # Check A: GET /api/health
    # --------------------------------------------------------------------------
    try:
        if status == 200 and isinstance(data, dict):
            h_status = data.get("status")
            s_time = data.get("server_time")
            c_version = data.get("contract_version")
            if h_status != "ok":
                record_fail("health", f"status is '{h_status}', expected 'ok'")
            elif not s_time or not isinstance(s_time, str) or not s_time.endswith("Z"):
                record_fail("health", f"server_time '{s_time}' is not an ISO UTC string")
            elif not c_version or not str(c_version).strip():
                record_fail("health", "contract_version is empty")
            else:
                record_pass("health", f"contract_version {c_version}")
        else:
            record_fail("health", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("health", str(e))

    # --------------------------------------------------------------------------
    # Check B: POST /api/join {"code": "COORD-01"}
    # --------------------------------------------------------------------------
    coord_user_id = None
    try:
        status, data, err = http_request(f"{base_url}/api/join", method="POST", body={"code": "COORD-01"}, timeout=timeout)
        if status == 200 and isinstance(data, dict):
            role = data.get("role")
            user_id = data.get("user_id")
            if role != "coordinator":
                record_fail("join_coordinator", f"role is '{role}', expected 'coordinator'")
            elif not user_id or not isinstance(user_id, str):
                record_fail("join_coordinator", "user_id is missing or empty")
            else:
                coord_user_id = user_id
                record_pass("join_coordinator")
        else:
            record_fail("join_coordinator", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("join_coordinator", str(e))

    # Fallback user_id if join failed
    if not coord_user_id:
        coord_user_id = "coord-01"

    # --------------------------------------------------------------------------
    # Check C: POST /api/join {"code": "NOT-A-CODE"}
    # --------------------------------------------------------------------------
    try:
        status, data, err = http_request(f"{base_url}/api/join", method="POST", body={"code": "NOT-A-CODE"}, timeout=timeout)
        if status == 404:
            err_code = None
            if isinstance(data, dict):
                err_code = data.get("error") or data.get("code")
                if isinstance(err_code, dict):
                    err_code = err_code.get("code")
            if err_code == "invalid_code":
                record_pass("join_invalid_code")
            else:
                record_fail("join_invalid_code", f"expected error code 'invalid_code', got {err_code}")
        else:
            record_fail("join_invalid_code", f"expected HTTP 404, got HTTP {status} ({data or err})")
    except Exception as e:
        record_fail("join_invalid_code", str(e))

    # --------------------------------------------------------------------------
    # Check D: Send replay.opening_events in one sync batch
    # --------------------------------------------------------------------------
    opening_evs = []
    try:
        opening_evs = replay.opening_events(seed)
        sync_payload = {
            "device_id": "smoke",
            "user_id": coord_user_id,
            "last_cursor": None,
            "events": opening_evs
        }
        status, data, err = http_request(f"{base_url}/api/sync", method="POST", body=sync_payload, timeout=timeout)
        if status == 200 and isinstance(data, dict):
            accepted = set(data.get("accepted", []))
            rejected = data.get("rejected", [])
            expected_ids = {e["id"] for e in opening_evs}
            missing_ids = expected_ids - accepted
            if rejected:
                record_fail("sync_opening_events", f"rejected {len(rejected)} events: {rejected}")
            elif missing_ids:
                record_fail("sync_opening_events", f"missing {len(missing_ids)} accepted event IDs")
            else:
                record_pass("sync_opening_events", f"accepted {len(accepted)} events")
        else:
            record_fail("sync_opening_events", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("sync_opening_events", str(e))

    # --------------------------------------------------------------------------
    # Check E: Idempotency: send same batch again, check cursor unchanged
    # --------------------------------------------------------------------------
    try:
        # Get cursor before re-sending
        st_status, st_data, _ = http_request(f"{base_url}/api/state/events", method="GET", timeout=timeout)
        cursor_before = st_data.get("cursor") if (st_status == 200 and isinstance(st_data, dict)) else None

        # Re-send the exact same batch
        sync_payload = {
            "device_id": "smoke",
            "user_id": coord_user_id,
            "last_cursor": None,
            "events": opening_evs
        }
        status, data, err = http_request(f"{base_url}/api/sync", method="POST", body=sync_payload, timeout=timeout)
        if status == 200 and isinstance(data, dict):
            accepted = set(data.get("accepted", []))
            rejected = data.get("rejected", [])
            expected_ids = {e["id"] for e in opening_evs}
            missing_ids = expected_ids - accepted

            # Get cursor after re-sending
            st_status2, st_data2, _ = http_request(f"{base_url}/api/state/events", method="GET", timeout=timeout)
            cursor_after = st_data2.get("cursor") if (st_status2 == 200 and isinstance(st_data2, dict)) else None

            if rejected:
                record_fail("sync_idempotency", f"second send rejected {len(rejected)} events: {rejected}")
            elif missing_ids:
                record_fail("sync_idempotency", f"second send did not accept all IDs ({len(missing_ids)} missing)")
            elif cursor_before is not None and cursor_after is not None and cursor_before != cursor_after:
                record_fail("sync_idempotency", f"cursor changed after re-send (before: '{cursor_before}', after: '{cursor_after}')")
            else:
                record_pass("sync_idempotency", "accepted again, event cursor unchanged")
        else:
            record_fail("sync_idempotency", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("sync_idempotency", str(e))

    # --------------------------------------------------------------------------
    # Check F: GET /api/state/camps
    # --------------------------------------------------------------------------
    try:
        status, data, err = http_request(f"{base_url}/api/state/camps", method="GET", timeout=timeout)
        if status == 200 and isinstance(data, dict):
            as_of = data.get("as_of")
            state_ver = data.get("state_version")
            camps_list = data.get("camps", [])
            camp_map = {c.get("camp_id"): c for c in camps_list}

            allowed_statuses = {"confirmed", "unconfirmed", "uncertain"}
            missing_camps = set(ids_data.get("camps", [])) - set(camp_map.keys())

            if not as_of or not state_ver:
                record_fail("state_camps", "missing as_of or state_version")
            elif missing_camps:
                record_fail("state_camps", f"missing camp IDs in response: {missing_camps}")
            else:
                mismatch_found = False
                for cid, exp in camps_data.items():
                    act = camp_map.get(cid)
                    if not act:
                        continue
                    if act.get("status") not in allowed_statuses:
                        record_fail("state_camps", f"camp {cid} status '{act.get('status')}' not in {allowed_statuses}")
                        mismatch_found = True
                        break
                    if act.get("headcount") != exp["headcount"]:
                        record_fail("state_camps", f"camp {cid} headcount {act.get('headcount')} != expected {exp['headcount']}")
                        mismatch_found = True
                        break
                    act_water = act.get("stock", {}).get("water", {}).get("quantity")
                    exp_water = exp["stock"]["water"]
                    if act_water != exp_water:
                        record_fail("state_camps", f"camp {cid} water quantity {act_water} != expected {exp_water}")
                        mismatch_found = True
                        break
                if not mismatch_found:
                    record_pass("state_camps", f"{len(camps_list)} camps verified")
        else:
            record_fail("state_camps", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("state_camps", str(e))

    # --------------------------------------------------------------------------
    # Check G: GET /api/state/depots
    # --------------------------------------------------------------------------
    try:
        status, data, err = http_request(f"{base_url}/api/state/depots", method="GET", timeout=timeout)
        if status == 200 and isinstance(data, dict):
            depots_list = data.get("depots", [])
            depot_map = {d.get("depot_id"): d for d in depots_list}
            if "depot-1" not in depot_map or "depot-2" not in depot_map:
                record_fail("state_depots", "depot-1 or depot-2 missing in response")
            else:
                d1_water = depot_map["depot-1"].get("stock", {}).get("water", {}).get("quantity")
                exp_d1_water = depots_data["depot-1"]["stock"]["water"]
                if d1_water != exp_d1_water:
                    record_fail("state_depots", f"depot-1 water quantity {d1_water} != expected {exp_d1_water}")
                else:
                    record_pass("state_depots", "depot-1 and depot-2 stocks verified")
        else:
            record_fail("state_depots", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("state_depots", str(e))

    # --------------------------------------------------------------------------
    # Check H: GET /api/state/events
    # --------------------------------------------------------------------------
    try:
        status, data, err = http_request(f"{base_url}/api/state/events", method="GET", timeout=timeout)
        if status == 200 and isinstance(data, dict):
            cursor = data.get("cursor")
            events = data.get("events", [])
            if not isinstance(cursor, str):
                record_fail("state_events", f"cursor '{cursor}' is not a string")
            elif len(events) < len(opening_evs):
                record_fail("state_events", f"returned {len(events)} events, expected >= {len(opening_evs)}")
            else:
                seq_err = None
                for i in range(len(events) - 1):
                    if events[i].get("seq", 0) >= events[i + 1].get("seq", 0):
                        seq_err = f"events not strictly ordered by seq at index {i}"
                        break
                missing_meta = any("server_time" not in e or "seq" not in e for e in events)
                if seq_err:
                    record_fail("state_events", seq_err)
                elif missing_meta:
                    record_fail("state_events", "one or more events missing server_time or seq")
                else:
                    record_pass("state_events", f"{len(events)} events ordered by seq with server_time")
        else:
            record_fail("state_events", f"HTTP {status}: {data or err}")
    except Exception as e:
        record_fail("state_events", str(e))

    # --------------------------------------------------------------------------
    # Full checks (--full mode)
    # --------------------------------------------------------------------------
    if args.full:
        # Check I: GET /api/plan
        try:
            status, data, err = http_request(f"{base_url}/api/plan", method="GET", timeout=timeout)
            if status == 200 and isinstance(data, dict):
                required_plan_keys = ["plan_id", "generated_at", "state_version", "allocations", "shortages", "notes"]
                missing_keys = [k for k in required_plan_keys if k not in data]
                if missing_keys:
                    record_fail("plan", f"missing keys {missing_keys}")
                elif not isinstance(data.get("allocations"), list) or not isinstance(data.get("shortages"), list) or not isinstance(data.get("notes"), list):
                    record_fail("plan", "allocations, shortages or notes is not a list")
                else:
                    record_pass("plan", f"plan_id {data.get('plan_id')}")
            else:
                record_fail("plan", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("plan", str(e))

        # Check J: GET /api/tasks
        try:
            status, data, err = http_request(f"{base_url}/api/tasks", method="GET", timeout=timeout)
            if status == 200 and isinstance(data, list):
                record_pass("tasks", f"{len(data)} tasks returned")
            elif status == 200 and isinstance(data, dict) and isinstance(data.get("tasks"), list):
                record_pass("tasks", f"{len(data['tasks'])} tasks returned")
            else:
                record_fail("tasks", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("tasks", str(e))

        # Check K: GET /api/routes?from=depot-1&to=camp-b
        try:
            status, data, err = http_request(f"{base_url}/api/routes?from=depot-1&to=camp-b", method="GET", timeout=timeout)
            if status == 200 and isinstance(data, dict):
                req_keys = ["ok", "eta", "path", "warnings"]
                missing_keys = [k for k in req_keys if k not in data]
                if missing_keys:
                    record_fail("routes", f"missing keys {missing_keys}")
                elif not isinstance(data.get("path"), list) or not isinstance(data.get("warnings"), list):
                    record_fail("routes", "path or warnings is not a list")
                else:
                    record_pass("routes", f"ok={data.get('ok')}, eta={data.get('eta')}m, path_len={len(data.get('path'))}")
            else:
                record_fail("routes", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("routes", str(e))

        # Check L: GET /api/insights
        try:
            status, data, err = http_request(f"{base_url}/api/insights", method="GET", timeout=timeout)
            if status == 200 and isinstance(data, dict):
                req_keys = ["as_of", "equity", "decision_log"]
                missing_keys = [k for k in req_keys if k not in data]
                equity = data.get("equity", {})
                if missing_keys:
                    record_fail("insights", f"missing keys {missing_keys}")
                elif not isinstance(equity, dict) or "trana" not in equity or "baseline" not in equity:
                    record_fail("insights", "equity missing trana or baseline")
                elif not isinstance(data.get("decision_log"), list):
                    record_fail("insights", "decision_log is not a list")
                else:
                    record_pass("insights", f"as_of={data.get('as_of')}, decisions={len(data.get('decision_log'))}")
            else:
                record_fail("insights", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("insights", str(e))

        # Check M: POST /api/simulate
        try:
            sim_body = {
                "changes": [
                    {"type": "add_population", "camp_id": "camp-c", "count": 500}
                ]
            }
            status, data, err = http_request(f"{base_url}/api/simulate", method="POST", body=sim_body, timeout=timeout)
            if status == 200 and isinstance(data, dict):
                if "plan" not in data or "shortages" not in data:
                    record_fail("simulate", "response missing plan or shortages")
                elif not isinstance(data.get("plan"), dict) or not isinstance(data.get("shortages"), list):
                    record_fail("simulate", "plan is not a dict or shortages not a list")
                else:
                    record_pass("simulate", f"simulated plan_id={data.get('plan', {}).get('plan_id')}")
            else:
                record_fail("simulate", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("simulate", str(e))

        # Check N: GET /api/report?format=csv
        try:
            status, data, err = http_request(f"{base_url}/api/report?format=csv", method="GET", timeout=timeout, accept="text/csv")
            if status == 200 and isinstance(data, str):
                lines = [line.strip() for line in data.splitlines() if line.strip()]
                if not lines:
                    record_fail("report_csv", "empty CSV response body")
                elif "camp_id" not in lines[0] or "data_label" not in lines[0]:
                    record_fail("report_csv", f"header missing camp_id or data_label: {lines[0]}")
                else:
                    record_pass("report_csv", f"valid text/csv with {len(lines)} lines including header")
            else:
                record_fail("report_csv", f"HTTP {status}: {data or err}")
        except Exception as e:
            record_fail("report_csv", str(e))

    # --------------------------------------------------------------------------
    # Final Summary
    # --------------------------------------------------------------------------
    print(f"{passed_count} passed, {failed_count} failed")
    sys.exit(1 if failed_count > 0 else 0)


if __name__ == "__main__":
    main()
