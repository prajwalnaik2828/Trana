# TRANA Smoke Tests (Checkpoint 1)

This directory contains integration and end-to-end smoke verification tests for TRANA.

> [!WARNING]
> The smoke test writes simulated opening events into the running backend's database. To ensure reliable and clean test assertions, always run against a **freshly reset database**:
> ```powershell
> # 1. Stop the running uvicorn server (Ctrl+C)
> # 2. Delete the SQLite database:
> Remove-Item -Path backend\data\trana.db -ErrorAction SilentlyContinue
> # 3. Restart the server:
> cd backend
> uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
> ```

## Running the Smoke Test

### Help Options
```powershell
python scripts\smoke_test.py --help
```

### Standard Checkpoint 1 Run
From the repository root (with backend running on `http://localhost:8000`):
```powershell
python scripts\smoke_test.py
```

### Idempotency Check
Run the smoke test a second time against the same server without resetting the database:
```powershell
python scripts\smoke_test.py
```
*(All 8 checks should still PASS because event ingestion is strictly idempotent)*

### Full Mode Run (Includes Future Phase Endpoints)
```powershell
python scripts\smoke_test.py --full
```

### Target Custom URL or Timeout
```powershell
python scripts\smoke_test.py --base-url http://localhost:8000 --timeout 15
```

---

## What Each Check Proves

1. **`health`**: Verifies `GET /api/health` returns HTTP 200, status `"ok"`, a valid ISO-8601 UTC timestamp (`server_time`), and a non-empty `contract_version`.
2. **`join_coordinator`**: Verifies `POST /api/join` with code `"COORD-01"` succeeds, returning role `"coordinator"` and a valid `user_id`.
3. **`join_invalid_code`**: Verifies `POST /api/join` with an invalid code returns HTTP 404 with error code `"invalid_code"`.
4. **`sync_opening_events`**: Submits opening scenario events ($t \le 0.5$ min) in one batch through `POST /api/sync`. Verifies all event IDs are accepted and none are rejected.
5. **`sync_idempotency`**: Re-submits the exact same opening batch through `POST /api/sync`. Verifies all event IDs are acknowledged as accepted, no duplicates are created, and `GET /api/state/events` cursor remains unchanged.
6. **`state_camps`**: Verifies `GET /api/state/camps` returns valid `as_of` and `state_version`, contains all 5 camps from `ids.json`, valid confidence status bands (`confirmed`/`unconfirmed`/`uncertain`), and matches expected headcounts and initial water stocks from `camps.json`.
7. **`state_depots`**: Verifies `GET /api/state/depots` contains `depot-1` and `depot-2` with expected initial water quantities from `depots.json`.
8. **`state_events`**: Verifies `GET /api/state/events` returns a cursor string, events ordered monotonically by `seq`, and each event contains server-assigned `server_time` and `seq`.
9. **`plan` (`--full`)**: Verifies `GET /api/plan` returns a valid plan with allocations, shortages, and explanatory notes.
10. **`tasks` (`--full`)**: Verifies `GET /api/tasks` returns the list of active verification tasks.
