# TRANA Coordinator Dashboard

Web dashboard for relief coordinators to monitor disaster camps, roads, volunteer verification tasks, and live field events.
Owner: Person C (Command).

## Features
- **Map View**: Interactive offline MapLibre GL map rendering camps with status and confidence badges, depots, road network status, vehicle locations (informational), and live volunteer locations.
- **Camp Panel**: Detailed view of camp demographics, vulnerable counts, supply inventory with days of supply left, priority score, and reasons.
- **Event Feed**: Live append-only feed of field reports with plain-language summaries derived strictly from event payloads.
- **Offline & Fixture Modes**: Runs against the live backend or standalone with static contract fixtures.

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
