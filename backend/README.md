# TRANA Backend

## Setup and Run (PowerShell)

### Create and Activate Virtual Environment
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Run the Server
From the `backend` directory:
```powershell
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

## Reset the Demo
1. Stop the running uvicorn server (`Ctrl+C`).
2. Delete the SQLite database file:
```powershell
Remove-Item -Path data\trana.db -ErrorAction SilentlyContinue
```
3. Restart the server.

## Run Tests
From the `backend` directory:
```powershell
pytest
```

## ENGINE DESIGN NOTES (Person A)

N1 Time. Age in scenario minutes = (now - t).total_seconds() / settings.SCENARIO_MINUTE_SECONDS. Observation time of an event = min(device_time, server_time) so late-synced reports keep their real age and a phone clock ahead of the server is clamped. Settings are always read as settings.NAME at call time (never "from app.settings import NAME") so tests can monkeypatch. Helpers live in app/events/models.py: parse_time, to_iso_z, utc_now, observation_time, age_minutes, haversine_km, ApiError.
N2 Layers and hooks. events/store.py owns the SQLite tables and two registries: POST_INGEST_HOOKS (run inside the transaction after each stored event; may append derived events through the same session and queue notifications) and AFTER_COMMIT_HOOKS (run after commit with the stored events and queued notifications; used for SSE). events/validation.py has SUBJECT_CHECKERS (event type to function(session, event) returning bool) for task, allocation and plan existence; the default rejects until the owning phase registers a real checker. Modules register at import time and main.py imports them.
N3 Tables. events (append-only; SQL triggers block UPDATE and DELETE), plans (cache of generated plans keyed by plan_id), tasks (working state of verification tasks; the only table whose rows are updated; facts about tasks still arrive as events).
N4 State. camp_state(events, now=None) returns a dict {as_of, state_version, camps, depots, roads, internal}. camps, depots and roads items match openapi CampState, DepotState and RoadState exactly (no extra keys). internal (stripped before any API response) holds working data per camp (observation times, per-fact confidences, last_delivery_at, in_transit and so on). load_state(session, now=None) in camp_state.py is the only non-pure companion: it loads events, calls camp_state, then applies registered state decorators (tasks add open_task_id).
N5 state_version = first 12 hex characters of sha1 of the canonical JSON (sorted keys) built by ONE function _plan_inputs() in camp_state.py. Inputs: per camp headcount, vulnerable_counts, access_difficulty, stock quantities, requests (item, quantity_needed, urgency, medical_flag), status band, silent, priority tier, in_transit; per depot stock quantities; per road status and band. Never confidence numbers, scores, timestamps or open_task_id. Each phase that adds a plan input extends this one function.
N6 IDs. plan_id = "plan-" + state_version. allocation_id = plan_id + ":" + camp_id + ":" + item + ":" + depot_id (opaque to clients; the engine parses the depot from it; at most 64 characters). task_id = "task-" + 8 hex characters. Events the server derives from verification reports use uuid5 IDs so retries cannot duplicate them.
N7 Errors. ApiError(status, code, message, details) becomes JSON {"error": code, "message": ..., "details": {...}}; codes only invalid_code, validation_error, plan_out_of_date, not_found. FastAPI request-validation errors are converted to 422 validation_error in main.py.
