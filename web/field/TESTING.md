# TRANA Field PWA — Verification and Test Procedures (Checkpoint 3 Gate)

This document specifies the real-device physical test procedures for the **TRANA Field Application** (`/web/field`). 
All test result cells below are intentionally left **blank** for verification on physical mobile hardware.

---

## (a) Setup and Prerequisites

### 1. Environment & Network
* **HTTPS Requirement**: The PWA service worker and secure context APIs (`navigator.storage`, `navigator.geolocation`, Web Crypto) require HTTPS or localhost. For testing on a physical phone:
  * Run Vite dev server with host enabled: `npm run dev -- --host`
  * Configure SSL certificates using local mkcert or access via reverse proxy / Cloudflare tunnel.
* **Backend or Dev Stub**:
  * **Dev Stub**: Run `node dev-stub/server.mjs` on port `8010` (includes failure modes and simulated demo records).
  * **Real Backend**: Python FastAPI backend running at port `8000`.
* **Testing Hardware**:
  * Modern Android (Chrome) or iOS (Safari) smartphone connected to the same local network or test AP.

### 2. How to Inspect IndexedDB & Service Worker on Mobile
* **Android Chrome via USB Debugging**:
  1. Enable *Developer options* and *USB debugging* on the Android device.
  2. Connect phone to laptop via USB cable.
  3. On laptop Chrome, navigate to `chrome://inspect/#devices`.
  4. Click **Inspect** under the remote TRANA Field tab to open Chrome DevTools.
  5. Go to **Application** tab $\to$ **IndexedDB** $\to$ `trana-field`:
     * Inspect tables: `outbox`, `eventLog`, `photos`, `tasks`, `meta`, `stateCache`.
  6. Go to **Application** $\to$ **Cache Storage** $\to$ `trana-tiles`:
     * Verify offline `.pmtiles` file caching.
* **iOS Safari via Web Inspector**:
  1. On iPhone: *Settings* $\to$ *Safari* $\to$ *Advanced* $\to$ enable *Web Inspector*.
  2. Connect iPhone to Mac and open Safari Develop menu.

### 3. Join Codes & Test Identities (Simulated)
| Join Code | Role | User ID | Camp ID | Display Name (Simulated) | Purpose / Source |
|---|---|---|---|---|---|
| `CAMP-A1` | `camp_lead` | `lead-a1` | `camp-a` | Camp Lead A | Opening scenario camp lead |
| `CAMP-B1` | `camp_lead` | `lead-b1` | `camp-b` | Camp Lead B | Stock report scenario camp lead |
| `CAMP-C1` | `camp_lead` | `lead-c1` | `camp-c` | Camp Lead C | Opening scenario camp lead |
| `CAMP-D1` | `camp_lead` | `lead-d1` | `camp-d` | Camp Lead D | Shortage request scenario camp lead |
| `CAMP-E1` | `camp_lead` | `lead-e1` | `camp-e` | Camp Lead E | Opening scenario camp lead |
| `VOL-01` | `volunteer` | `vol-01` | `None` | Volunteer 01 | Primary test volunteer (tasks assigned) |
| `VOL-02` | `volunteer` | `vol-02` | `None` | Volunteer 02 | Secondary volunteer (road observations) |
| `VOL-03` | `volunteer` | `vol-03` | `None` | Volunteer 03 | Tertiary volunteer |
| `COORD-01` | `coordinator` | `coord-01` | `None` | Coordinator 01 | Coordinator role (blocked from field join) |

---

## (b) Field Verification Test Matrix

> **Note to Tester**: Fill in columns `Pass / Fail`, `Phone Model`, `Date`, and `Notes` during physical testing.

| ID | Test Scenario | Steps | Expected Result | Pass / Fail | Phone Model | Date | Notes |
|---|---|---|---|---|---|---|---|
| **T1** | **Airplane Mode (Offline Queuing)** | 1. Join as `CAMP-A1`.<br>2. Enable Airplane Mode.<br>3. Submit a Camp Report (headcount 120).<br>4. Submit a Road Observation (road blocked).<br>5. Force close browser and reopen app. | App loads offline. Banner displays `[OFFLINE] Offline: reports are saved on this phone`. Outbox shows 2+ pending events with created phone timestamps. | | | | |
| **T2** | **Automatic Reconnection Sync** | 1. With items queued from T1, disable Airplane Mode.<br>2. Do not tap anything on the screen. | Online event triggers sync automatically within 1-2s. Banner transitions to `[ONLINE] All reports sent`. Pending count drops to 0. | | | | |
| **T3** | **Urgent-First Outbox Priority** | 1. Enable Airplane Mode.<br>2. Submit a normal road observation (priority 1).<br>3. Submit a shortage request with critical urgency (priority 0).<br>4. Reconnect to network and inspect stub/server logs. | The shortage request event (priority 0) is sent in the batch *before* the road status event, despite being created later. | | | | |
| **T4** | **Large Photo Compression & Sync** | 1. Capture a high-res camera photo (e.g. 12 MP, >4 MB).<br>2. Attach to a road observation.<br>3. Save observation. | Image is downscaled locally to $\le 1280\text{px}$ side and compressed to $<800\text{ KB}$ JPEG. Text event syncs first via `POST /api/sync`; photo uploads via idempotent `PUT /api/photos/{id}`. | | | | |
| **T5** | **Incorrect Phone Clock Detection** | 1. Disable automatic network time on phone.<br>2. Set clock ahead by +10 min, then -2 days.<br>3. Open app and submit a report.<br>4. Re-enable automatic network time. | Banner shows `[TIME]` warning: *"Phone clock looks wrong by ~N min. Set Date & time to automatic"*. Event `device_time` retains phone's actual clock time (Decision N13); reports are not blocked. Warning disappears on automatic time. | | | | |
| **T6** | **Server Error & Exponential Backoff** | 1. Switch stub to `fail500` mode (`/__stub/mode/fail500`).<br>2. Queue a report.<br>3. Observe retry countdown on banner.<br>4. Tap "Sync now" button. | Banner shows `[RETRY] Cannot reach server, retrying in N s` with exponential backoff and jitter. Tapping "Sync now" immediately bypasses the backoff wait. | | | | |
| **T7** | **Rejected Event & Safe Retry** | 1. In `#dev` panel, enqueue a test event with subject `unknown-subject-test`.<br>2. Trigger sync.<br>3. Open Outbox screen.<br>4. Tap "Retry". | Event status transitions to `failed` with plain explanation: *"The camp or road is not registered yet"*. Event cannot be deleted/edited (Decision N14). Tapping "Retry" resets status to `pending` with attempts = 0. | | | | |
| **T8** | **App Kill Mid-Sync (Idempotency)** | 1. Queue multiple events offline.<br>2. Reconnect and swipe away / terminate browser app while sync is in flight.<br>3. Reopen app. | Reset procedure resets orphaned `sending` rows back to `pending`. On next sync, server dedupes by event UUID; no duplicate records created. | | | | |
| **T9** | **Service Worker Offline Cache & Update** | 1. Load app, then go fully offline.<br>2. Refresh page in browser.<br>3. Start filling a form.<br>4. Trigger service worker update. | App shell loads instantly from Workbox cache. Service worker update banner appears (*"A new version of TRANA Field is available"*) without destroying half-filled form data. | | | | |
| **T10** | **Offline Join Guard** | 1. Clear session storage / open fresh browser in Airplane Mode.<br>2. Attempt to join with code `VOL-01`.<br>3. Reconnect and join. | Offline join fails gracefully with message: *"Joining needs a connection once. Try again when you have signal."* (Decision 25). Once joined, all functionality works offline. | | | | |
| **T11** | **Offline Map & Cached State** | 1. While online, tap "Save map for offline" on Map screen.<br>2. Go to Airplane Mode and reload app.<br>3. Browse Map, Camps, Depots, and Roads tabs. | Vector basemap renders offline from Cache Storage. All lists show last-known data with visible `AsOfBadge` timestamps; stale items (>10 min) clearly display `"old"`. | | | | |
| **T12** | **Multi-Role Concurrency (Camp Lead + Volunteer)** | 1. Device 1 joins as `CAMP-A1` (Camp Lead).<br>2. Device 2 joins as `VOL-01` (Volunteer).<br>3. Device 1 files shortage/status report.<br>4. Device 2 accepts verification task, inspects camp, and submits report outcome `differs`. | Both devices operate concurrently offline and sync without collision. Device 2 task transitions from `assigned` $\to$ `accepted` $\to$ `reported`. | | | | |

---

## (c) Known Architectural Limitations

The following limitations reflect the intentional offline-first architecture of TRANA Field:
1. **No Push Notifications**: Tasks and coordinator decisions are delivered during sync requests (`POST /api/sync`). There is no persistent WebSocket or push notification daemon running in the background.
2. **Joining Requires Network Connection Once (Decision 25)**: Device join codes are validated against server credentials. Once joined, credentials persist in localStorage and operate completely offline.
3. **Append-Only Event Store (Decision N14)**: Events are immutable. Rejected or failed events remain in the outbox queue and cannot be edited or deleted by the user; only the queue row status can be retried.
4. **Roads Displayed as List Only (Decision N10)**: Road conditions and hazard bands are presented as a structured list with warnings and timestamps; client-side road geometry vectors are not dynamically rendered over the basemap.
5. **Privacy Safeguards (Decision 12)**: Aggregated counts only (headcount, elderly, children, medical cases). No personal identifying details, names, or individual records are captured. Demo photos have EXIF metadata stripped.

---

## (d) Languages & Localization Checks (Phase 8)

> **Note to Tester**: Verify each screen across all 3 supported languages (**English**, **ಕನ್ನಡ**, **हिन्दी**) on a physical phone (360px viewport). Ensure proper font rendering, no text truncation or overflow clipping, and leave result cells empty for manual verification.

| ID | Test Scenario | Language | Checks & Verification Steps | Pass / Fail | Phone Model | Date | Notes |
|---|---|---|---|---|---|---|---|
| **L1** | **Home Screen & Selector** | English, Kannada, Hindi | 1. Tap language buttons on Home (`English`, `ಕನ್ನಡ`, `हिन्दी`).<br>2. Verify immediate UI update without losing session.<br>3. Inspect role label, action tiles, and change code button. | | | | |
| **L2** | **Camp Report Form** | English, Kannada, Hindi | 1. Open Camp Report screen.<br>2. Verify section headers (Headcount, Extra Care, Stock, Requests).<br>3. Trigger plausibility warnings modal; check warning text wraps properly. | | | | |
| **L3** | **Observation Form** | English, Kannada, Hindi | 1. Open Field Observation screen.<br>2. Verify road statuses (`Open`, `Blocked`, `Flooded`, `Unknown`) and water depths.<br>3. Verify photo guidelines, tag chips, and save button. | | | | |
| **L4** | **Map & Status Tabs** | English, Kannada, Hindi | 1. Open Map & Status screen.<br>2. Switch between Map, Camps, Depots, and Roads tabs.<br>3. Verify badge labels, condition bands, and last-known data timestamps. | | | | |
| **L5** | **Tasks & Verification** | English, Kannada, Hindi | 1. Open Tasks screen as volunteer.<br>2. Verify accept / complete deadlines.<br>3. Open Verification Report; verify outcome cards (`Confirmed`, `Differs`, `Unreachable`) and observed number steppers. | | | | |
| **L6** | **Status Banner & Outbox** | English, Kannada, Hindi | 1. Inspect Status Banner in online, offline, and retry states.<br>2. Open Outbox & Sync Queue.<br>3. Verify connection summary, event rows, retry buttons, and rejection explanations. | | | | |

