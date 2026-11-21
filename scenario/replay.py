"""TRANA Scenario Replay Runner.

Virtual device for replaying simulated disaster events through /api/sync.
Owner: Person C (Command).
"""

import argparse
import datetime
import importlib.util
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request
import uuid

# Named constants
JOIN_CODE = "COORD-01"
DEVICE_ID = "replay"
MAX_BATCH = 200
REACTIVE_WAIT_REAL_S = 90
REACTIVE_POLL_REAL_S = 2
FALLBACK_MINUTE_SECONDS = 20.0
OPENING_MAX_T_MIN = 0.5
SOURCE_NS = uuid.UUID("a23b37a1-8d2a-431e-bf2d-2287b41e3d54")


def get_default_minute_seconds() -> float:
    """Read SCENARIO_MINUTE_SECONDS from backend/app/settings.py via importlib."""
    try:
        backend_dir = pathlib.Path(__file__).resolve().parent.parent / "backend"
        settings_file = backend_dir / "app" / "settings.py"
        if settings_file.exists():
            spec = importlib.util.spec_from_file_location("app.settings", str(settings_file))
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                val = getattr(mod, "SCENARIO_MINUTE_SECONDS", None)
                if val is not None:
                    return float(val)
    except Exception as e:
        print(f"WARNING: could not load SCENARIO_MINUTE_SECONDS from settings.py ({e}); using fallback {FALLBACK_MINUTE_SECONDS}")
    return float(FALLBACK_MINUTE_SECONDS)


def load_scenario(scenario_dir: pathlib.Path = None) -> dict:
    """Load scenario data and timeline from scenario directory."""
    if scenario_dir is None:
        scenario_dir = pathlib.Path(__file__).resolve().parent

    with open(scenario_dir / "scenario.json", encoding="utf-8") as f:
        meta = json.load(f)
    with open(scenario_dir / "events_timeline.json", encoding="utf-8") as f:
        timeline = json.load(f)
    with open(scenario_dir / "ids.json", encoding="utf-8") as f:
        ids_data = json.load(f)
    with open(scenario_dir / "camps.json", encoding="utf-8") as f:
        camps = json.load(f)
    with open(scenario_dir / "depots.json", encoding="utf-8") as f:
        depots = json.load(f)
    with open(scenario_dir / "roads.geojson", encoding="utf-8") as f:
        roads = json.load(f)
    with open(scenario_dir / "vehicles.json", encoding="utf-8") as f:
        vehicles = json.load(f)

    return {
        "meta": meta,
        "timeline": timeline,
        "ids": ids_data,
        "camps": camps,
        "depots": depots,
        "roads": roads,
        "vehicles": vehicles,
    }


def utc_now_iso() -> str:
    """Current UTC timestamp in ISO 8601 format."""
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_events(entries: list, seed: str, base_index: int = 0, replacements: dict = None) -> list:
    """Build fully formed events with fixed UUIDv5 IDs and current device_time.
    
    Replacements dict substitutes placeholders (e.g. $TASK_ID, $ASSIGNEE).
    """
    built = []
    for idx, item in enumerate(entries):
        event_dict = item.get("event", item)
        # Deep copy via json
        raw = json.dumps(event_dict)
        if replacements:
            for k, v in replacements.items():
                raw = raw.replace(k, str(v))
        ev = json.loads(raw)
        
        entry_idx = base_index + idx
        ev["id"] = str(uuid.uuid5(SOURCE_NS, f"{seed}:{entry_idx}"))
        ev["device_time"] = utc_now_iso()
        built.append(ev)
    return built


def opening_events(seed: str) -> list:
    """Return opening events (t_min <= OPENING_MAX_T_MIN)."""
    data = load_scenario()
    entries = [e for e in data["timeline"]["events"] if e["t_min"] <= OPENING_MAX_T_MIN]
    return build_events(entries, seed)


def join(base_url: str) -> str:
    """Join as coordinator using COORD-01 code and return user_id."""
    url = f"{base_url.rstrip('/')}/api/join"
    req_body = json.dumps({"code": JOIN_CODE}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=req_body,
        headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["user_id"]
    except urllib.error.URLError as e:
        print(f"ERROR: Could not connect to TRANA server at {base_url}.")
        print("Please start the backend server first:")
        print("  cd backend")
        print("  uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload")
        sys.exit(1)


def sync(base_url: str, user_id: str, last_cursor: str, events: list) -> dict:
    """Send a batch of events through POST /api/sync."""
    url = f"{base_url.rstrip('/')}/api/sync"
    body = {
        "device_id": DEVICE_ID,
        "user_id": user_id,
        "last_cursor": last_cursor,
        "events": events
    }
    req_body = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=req_body,
        headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError as e:
        print(f"ERROR: Sync request failed connecting to {base_url} ({e}).")
        print("Please start the backend server first:")
        print("  cd backend")
        print("  uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload")
        sys.exit(1)


def poll_tasks(base_url: str) -> list:
    """Fetch tasks from GET /api/tasks."""
    url = f"{base_url.rstrip('/')}/api/tasks"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError:
        return []


def check_scenario_files(scenario_dir: pathlib.Path = None) -> bool:
    """Validate scenario files and print PASS/FAIL per line."""
    if scenario_dir is None:
        scenario_dir = pathlib.Path(__file__).resolve().parent

    all_pass = True

    # 1. JSON parsing
    files = ["scenario.json", "ids.json", "camps.json", "depots.json", "vehicles.json", "roads.geojson", "events_timeline.json"]
    json_parse_ok = True
    parsed = {}
    for fn in files:
        fp = scenario_dir / fn
        if not fp.exists():
            json_parse_ok = False
            print(f"FAIL: {fn} missing")
            break
        try:
            with open(fp, encoding="utf-8") as f:
                parsed[fn] = json.load(f)
        except Exception as e:
            json_parse_ok = False
            print(f"FAIL: {fn} parse error: {e}")
            break
    if json_parse_ok:
        print("JSON files parse: PASS")
    else:
        print("JSON files parse: FAIL")
        all_pass = False
        return False

    ids = parsed["ids.json"]
    timeline = parsed["events_timeline.json"]
    roads_geo = parsed["roads.geojson"]
    camps = parsed["camps.json"]
    depots = parsed["depots.json"]

    # 2. Timeline IDs exist in ids.json
    ids_ok = True
    camps_set = set(ids.get("camps", []))
    depots_set = set(ids.get("depots", []))
    roads_set = set(ids.get("roads", []))
    sectors_set = set(ids.get("sectors", []))

    all_timeline_entries = timeline.get("events", [])
    for entry in all_timeline_entries:
        ev = entry.get("event", {})
        t = ev.get("type")
        subj = ev.get("subject")
        payload = ev.get("payload", {})
        if t in ["site_registered", "camp_status", "shortage_request", "verification_report"]:
            if subj not in camps_set and subj not in depots_set:
                ids_ok = False
                print(f"  Missing camp/depot id in ids.json: {subj}")
        elif t == "stock_report":
            if subj not in camps_set and subj not in depots_set:
                ids_ok = False
                print(f"  Missing site id for stock_report in ids.json: {subj}")
        elif t == "road_status":
            if payload.get("road_id") not in roads_set or subj not in roads_set:
                ids_ok = False
                print(f"  Missing road id in ids.json: {subj}")
        elif t in ["water_level", "landslide_risk", "team_dispatch"]:
            if payload.get("sector_id") not in sectors_set or subj not in sectors_set:
                ids_ok = False
                print(f"  Missing sector id in ids.json: {subj}")

    if ids_ok:
        print("Timeline IDs exist in ids.json: PASS")
    else:
        print("Timeline IDs exist in ids.json: FAIL")
        all_pass = False

    # 3. Roads and sectors in roads.geojson
    road_geo_ok = True
    geo_road_ids = {f["properties"]["road_id"] for f in roads_geo.get("features", [])}
    geo_sector_ids = {f["properties"]["sector_id"] for f in roads_geo.get("features", [])}

    for rid in roads_set:
        if rid not in geo_road_ids:
            road_geo_ok = False
            print(f"  Road {rid} not in roads.geojson")
    for sec in sectors_set:
        if sec not in geo_sector_ids:
            road_geo_ok = False
            print(f"  Sector {sec} not in roads.geojson")

    if road_geo_ok:
        print("Roads and sectors exist in roads.geojson: PASS")
    else:
        print("Roads and sectors exist in roads.geojson: FAIL")
        all_pass = False

    # 4. site_registered matches camps.json or depots.json
    site_reg_ok = True
    camps_map = {c["id"]: c for c in camps}
    depots_map = {d["id"]: d for d in depots}

    for entry in all_timeline_entries:
        ev = entry.get("event", {})
        if ev.get("type") == "site_registered":
            sid = ev.get("subject")
            kind = ev.get("payload", {}).get("kind")
            if kind == "camp":
                if sid not in camps_map:
                    site_reg_ok = False
                    print(f"  site_registered camp {sid} not in camps.json")
                else:
                    c = camps_map[sid]
                    p = ev.get("payload", {})
                    if p.get("name") != c["name"] or p.get("capacity") != c["capacity"] or p.get("access_difficulty") != c["access_difficulty"]:
                        site_reg_ok = False
                        print(f"  site_registered camp {sid} mismatch with camps.json")
            elif kind == "depot":
                if sid not in depots_map:
                    site_reg_ok = False
                    print(f"  site_registered depot {sid} not in depots.json")
                else:
                    d = depots_map[sid]
                    p = ev.get("payload", {})
                    if p.get("name") != d["name"]:
                        site_reg_ok = False
                        print(f"  site_registered depot {sid} mismatch with depots.json")

    if site_reg_ok:
        print("site_registered events match camps.json/depots.json: PASS")
    else:
        print("site_registered events match camps.json/depots.json: FAIL")
        all_pass = False

    # 5. Subject equals payload id fields (#22)
    subj_ok = True
    for entry in all_timeline_entries:
        ev = entry.get("event", {})
        t = ev.get("type")
        subj = ev.get("subject")
        p = ev.get("payload", {})
        if "road_id" in p and p["road_id"] != subj:
            subj_ok = False
        if "sector_id" in p and p["sector_id"] != subj:
            subj_ok = False
        if "camp_id" in p and p["camp_id"] != subj:
            subj_ok = False
        if "task_id" in p and t == "task_accepted" and p["task_id"] != subj:
            subj_ok = False
        if t == "volunteer_location" and subj != ev.get("author_id"):
            subj_ok = False

    if subj_ok:
        print("Subject matches payload ID rule (#22): PASS")
    else:
        print("Subject matches payload ID rule (#22): FAIL")
        all_pass = False

    # 6. Required envelope fields
    required_fields = ["type", "subject", "payload", "severity", "source", "author_id", "schema_version"]
    env_ok = True
    for entry in all_timeline_entries:
        ev = entry.get("event", {})
        for rf in required_fields:
            if rf not in ev:
                env_ok = False
                print(f"  Missing required field {rf} in event {ev}")
        if "id" in ev or "device_time" in ev or "server_time" in ev:
            env_ok = False
            print(f"  Forbidden field (id/device_time/server_time) in timeline: {ev}")

    if env_ok:
        print("Required envelope fields: PASS")
    else:
        print("Required envelope fields: FAIL")
        all_pass = False

    # 7. Enums for type, severity, and source
    allowed_types = {
        "site_registered", "camp_status", "stock_report", "shortage_request", "road_status",
        "water_level", "landslide_risk", "team_dispatch", "task_accepted", "verification_report",
        "delivery_update", "decision", "volunteer_location"
    }
    allowed_severities = {"info", "warning", "critical"}
    allowed_sources = {"volunteer", "camp_lead", "citizen", "simulated_sensor", "system", "coordinator"}

    enum_ok = True
    for entry in all_timeline_entries:
        ev = entry.get("event", {})
        if ev.get("type") not in allowed_types:
            enum_ok = False
            print(f"  Invalid type: {ev.get('type')}")
        if ev.get("severity") not in allowed_severities:
            enum_ok = False
            print(f"  Invalid severity: {ev.get('severity')}")
        if ev.get("source") not in allowed_sources:
            enum_ok = False
            print(f"  Invalid source: {ev.get('source')}")

    if enum_ok:
        print("Enums for type, severity, and source: PASS")
    else:
        print("Enums for type, severity, and source: FAIL")
        all_pass = False

    return all_pass


def main():
    default_min_sec = get_default_minute_seconds()

    parser = argparse.ArgumentParser(description="TRANA Scenario Replay Runner")
    parser.add_argument("--base-url", default="http://localhost:8000", help="Backend base URL")
    parser.add_argument("--speed", type=float, default=1.0, help="Replay speed multiplier")
    parser.add_argument("--minute-seconds", type=float, default=default_min_sec, help="Real seconds per scenario minute")
    parser.add_argument("--seed", default=None, help="Scenario random seed")
    parser.add_argument("--dry-run", action="store_true", help="Print schedule without sending events")
    parser.add_argument("--opening-only", action="store_true", help="Send opening events only (t_min <= 0.5)")
    parser.add_argument("--check", action="store_true", help="Validate scenario files and exit")
    parser.add_argument("--dump-events", metavar="PATH", help="Dump fully built events to JSON file and exit")
    parser.add_argument("--reset", action="store_true", help="Reset backend database before replay starts")
    args = parser.parse_args()

    scenario_dir = pathlib.Path(__file__).resolve().parent

    if args.check:
        passed = check_scenario_files(scenario_dir)
        sys.exit(0 if passed else 1)

    data = load_scenario(scenario_dir)
    seed = args.seed or data["meta"].get("seed", "trana-demo")

    if args.dump_events:
        # Build regular events
        reg_entries = data["timeline"]["events"]
        regular_events = build_events(reg_entries, seed, base_index=0)
        # Build reactive events with mock values
        reactive_entries = data["timeline"].get("reactive", [])
        mock_replacements = {"$TASK_ID": "task-0001", "$ASSIGNEE": "vol-01"}
        reactive_events = build_events(reactive_entries, seed, base_index=1000, replacements=mock_replacements)
        all_events = regular_events + reactive_events
        with open(args.dump_events, "w", encoding="utf-8") as f:
            json.dump(all_events, f, indent=2)
        print(f"Dumped {len(all_events)} events to {args.dump_events}")
        sys.exit(0)

    if args.speed != 1.0:
        print("WARNING: the server's silence detection uses SCENARIO_MINUTE_SECONDS; --speed other than 1 is for development only.")

    print(f"Effective minute-seconds: {args.minute_seconds} (speed {args.speed}x)")

    timeline_entries = data["timeline"]["events"]
    if args.opening_only:
        timeline_entries = [e for e in timeline_entries if e["t_min"] <= OPENING_MAX_T_MIN]

    # Group timeline entries by t_min
    grouped = {}
    for idx, item in enumerate(timeline_entries):
        t_min = item["t_min"]
        grouped.setdefault(t_min, []).append((idx, item))

    sorted_times = sorted(grouped.keys())

    if args.dry_run:
        print("--- DRY RUN SCHEDULE ---")
        for t_min in sorted_times:
            items = grouped[t_min]
            types = [it[1]["event"]["type"] for it in items]
            subjects = [it[1]["event"]["subject"] for it in items]
            print(f"t={t_min:5.2f} min | {len(items):2d} events | types: {set(types)} | subjects: {set(subjects)}")
        print(f"Total scheduled batches: {len(sorted_times)} at {len(timeline_entries)} events.")
        if not args.opening_only:
            print("Reactive entries: 2 configured for camp-b (after task creation).")
        sys.exit(0)

    # Live replay execution
    if args.reset:
        print("Resetting database before replay...")
        try:
            req = urllib.request.Request(
                f"{args.base_url.rstrip('/')}/api/dev/reset",
                data=b"{}",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                print("Database reset successfully via backend endpoint.")
        except Exception:
            try:
                backend_dir = pathlib.Path(__file__).resolve().parent.parent / "backend"
                if str(backend_dir) not in sys.path:
                    sys.path.insert(0, str(backend_dir))
                import reset_db
                reset_db.reset()
            except Exception as ex:
                print(f"Warning: could not reset database: {ex}")

    print(f"Joining {args.base_url} with code {JOIN_CODE}...")
    user_id = join(args.base_url)
    print(f"Joined successfully as user_id: {user_id}")

    last_cursor = None
    start_mono = time.monotonic()
    has_rejected = False

    for t_min in sorted_times:
        due_real_s = (t_min * args.minute_seconds) / args.speed
        elapsed = time.monotonic() - start_mono
        wait_s = due_real_s - elapsed
        if wait_s > 0:
            time.sleep(wait_s)

        items = grouped[t_min]
        # Build batch events
        batch_entries = [it[1] for it in items]
        base_idx = items[0][0]
        batch_events = build_events(batch_entries, seed, base_index=base_idx)

        # Split to MAX_BATCH
        for i in range(0, len(batch_events), MAX_BATCH):
            sub_batch = batch_events[i:i + MAX_BATCH]
            resp = sync(args.base_url, user_id, last_cursor, sub_batch)
            last_cursor = resp.get("cursor", last_cursor)
            accepted = len(resp.get("accepted", []))
            rejected = len(resp.get("rejected", []))
            print(f"t={t_min:.2f} min | sent {len(sub_batch)} | accepted {accepted} | rejected {rejected}")
            if rejected > 0:
                has_rejected = True
                for rej in resp.get("rejected", []):
                    print(f"  REJECTION: id={rej.get('id')} reason={rej.get('reason')} detail={rej.get('detail')}")

    # Handle reactive entries if not opening-only
    if not args.opening_only and data["timeline"].get("reactive"):
        print("Waiting for silence detection verification task for camp-b...")
        task_found = None
        poll_start = time.monotonic()
        while time.monotonic() - poll_start < REACTIVE_WAIT_REAL_S:
            tasks = poll_tasks(args.base_url)
            for t in tasks:
                if t.get("camp_id") == "camp-b" and t.get("status") in ["assigned", "accepted"]:
                    task_found = t
                    break
            if task_found:
                break
            time.sleep(REACTIVE_POLL_REAL_S)

        if not task_found:
            print("WARN: no verification task found for camp-b; silent-camp loop not closed")
        else:
            task_id = task_found.get("task_id")
            assignee = task_found.get("assigned_to", "vol-01")
            print(f"Found verification task {task_id} assigned to {assignee}. Scheduling reactive events...")
            replacements = {"$TASK_ID": task_id, "$ASSIGNEE": assignee}
            reactive_entries = data["timeline"]["reactive"]

            task_detected_mono = time.monotonic()
            for r_idx, r_item in enumerate(reactive_entries):
                after_min = r_item.get("after_task_min", 0.0)
                due_delay_s = (after_min * args.minute_seconds) / args.speed
                elapsed_task = time.monotonic() - task_detected_mono
                wait_r = due_delay_s - elapsed_task
                if wait_r > 0:
                    time.sleep(wait_r)

                built_r = build_events([r_item], seed, base_index=1000 + r_idx, replacements=replacements)
                resp = sync(args.base_url, user_id, last_cursor, built_r)
                last_cursor = resp.get("cursor", last_cursor)
                accepted = len(resp.get("accepted", []))
                rejected = len(resp.get("rejected", []))
                print(f"reactive (+{after_min:.2f}m) | sent {len(built_r)} | accepted {accepted} | rejected {rejected}")
                if rejected > 0:
                    has_rejected = True
                    for rej in resp.get("rejected", []):
                        print(f"  REJECTION: id={rej.get('id')} reason={rej.get('reason')} detail={rej.get('detail')}")

    if has_rejected:
        print("Replay completed with rejections.")
        sys.exit(1)
    else:
        print("Replay completed successfully.")
        sys.exit(0)


if __name__ == "__main__":
    main()
