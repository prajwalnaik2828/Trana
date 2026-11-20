# TRANA Smoke Tests, Demo Script & Operations Guide

This directory contains integration and end-to-end smoke verification tests for TRANA, the 3-minute demo script, demo-day backup checklists, and the tagging routine.

> [!WARNING]
> The smoke test writes simulated opening scenario events into the running backend database. To ensure reliable and clean test assertions, always run against a **freshly reset database**:
> ```powershell
> # 1. Stop the running uvicorn server (Ctrl+C)
> # 2. Delete the SQLite database:
> Remove-Item -Path backend\data\trana.db -ErrorAction SilentlyContinue
> # 3. Restart the server:
> cd backend
> uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
> ```

---

## Running the Smoke Test

### Standard Checkpoint 1 Run
From the repository root (with backend running on `http://localhost:8000`):
```powershell
python scripts\smoke_test.py
```

### Full Mode Run (All 14 Endpoint Checks)
Runs the complete test suite including routing, insights, simulate, and report downloads:
```powershell
python scripts\smoke_test.py --full
```

### Idempotency Verification
Run the smoke test a second time against the same server without resetting the database:
```powershell
python scripts\smoke_test.py --full
```
*(All checks PASS because event ingestion and state projection are strictly idempotent)*

---

## What Each Smoke Test Check Proves

1. **`health`**: Verifies `GET /api/health` returns HTTP 200, status `"ok"`, an ISO-8601 UTC timestamp (`server_time`), and a non-empty `contract_version`.
2. **`join_coordinator`**: Verifies `POST /api/join` with code `"COORD-01"` succeeds, returning role `"coordinator"` and a valid `user_id`.
3. **`join_invalid_code`**: Verifies `POST /api/join` with an invalid code returns HTTP 404 with error code `"invalid_code"`.
4. **`sync_opening_events`**: Submits opening scenario events ($t \le 0.5$ min) in one batch through `POST /api/sync`. Verifies all event IDs are accepted and none are rejected.
5. **`sync_idempotency`**: Re-submits the exact same opening batch through `POST /api/sync`. Verifies all event IDs are acknowledged as accepted, no duplicates are created, and `GET /api/state/events` cursor remains unchanged.
6. **`state_camps`**: Verifies `GET /api/state/camps` returns valid `as_of` and `state_version`, contains all 5 camps from `ids.json`, valid confidence status bands (`confirmed`/`unconfirmed`/`uncertain`), and matches expected headcounts and initial water stocks from `camps.json`.
7. **`state_depots`**: Verifies `GET /api/state/depots` contains `depot-1` and `depot-2` with expected initial water quantities from `depots.json`.
8. **`state_events`**: Verifies `GET /api/state/events` returns a cursor string, events ordered monotonically by `seq`, and each event contains server-assigned `server_time` and `seq`.
9. **`plan` (`--full`)**: Verifies `GET /api/plan` returns a valid plan with `plan_id`, `state_version`, allocations, shortages, and explanatory notes.
10. **`tasks` (`--full`)**: Verifies `GET /api/tasks` returns the list of active verification tasks.
11. **`routes` (`--full`)**: Verifies `GET /api/routes?from=depot-1&to=camp-b` returns `ok`, `eta`, `path`, and `warnings`.
12. **`insights` (`--full`)**: Verifies `GET /api/insights` returns `as_of`, `equity.trana`, `equity.baseline`, and `decision_log`.
13. **`simulate` (`--full`)**: Verifies `POST /api/simulate` with `add_population` returns simulated `plan` and `shortages` without storing events.
14. **`report_csv` (`--full`)**: Verifies `GET /api/report?format=csv` returns valid `text/csv` with comment-free header and `data_label="SIMULATED"`.

---

## Demo Script (about 3 minutes)

**Target scenario time scale**: `SCENARIO_MINUTE_SECONDS = 20` (in `backend/app/settings.py`). Total 8.0 scenario minutes = 160 real seconds (~2 min 40 sec + commentary).

### Beat 1: The Problem (0:00 – 0:15)
- **Say**: *"In disaster relief, aid is distributed to whoever shouts loudest. When communication lines collapse, remote camps go silent—and under naive systems, silence means zero requests, causing isolated communities to starve. TRANA is an offline-first, trust-aware disaster relief allocation engine that guarantees aid to silent camps and keeps human coordinators in control."*
- **Show**: Landing screen of the TRANA Coordinator Dashboard (`http://localhost:5174`).

### Beat 2: Start Replay & Map Overview (0:15 – 0:40)
- **Action**: In PowerShell terminal 1, start the live scenario replay:
  ```powershell
  python scenario\replay.py --base-url http://localhost:8000
  ```
- **Show**: Switch to Dashboard Overview tab.
- **Audience sees**:
  - Map populates with 5 disaster camps (`Camp A` through `Camp E`) and 2 supply depots in coastal Karnataka.
  - Live SSE feed streams initial site registrations and stock reports in real time.
  - All 5 camps display green `Confirmed` confidence badges (100%).

### Beat 3: Camp B Goes Silent — Uncertainty, Never Deprioritization (0:40 – 1:05)
- **Time in Scenario**: $t = 2.0$ scenario minutes (~40 real seconds).
- **Say**: *"At minute 2, floodwaters knock out communications at Camp B. Notice Camp B stopped sending heartbeats. Under traditional baselines, Camp B drops to zero priority. But watch TRANA:"*
- **Audience sees**:
  - Camp B's confidence decays below 0.70.
  - Camp B receives an amber `Uncertain` badge and `SILENT` alert tag.
  - TRANA assigns Camp B a `High` priority tier with a guaranteed minimum survival allocation.

### Beat 4: Field Verification Task Dispatched (1:05 – 1:30)
- **Show**: Tasks tab on Dashboard and Field App on mobile (`https://localhost:5173`).
- **Say**: *"Rather than guessing, TRANA automatically generates a verification task for Camp B. In the offline Field App, Volunteer 01 receives and accepts the task."*
- **Audience sees**:
  - Task `task-0001` transitions from `unassigned` to `assigned` to `accepted`.
  - Volunteer location marker moves along the route toward Camp B.

### Beat 5: Volunteer Report Corrects Ground Truth (1:30 – 1:55)
- **Show**: Volunteer submits verification report in Field App.
- **Say**: *"Volunteer 01 reaches Camp B and reports that headcount has swelled to 450 people with zero drinking water remaining. Notice the conflict resolution: the field report overrides the stale estimate, and confidence jumps back to Confirmed."*
- **Audience sees**:
  - Dashboard updates via SSE: Camp B headcount updates, confidence restored, open task marked completed.

### Beat 6: Recommended Plan & Coordinator Two-Click Approval (1:55 – 2:20)
- **Action**: Switch to the **Plan** tab on the Dashboard.
- **Say**: *"The engine generates an allocation plan. Look at the reasons column: Camp B receives priority water because of verified critical need and minimum survival guarantee. And crucially: TRANA recommends, but the coordinator decides. The system NEVER auto-approves."*
- **Action**: Click "Review & Approve Plan", review the confirmation modal, and click "Confirm Approval".
- **Audience sees**:
  - Plan status updates to `Approved by coord-01`.
  - Approval event is appended to the immutable event log.

### Beat 7: Equity Comparison vs Request-Count Baseline (2:20 – 2:40)
- **Action**: Switch to the **Insights** tab.
- **Say**: *"Why is TRANA better than standard baselines? Look at our four humanitarian equity metrics: TRANA covered 100% of priority camps with guaranteed rations, while naive request-counting left Camp B with 0%. We prevented starvation cliffs and cut allocation disparity in half."*
- **Audience sees**:
  - `+50%` Priority Coverage Advantage banner.
  - Side-by-side Recharts bar charts comparing TRANA vs Baseline.
  - Coordinator decision log with the timestamped approval.
  - "Download PDF Report" and "Download CSV" buttons.

### Beat 8: What-If Scenario Simulation (2:40 – 3:00)
- **Action**: Switch to the **WhatIf** tab. Add `+500` headcount at Camp C. Click "Run what-if".
- **Say**: *"Before deploying trucks, coordinators can test hypothetical scenarios. Let's test a 500-person refugee surge at Camp C. In 100 milliseconds, TRANA computes the impact in memory without polluting the database."*
- **Audience sees**:
  - Amber banner: `"WHAT-IF: simulated, not stored, cannot be approved"`.
  - Client-side comparison table showing Camp C allocation jump (`+1,500 person_days`).
  - Read-only plan view with no approval controls.

### Beat 9: Close (3:00)
- **Say**: *"TRANA combines offline-first PWA field sync, trust-aware confidence decay, explainable rule-based allocation, and coordinator human-in-the-loop approval. Thank you."*

---

## Demo-Day Backup Checklist

1. **Clean Database Reset**:
   ```powershell
   Remove-Item -Path backend\data\trana.db -ErrorAction SilentlyContinue
   ```
2. **Ports Free Verification**:
   - Backend API: `8000`
   - Field App: `5173`
   - Coordinator Dashboard: `5174`
   Check with: `Get-NetTCPConnection -LocalPort 8000, 5173, 5174 -ErrorAction SilentlyContinue`
3. **Pre-Join Field Devices**:
   - Join all volunteer and camp-lead phones with valid codes (`VOL-01`, `CAMP-A1`, etc.) **BEFORE** taking the network offline (Decision 25: joining requires initial backend auth).
4. **mkcert Certificate Trusted on Mobile**:
   - Ensure `mkcert -install` root CA was exported to Android/iOS devices and marked as trusted for HTTPS service worker sync.
5. **Local PMTiles Vector Map File**:
   - Ensure local offline PMTiles file exists in `web/dashboard/public/` or local tile server so basemaps render without internet.
6. **Fixture Fallback Verified**:
   - Test dashboard with `$env:VITE_USE_FIXTURES="true"; npm --prefix web/dashboard run dev` to confirm full demo can run offline from static fixtures if backend fails.
7. **Screen Recording & Beat Screenshots**:
   - Have an MP4 screen recording of a complete 3-minute rehearsed run and PNG slides of each beat ready on desktop.
8. **Pre-Stage Smoke Test**:
   ```powershell
   python scripts\smoke_test.py --full
   ```
   Must print `14 passed, 0 failed` immediately before going on stage.
9. **Hardware Readiness**:
   - Laptop fully charged (100%), power adapter connected.
   - Windows Sleep / Screen Timeout set to "Never".
   - Dedicated local Wi-Fi hotspot active and tested.
10. **Emergency Reset Commands**:
    ```powershell
    # Kill all running dev servers:
    Get-Process -Name "*uvicorn*", "*node*" | Stop-Process -Force
    # Delete database:
    Remove-Item backend\data\trana.db -Force -ErrorAction SilentlyContinue
    # Restart backend:
    Start-Process python -ArgumentList "-m uvicorn app.main:app --port 8000" -WorkingDirectory backend
    ```

---

## Tagging Routine

> [!IMPORTANT]
> The tagging routine is run by the **human owner only**, never by autonomous agents, and never on feature branches.

Sequential order of milestone checkpoints:
1. `cp1-skeleton` (Skeleton and smoke test)
2. `cp2-trust-tasks` (Confidence decay and verification tasks)
3. `cp3-gate` (Plan table, reasons, two-click approval, 409 diff)
4. `cp4-extras` (Road network routing, dynamic reachability)
5. `freeze` (Feature freeze, tests passing)
6. `final` (Demo-ready release)

### PowerShell Tagging Commands
```powershell
git checkout main
git pull origin main
git tag <tag-name>
git push origin <tag-name>
git checkout c/command
```

---

## FOR THE ROOT README (paste by hand)

```markdown
### Command & Coordinator Integration (Person C)

The Command subsystem powers the humanitarian coordinator's operational situational awareness, allocation review, scenario simulation, and offline demonstration:

- **Coordinator Dashboard (`/web/dashboard`)**: Web console running on port `5174` (Vite + React 19 + MapLibre GL + Tailwind CSS + Recharts). Features interactive offline disaster map, camp vulnerability status, live append-only event stream, route-from-depot travel times, two-click plan approval, and side-by-side equity comparison.
- **Simulated Flood Scenario (`/scenario`)**: Deterministic 8-minute flood disaster timeline in coastal Karnataka with 5 camps, 2 depots, 9 road segments, and 3 sectors. Time is scaled via `SCENARIO_MINUTE_SECONDS=20`.
- **Scenario Replay Runner (`/scenario/replay.py`)**: Streams deterministic UUIDv5 events over SSE / `/api/sync` to simulate unfolding flood emergency and silence transitions.
- **End-to-End Smoke Test (`/scripts/smoke_test.py`)**: Automated 14-point test suite verifying API health, coordinator join, idempotent sync, camp/depot state projection, route finding, insights, what-if simulation, and situation reports.
- **Situation Reports & What-If Planner**: In-memory PDF (ReportLab) and CSV exports, and transient what-if sandbox for modeling population surges.

#### PowerShell Run Commands
```powershell
# 1. Start Backend API (Port 8000)
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# 2. Start Coordinator Dashboard (Port 5174)
cd web\dashboard
npm run dev

# 3. Start Field App over HTTPS (Port 5173)
cd web\field
npm run dev

# 4. Run Scenario Replay
python scenario\replay.py --base-url http://localhost:8000

# 5. Run Full Smoke Test
python scripts\smoke_test.py --full
```

#### Ports & Protocols
| Subsystem | Port | Protocol | Notes |
|---|---|---|---|
| Backend API | `8000` | HTTP / SSE | FastAPI application |
| Field App | `5173` | HTTPS | PWA for volunteers & camp leads |
| Coordinator Dashboard | `5174` | HTTP | Relief command console |

#### Data & Map Attribution
- **Simulated Data Notice**: ALL scenario data, camps, populations, inventories, and event records are **SIMULATED** for demonstration purposes. No real personal data or live tracking coordinates are used.
- **Map Attribution**: Basemap vector tiles and geographic geometries are derived from OpenStreetMap data (© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)).
```
