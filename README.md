# TRANA

**INNOVEX '26 · Akatsuki (INX26-00339) · Abhedya: Disaster Resilience**

TRANA is an **offline-first, trust-aware disaster relief allocation engine** designed for post-disaster environments where communications degrade and field connectivity is intermittent. Unlike naive request-counting systems that deprioritize camps when they lose connectivity, TRANA models data freshness, source trust, and silence explicitly—flagging silent camps as uncertain, guaranteeing minimum survival rations, dispatching field volunteers to verify ground truth, and keeping human coordinators in control of every allocation decision.

> **Simulated Data Notice:** All scenario entities, coordinates (coastal Karnataka placeholders), camp headcounts, depot inventories, and event logs in this repository are **SIMULATED** for demonstration and testing purposes. TRANA collects aggregated counts only (no personal names or individual records). Map geometries and basemap tiles are derived from OpenStreetMap data (© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)).

---

## Key Capabilities

- **Offline-First Field Synchronization:** Field PWA stores reports in IndexedDB (`Dexie`) with an urgent-first outbox queue, exponential backoff retries, clock-skew detection, client-side photo downscaling, and idempotent batch syncing (`POST /api/sync`, `PUT /api/photos/{photo_id}`).
- **Append-Only Event Store & Deterministic State:** All field reports, stock updates, road observations, verification outcomes, and coordinator approvals are stored as immutable UUID-keyed events in SQLite (enforced by database triggers). State is deterministically projected via `camp_state()` and versioned with a 12-character `state_version` hash.
- **Trust Decay & Silent-Camp Protection:** Observations decay over scenario time using per-type half-lives and are adjusted by source trust weights and corroboration/conflict multipliers. Camps that miss expected heartbeats (`SILENT_AFTER_MIN = 3` scenario minutes) are marked `uncertain` / `SILENT`, receive a `provisional` 1-day minimum survival guarantee, and trigger an automatic field verification task assigned to the nearest active volunteer.
- **Explainable Tiered Priority & Allocation:** Pure, deterministic `recommend()` engine ranks camps across `override`, `high`, `medium`, and `low` tiers using a transparent 0–100 score (`shortfall` 40%, `vulnerable` 25%, `delivery_age` 20%, `access` 15%), hard overrides for confirmed medical emergencies or `< 1` day of drinking water, and plain-language coordinator reasons.
- **Human-in-the-Loop Approval Gate:** Plans are never auto-approved. Coordinators review and confirm allocations in a two-click approval flow (`POST /api/plan/approve`). Stale plans whose underlying state changed return HTTP `409 plan_out_of_date` so the UI refreshes and highlights diffs before approval.
- **Dynamic Road Routing:** NetworkX road-network solver (`scenario/roads.geojson`) calculates shortest travel paths, ETAs, and hazard warnings while accounting for flooded/blocked roads and unconfirmed closure penalties.
- **Equity Analytics & Situation Reports:** Compares TRANA against a naive request-count baseline across four humanitarian equity metrics (`min_guarantee_coverage`, `worst_days_of_supply`, `need_ratio_min`, `need_ratio_spread`), with downloadable CSV and PDF (ReportLab) situation reports.
- **In-Memory What-If Simulation:** Coordinators can test hypothetical population surges (`add_population`) or road closures (`set_road_status`) via `POST /api/simulate` without mutating the event log or database.

---

## Architecture & Repository Structure

```text
Trana/
├── backend/                  # FastAPI API, SQLite event store, trust/priority/allocation/routing engines
│   ├── app/
│   │   ├── allocation/       # Pure allocation recommender & approval endpoints (/api/plan, /api/plan/approve)
│   │   ├── events/           # Append-only SQLite store, SSE broadcaster, validation, camp_state projection
│   │   ├── insights/         # Baseline comparison, 4 equity metrics, decision log, CSV/PDF reports
│   │   ├── priority/         # Tiered priority scoring & plain-language reason builder
│   │   ├── routing/          # NetworkX road graph & reachability/ETA calculations
│   │   ├── simulate/         # In-memory what-if simulation engine (/api/simulate)
│   │   ├── sync/             # Batch sync, join code auth, and photo upload/download endpoints
│   │   ├── tasks/            # Verification task assignment, escalation, and lifecycle state
│   │   ├── trust/            # Confidence decay, corroboration, duplicate handling, silence scheduler
│   │   ├── db.py             # SQLAlchemy engine & SQLite schema initialization
│   │   ├── main.py           # FastAPI entrypoint, CORS, lifespan scheduler, error handlers
│   │   └── settings.py       # Single source of truth for all demo parameters & join codes
│   ├── tests/                # Pytest suite (unit, contract conformance, hardening, end-to-end)
│   ├── requirements.txt
│   └── reset_db.py           # Resets SQLite DB cleanly (safe while server is running)
├── web/
│   ├── dashboard/            # Coordinator Command Console (React 19, Vite, MapLibre GL, Tailwind, Recharts)
│   └── field/                # Offline-First Field PWA (React 19, Vite, Workbox, Dexie, MapLibre GL, i18n)
├── contracts/                # Shared API & event contracts
│   ├── openapi.yaml          # OpenAPI 3.0.3 API specification
│   ├── events.schema.json    # JSON Schema (draft-07) for all 13 event types
│   ├── DECISIONS.md          # Team architectural & scoring decisions
│   ├── sample_events/        # Example event payloads & scenario_opening.json
│   └── sample_responses/     # Example API responses used as dashboard fixtures & stub replies
├── scenario/                 # Deterministic 8-minute coastal Karnataka flood scenario
│   ├── replay.py             # Scenario replay runner & validator
│   ├── events_timeline.json  # Timed disaster events (camp silence, road flood, shortage request)
│   ├── roads.geojson         # 9 road segments across 3 sectors
│   ├── camps.json            # 5 simulated relief camps (camp-a .. camp-e)
│   ├── depots.json           # 2 supply depots (depot-1, depot-2)
│   ├── vehicles.json         # 3 informational vehicles
│   └── ids.json              # Canonical entity IDs
├── scripts/
│   ├── smoke_test.py         # 14-check integration smoke test suite
│   └── README.md             # Smoke test guide, 3-minute demo script, and demo-day checklist
├── desktop/                  # Static HTML design reference mockups
└── .env.example              # Example backend environment configuration
```

---

## Tech Stack

| Subsystem | Stack | Port | Protocol |
|---|---|---|---|
| **Backend API** (`backend/`) | Python 3.12+, FastAPI, SQLAlchemy, SQLite, APScheduler, NetworkX, ReportLab, Pydantic | `8000` | HTTP / SSE |
| **Field PWA** (`web/field/`) | React 19, Vite 6, Tailwind CSS v4, Workbox PWA, Dexie (IndexedDB), MapLibre GL, PMTiles | `5173` | HTTP or HTTPS |
| **Coordinator Dashboard** (`web/dashboard/`) | React 19, Vite 6, Tailwind CSS v4, MapLibre GL, PMTiles, Recharts | `5174` | HTTP |
| **Field Dev Stub** (`web/field/dev-stub/`) | Node.js HTTP stub server (standalone testing without Python backend) | `8010` | HTTP |

---

## Quick Start (PowerShell)

### 1. Start the Backend API (Port `8000`)

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Verify the backend is running at `http://localhost:8000/api/health`.

### 2. Start the Coordinator Dashboard (Port `5174`)

In a second terminal:

```powershell
cd web\dashboard
npm install
npm run dev
```

Open `http://localhost:5174`.

> **Standalone Fixture Mode:** To preview the dashboard UI without running the backend:
> ```powershell
> cd web\dashboard
> npm run dev:fixtures
> ```

### 3. Start the Field PWA (Port `5173`)

Requires Node.js v20+ and npm v10+. In a third terminal:

```powershell
cd web\field
npm install
npm run dev
```

Open `http://localhost:5173`. Relative `/api` calls are proxied to `TRANA_API_TARGET` (default `http://127.0.0.1:8000`), and Vite automatically falls back to the embedded dev stub if the backend is offline (or run `npm run dev:stub` to force stub mode, or `npm run stub` to start the standalone stub server on port `8010`).

> **Mobile / LAN HTTPS Testing:** Service workers and geolocation on non-localhost devices require HTTPS. Generate local certs with `mkcert`, then add `TRANA_CERT_FILE` and `TRANA_KEY_FILE` to `web/field/.env.local` (see [web/field/README.md](web/field/README.md)).

### 4. Run the Simulated Disaster Replay

From the repository root (with the backend running on port `8000`):

```powershell
python scenario\replay.py --base-url http://localhost:8000
```

Useful `replay.py` flags:
- `--check` — Validate scenario files and structure without hitting the server.
- `--dry-run` — Print the event schedule.
- `--opening-only` — Send only opening setup events ($t \le 0.5$ min).
- `--speed 2.0 --minute-seconds 20` — Accelerated development replay (keep `--speed 1.0` for accurate silence-detection timing).

### 5. Resetting the Database Between Runs

Because ingestion is strictly idempotent, re-running `replay.py` against an existing database ignores already-seen deterministic UUIDs. Reset the database cleanly at any time:

```powershell
python backend\reset_db.py
```

Or stop the server and delete `backend\data\trana.db`.

---

## Configuration & Demo Identities

### Environment Variables

- **Root / Backend (`.env.example`):**
  - `API_HOST` (`0.0.0.0`), `API_PORT` (`8000`)
  - `DB_PATH` (`backend/data/trana.db`)
  - `PHOTO_DIR` (`backend/data/photos`)
  - `CORS_ORIGINS` (`http://localhost:5173,http://localhost:5174`)
  - `SCENARIO_MINUTE_SECONDS` (default `20` in `backend/app/settings.py`, scaling the 8-minute scenario to ~2.7 minutes)
  - `TRANA_DISABLE_SCHEDULER=1` (disables background silence-tick APScheduler job, used in tests)
- **Coordinator Dashboard (`web/dashboard/.env.example`):**
  - `VITE_API_BASE` (`http://localhost:8000`)
  - `VITE_USE_FIXTURES` (`true` to use static contract fixtures)
  - `VITE_PMTILES_URL` (optional offline PMTiles vector basemap URL)
- **Field App (`web/field/.env.example`):**
  - `TRANA_API_TARGET` (`http://127.0.0.1:8000`)
  - `TRANA_CERT_FILE`, `TRANA_KEY_FILE` (optional HTTPS certificates)

### Simulated Join Codes (`backend/app/settings.py`)

Joining requires backend connectivity once (`POST /api/join`); afterward the session persists locally on the device.

| Join Code | Role | User ID | Camp ID | Display Name |
|---|---|---|---|---|
| `CAMP-A1` .. `CAMP-E1` | `camp_lead` | `lead-a1` .. `lead-e1` | `camp-a` .. `camp-e` | Camp Lead A .. E |
| `VOL-01` .. `VOL-03` | `volunteer` | `vol-01` .. `vol-03` | `None` | Volunteer 01 .. 03 |
| `COORD-01` | `coordinator` | `coord-01` | `None` | Coordinator 01 |

---

## API & Event Contracts

All API endpoints and event schemas are defined in [contracts/openapi.yaml](contracts/openapi.yaml) and [contracts/events.schema.json](contracts/events.schema.json).

### Endpoints (`/api`)

| Method & Path | Purpose |
|---|---|
| `GET /api/health` | Health check, server UTC time, contract version |
| `POST /api/join` | Exchange demo join code for role, `user_id`, and `camp_id` |
| `POST /api/sync` | Idempotent batch ingestion of field/dashboard events + open task delivery |
| `PUT /api/photos/{photo_id}` | Idempotent binary photo upload (`<= 1 MB`) |
| `GET /api/photos/{photo_id}` | Retrieve uploaded verification/observation photo |
| `GET /api/state/camps` | Projected camp states, confidence bands, priority tiers, and `state_version` |
| `GET /api/state/depots` | Projected depot stock levels |
| `GET /api/state/roads` | Projected road conditions, confidence bands, and tags |
| `GET /api/state/events` | Cursor-paginated append-only event log (`?since=&limit=`) |
| `GET /api/stream` | Server-Sent Events (SSE) stream for live state, task, and plan updates |
| `GET /api/tasks` | Verification task queue and lifecycle statuses |
| `GET /api/plan` | Deterministic recommended allocation plan and shortages for current `state_version` |
| `POST /api/plan/approve` | Coordinator approval (`200` on match, `409 plan_out_of_date` if state changed) |
| `GET /api/routes` | Route path, ETA, and hazard warnings (`?from=&to=`) |
| `GET /api/insights` | TRANA vs. baseline equity metrics and coordinator decision log |
| `GET /api/report` | Export situation report (`?format=csv` or `?format=pdf`) |
| `POST /api/simulate` | Pure in-memory what-if allocation simulation |
| `POST /api/dev/reset` | Development helper to reset the SQLite database to an empty state |

### Event Types & Units

- **13 Event Types:** `site_registered`, `camp_status`, `stock_report`, `shortage_request`, `road_status`, `water_level`, `landslide_risk`, `team_dispatch`, `task_accepted`, `verification_report`, `delivery_update`, `decision`, `volunteer_location`.
- **Standard Units:** `water` and `food` in `person_days`, `medicine` in `kits`, `blankets` in `pieces`.
- **Supported Field Languages:** English (`en`), Kannada (`kn`), and Hindi (`hi`).

---

## Testing & Verification

### Backend Unit & Integration Tests

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pytest
```

Covers event store append-only triggers, validation, trust/confidence decay, silence detection, priority scoring, allocation hardening, road routing, equity insights, what-if simulation, contract conformance, and end-to-end lifecycle flows.

### End-to-End Smoke Test (14 Checks)

Against a freshly reset backend running on `http://localhost:8000`:

```powershell
python scripts\smoke_test.py --full
```

Verifies health, join auth, idempotent batch sync, state projection, plan generation, tasks, routing, equity insights, what-if simulation, and CSV report export.

### Field PWA Unit Tests & Scenario Validation

```powershell
# Field PWA unit tests (Node built-in test runner)
cd web\field
npm test

# Scenario integrity check
python scenario\replay.py --check
```

For physical smartphone verification (airplane mode queuing, automatic reconnect sync, photo compression, clock skew detection, and multilingual layout checks), see [web/field/TESTING.md](web/field/TESTING.md).

---

## License

This project is licensed under the Apache License 2.0 — see the [LICENSE](LICENSE) file for details.
