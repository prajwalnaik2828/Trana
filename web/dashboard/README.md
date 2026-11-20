# TRANA Coordinator Dashboard

Web dashboard for relief coordinators to monitor disaster camps, roads, volunteer verification tasks, live field events, plan allocations, and equity insights.
Owner: Person C (Command). Scope: `/web/dashboard`.

## Features
- **Map View (Overview)**: Interactive offline MapLibre GL map rendering camps with status and confidence badges, depots, road network closures overlay, vehicle locations (informational), route line from depot, and live volunteer markers.
- **Camp Panel**: Detailed view of camp demographics, vulnerable counts, supply inventory with days of supply left, priority score, reasons, and the Route from Depot selector with ETA & warnings.
- **Event Feed**: Live append-only feed of field reports with plain-language summaries derived strictly from event payloads.
- **Plan View**: Allocation table sorted by priority tier and camp, transparent coordinator reasons, 2-click human-in-the-loop approval bar, HTTP 409 diff panel, and mark-delivered sync actions.
- **Task Queue**: Monitoring active verification tasks, volunteer assignees, and alert states.
- **Equity & Insights**: Recharts visual bar charts and tabular comparison of TRANA vs naive request-count baseline across 4 core humanitarian equity metrics; downloadable in-memory situation reports in PDF and CSV format; coordinator decision audit log.
- **What-If Scenario Planner**: Sandbox tool for coordinators to test hypothetical population surges or road closures and preview allocation impacts in memory without altering the event stream.
- **Offline & Fixture Modes**: Runs against the live backend or standalone with static fixtures (`VITE_USE_FIXTURES=true`).

## Running the Dashboard

### 1. Install Dependencies
```powershell
cd web/dashboard
npm install
```

### 2. Run in Development Mode
```powershell
npm run dev
```
The dashboard runs at `http://localhost:5174`.

### 3. Build for Production
```powershell
npm run build
```

## Configuration (.env)
- `VITE_API_BASE`: Backend API base URL (default: `http://localhost:8000`).
- `VITE_USE_FIXTURES`: Set to `true` to run against contract sample response fixtures without connecting to the backend.
- `VITE_PMTILES_URL`: Optional URL to offline PMTiles vector basemap tile file.
