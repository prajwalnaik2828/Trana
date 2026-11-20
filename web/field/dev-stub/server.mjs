// dev-stub/server.mjs
// Purpose: Minimal simulated HTTP server for local development matching /contracts/openapi.yaml
// Owner: Person B

import http from 'node:http';

const STUB_PORT = 8010;

// TODO(decision): central Bengaluru placeholder until Person C shares the demo area
export const DEMO_CENTER = { lat: 12.9716, lng: 77.5946 };

const VALID_EVENT_TYPES = new Set([
  'site_registered',
  'camp_status',
  'stock_report',
  'shortage_request',
  'road_status',
  'water_level',
  'landslide_risk',
  'team_dispatch',
  'task_accepted',
  'verification_report',
  'delivery_update',
  'decision',
  'volunteer_location',
]);

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

let currentMode = 'ok'; // 'ok' | 'fail500' | 'slow' | 'drop' | 'reject422'
let eventSeqCounter = 0;
const storedEvents = []; // [{ seq, server_time, ...event }]
const storedEventIds = new Set();
const storedPhotos = new Map(); // photo_id -> Buffer

const initialNow = Date.now();
const storedTasks = new Map([
  [
    'task-demo-1',
    {
      task_id: 'task-demo-1',
      kind: 'verify_camp',
      camp_id: 'camp-a',
      camp_name: 'Camp A (SIMULATED)',
      camp_location: DEMO_CENTER,
      status: 'assigned',
      assigned_to: 'vol-01',
      reason: 'No report within the expected interval (SIMULATED)',
      created_at: new Date(initialNow - 300000).toISOString(),
      accept_by: new Date(initialNow + 600000).toISOString(),
      complete_by: new Date(initialNow + 1800000).toISOString(),
    },
  ],
  [
    'task-demo-2',
    {
      task_id: 'task-demo-2',
      kind: 'verify_camp',
      camp_id: 'camp-b',
      camp_name: 'Camp B (SIMULATED)',
      camp_location: { lat: DEMO_CENTER.lat - 0.005, lng: DEMO_CENTER.lng + 0.008 },
      status: 'assigned',
      assigned_to: 'vol-01',
      reason: 'Conflicting reports received from field (SIMULATED)',
      created_at: new Date(initialNow - 120000).toISOString(),
      accept_by: new Date(initialNow + 720000).toISOString(),
      complete_by: new Date(initialNow + 2400000).toISOString(),
    },
  ],
]);

// Join codes mapping code to simulated identity matching backend settings
const JOIN_CODES = {
  'CAMP-A1': { user_id: 'lead-a1', role: 'camp_lead', camp_id: 'camp-a', display_name: 'Camp Lead A (SIMULATED)' },
  'CAMP-B1': { user_id: 'lead-b1', role: 'camp_lead', camp_id: 'camp-b', display_name: 'Camp Lead B (SIMULATED)' },
  'CAMP-C1': { user_id: 'lead-c1', role: 'camp_lead', camp_id: 'camp-c', display_name: 'Camp Lead C (SIMULATED)' },
  'CAMP-D1': { user_id: 'lead-d1', role: 'camp_lead', camp_id: 'camp-d', display_name: 'Camp Lead D (SIMULATED)' },
  'CAMP-E1': { user_id: 'lead-e1', role: 'camp_lead', camp_id: 'camp-e', display_name: 'Camp Lead E (SIMULATED)' },
  'VOL-01': { user_id: 'vol-01', role: 'volunteer', camp_id: null, display_name: 'Volunteer 01 (SIMULATED)' },
  'VOL-02': { user_id: 'vol-02', role: 'volunteer', camp_id: null, display_name: 'Volunteer 02 (SIMULATED)' },
  'VOL-03': { user_id: 'vol-03', role: 'volunteer', camp_id: null, display_name: 'Volunteer 03 (SIMULATED)' },
  'COORD-01': { user_id: 'coord-01', role: 'coordinator', camp_id: null, display_name: 'Coordinator 01 (SIMULATED)' },
};

export async function handleStubRequest(req, res) {
  // CORS support
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const host = req.headers.host || `localhost:${STUB_PORT}`;
  const url = new URL(req.url, `http://${host}`);
  const pathname = url.pathname;

  // Stub mode control routes
  if (req.method === 'GET' && pathname.startsWith('/__stub/mode/')) {
    const newMode = pathname.replace('/__stub/mode/', '');
    currentMode = newMode;
    console.log(`[STUB] Mode changed to: ${currentMode}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mode: currentMode }));
    return;
  }

  if (req.method === 'GET' && pathname === '/__stub/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      mode: currentMode,
      eventCount: storedEvents.length,
      photoCount: storedPhotos.size,
      currentSeq: eventSeqCounter,
    }));
    return;
  }

  // Handle failure modes for /api/sync and /api/photos
  if (pathname.startsWith('/api/sync') || pathname.startsWith('/api/photos')) {
    if (currentMode === 'fail500') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal_error', message: 'Simulated 500 error' }));
      return;
    }
    if (currentMode === 'drop') {
      req.socket.destroy();
      return;
    }
    if (currentMode === 'reject422') {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'validation_error', message: 'Simulated 422 rejection', details: {} }));
      return;
    }
    if (currentMode === 'slow') {
      await new Promise((resolve) => setTimeout(resolve, 20000));
    }
  }

  // Buffer incoming body
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));

  req.on('end', () => {
    const rawBuffer = Buffer.concat(chunks);
    let parsedBody = {};
    if (rawBuffer.length > 0) {
      try {
        parsedBody = JSON.parse(rawBuffer.toString('utf8'));
      } catch {
        // May be binary (for photos)
      }
    }

    // GET /api/health
    if (req.method === 'GET' && pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        server_time: new Date().toISOString(),
        contract_version: '1.0.2',
      }));
      return;
    }

    // POST /api/join
    if (req.method === 'POST' && pathname === '/api/join') {
      const code = parsedBody.code;
      const normalizedCode = (code || '').trim().toUpperCase();

      if (JOIN_CODES[normalizedCode]) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(JOIN_CODES[normalizedCode]));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: 'invalid_code',
        message: `Invalid join code: '${code}'`,
      }));
      return;
    }

    // POST /api/sync
    if (req.method === 'POST' && pathname === '/api/sync') {
      const { device_id, user_id, last_cursor, events } = parsedBody;

      // Validate envelope
      if (!device_id || !user_id || last_cursor === undefined || !Array.isArray(events) || events.length > 200) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          error: 'validation_error',
          message: 'Invalid SyncRequest payload',
          details: { device_id: !device_id, user_id: !user_id, events: !Array.isArray(events) },
        }));
        return;
      }

      const accepted = [];
      const rejected = [];
      const nowIso = new Date().toISOString();

      for (const ev of events) {
        // Validation checks
        if (!ev.id || !ev.type || !ev.subject || !ev.payload || !ev.severity || !ev.source || !ev.author_id || !ev.device_time || !ev.schema_version) {
          rejected.push({ id: ev.id, reason: 'invalid_schema', detail: 'Missing required envelope fields' });
          continue;
        }

        if (!VALID_EVENT_TYPES.has(ev.type)) {
          rejected.push({ id: ev.id, reason: 'unknown_type', detail: `Unknown event type ${ev.type}` });
          continue;
        }

        if (ev.subject === 'unknown-subject-test') {
          rejected.push({ id: ev.id, reason: 'unknown_subject', detail: 'Subject not registered' });
          continue;
        }

        // Event accepted
        accepted.push(ev.id);

        if (!storedEventIds.has(ev.id)) {
          storedEventIds.add(ev.id);
          eventSeqCounter++;
          const stored = {
            ...ev,
            seq: eventSeqCounter,
            server_time: nowIso,
          };
          storedEvents.push(stored);

          // Update simulated task states
          if (ev.type === 'task_accepted' && ev.payload?.task_id) {
            const t = storedTasks.get(ev.payload.task_id);
            if (t && t.status === 'assigned') {
              t.status = 'accepted';
              console.log(`[STUB] Task ${t.task_id} status updated to: accepted`);
            }
          } else if (ev.type === 'verification_report' && ev.payload?.task_id) {
            const t = storedTasks.get(ev.payload.task_id);
            if (t) {
              const outcome = ev.payload?.outcome;
              t.status = outcome === 'unreachable' ? 'unreachable' : 'completed';
              console.log(`[STUB] Task ${t.task_id} status updated to: ${t.status}`);
            }
          }
        }
      }

      // Fetch new_events (events with seq > last_cursor)
      const cursorNum = parseInt(last_cursor, 10) || 0;
      const new_events = storedEvents.filter((e) => e.seq > cursorNum).slice(0, 500);

      // Tasks for volunteer users (assigned and accepted)
      let tasks = [];
      const isVolunteer = user_id.startsWith('vol-') || user_id === 'u-vol-01';
      if (isVolunteer) {
        tasks = Array.from(storedTasks.values()).filter(
          (t) => (t.assigned_to === user_id || t.assigned_to === 'vol-01') && !['completed', 'unreachable', 'expired'].includes(t.status)
        );
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        accepted,
        rejected,
        new_events,
        tasks,
        cursor: String(eventSeqCounter),
        has_more: false,
        server_time: nowIso,
      }));
      return;
    }

    // PUT /api/photos/:id
    if (req.method === 'PUT' && pathname.startsWith('/api/photos/')) {
      const photoId = pathname.replace('/api/photos/', '');
      if (!UUID_REGEX.test(photoId)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found', message: 'Invalid photo UUID format' }));
        return;
      }

      if (rawBuffer.length > 1000000) {
        console.warn(`[STUB WARN] Photo ${photoId} exceeds 1,000,000 bytes: ${rawBuffer.length} bytes`);
      }

      storedPhotos.set(photoId, rawBuffer);
      console.log(`[STUB] Photo ${photoId} stored (${rawBuffer.length} bytes)`);
      res.writeHead(204);
      res.end();
      return;
    }

    // GET /api/photos/:id
    if (req.method === 'GET' && pathname.startsWith('/api/photos/')) {
      const photoId = pathname.replace('/api/photos/', '');
      if (storedPhotos.has(photoId)) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        res.end(storedPhotos.get(photoId));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found', message: 'Photo not found' }));
      return;
    }

    // GET /api/state/camps
    if (req.method === 'GET' && pathname === '/api/state/camps') {
      const nowIso = new Date().toISOString();
      const tenMinAgo = new Date(Date.now() - 600000).toISOString();
      const twoHoursAgo = new Date(Date.now() - 7200000).toISOString();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        as_of: nowIso,
        state_version: 'v-state-1',
        camps: [
          {
            camp_id: 'camp-a1',
            name: 'Camp Alpha (SIMULATED)',
            status: 'confirmed',
            flags: [],
            headcount: 140,
            capacity: 200,
            vulnerable: { elderly: 15, children: 32, medical: 6 },
            location: { lat: DEMO_CENTER.lat + 0.005, lng: DEMO_CENTER.lng + 0.005 },
            last_report_at: tenMinAgo,
            stock: {
              water: { quantity: 420, unit: 'person_days', days_left: 3.0, as_of: tenMinAgo },
              food: { quantity: 280, unit: 'person_days', days_left: 2.0, as_of: tenMinAgo },
              medicine: { quantity: 8, unit: 'kits', days_left: null, as_of: tenMinAgo },
              blankets: { quantity: 90, unit: 'pieces', days_left: null, as_of: tenMinAgo },
            },
            requests: [
              {
                item: 'food',
                quantity: 140,
                urgency: 'high',
                medical_flag: false,
                reported_at: tenMinAgo,
              },
            ],
          },
          {
            camp_id: 'camp-b2',
            name: 'Camp Beta (SIMULATED)',
            status: 'unconfirmed',
            flags: ['provisional'],
            headcount: 85,
            capacity: 100,
            vulnerable: { elderly: 9, children: 18, medical: 2 },
            location: { lat: DEMO_CENTER.lat - 0.006, lng: DEMO_CENTER.lng - 0.004 },
            last_report_at: nowIso,
            stock: {
              water: { quantity: 170, unit: 'person_days', days_left: 2.0, as_of: nowIso },
              food: { quantity: 85, unit: 'person_days', days_left: 1.0, as_of: nowIso },
              medicine: { quantity: 3, unit: 'kits', days_left: null, as_of: nowIso },
              blankets: { quantity: 40, unit: 'pieces', days_left: null, as_of: nowIso },
            },
            requests: [],
          },
          {
            camp_id: 'camp-c3',
            name: 'Camp Gamma (SIMULATED)',
            status: 'uncertain',
            flags: ['silent'],
            headcount: 210,
            capacity: 250,
            vulnerable: { elderly: 24, children: 45, medical: 11 },
            location: { lat: DEMO_CENTER.lat + 0.008, lng: DEMO_CENTER.lng - 0.007 },
            last_report_at: twoHoursAgo,
            stock: {
              water: { quantity: 105, unit: 'person_days', days_left: 0.5, as_of: twoHoursAgo },
              food: { quantity: 210, unit: 'person_days', days_left: 1.0, as_of: twoHoursAgo },
              medicine: { quantity: 1, unit: 'kits', days_left: null, as_of: twoHoursAgo },
              blankets: { quantity: 30, unit: 'pieces', days_left: null, as_of: twoHoursAgo },
            },
            requests: [
              {
                item: 'water',
                quantity: 420,
                urgency: 'critical',
                medical_flag: true,
                reported_at: twoHoursAgo,
              },
            ],
          },
        ],
      }));
      return;
    }

    // GET /api/state/depots
    if (req.method === 'GET' && pathname === '/api/state/depots') {
      const nowIso = new Date().toISOString();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        as_of: nowIso,
        state_version: 'v-state-1',
        depots: [
          {
            depot_id: 'depot-central',
            name: 'Central Relief Depot (SIMULATED)',
            location: { lat: DEMO_CENTER.lat, lng: DEMO_CENTER.lng },
            last_report_at: nowIso,
            stock: {
              water: { quantity: 5000, unit: 'person_days', days_left: null, as_of: nowIso },
              food: { quantity: 4500, unit: 'person_days', days_left: null, as_of: nowIso },
              medicine: { quantity: 120, unit: 'kits', days_left: null, as_of: nowIso },
              blankets: { quantity: 1500, unit: 'pieces', days_left: null, as_of: nowIso },
            },
          },
        ],
      }));
      return;
    }

    // GET /api/state/roads
    if (req.method === 'GET' && pathname === '/api/state/roads') {
      const nowIso = new Date().toISOString();
      const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        as_of: nowIso,
        state_version: 'v-state-1',
        roads: [
          {
            road_id: 'road-north-main',
            status: 'open',
            band: 'clear',
            warnings: [],
            last_report_at: nowIso,
          },
          {
            road_id: 'road-river-bridge',
            status: 'blocked',
            band: 'impassable',
            warnings: ['Bridge submerged under 1.5m flow', 'Structural debris across both lanes'],
            last_report_at: oneHourAgo,
          },
          {
            road_id: 'road-depot-access',
            status: 'unknown',
            band: 'uninspected',
            warnings: ['No observer report received in last 2 hours'],
            last_report_at: null,
          },
        ],
      }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found', message: 'stub' }));
  });
}

export const server = http.createServer(handleStubRequest);

const isMainScript = typeof process !== 'undefined' && process.argv[1] && (
  process.argv[1].endsWith('server.mjs') ||
  process.argv[1].endsWith('server.js')
);

if (isMainScript) {
  console.log('='.repeat(50));
  console.log('TRANA DEV STUB — SIMULATED DATA');
  console.log(`Stub server listening on http://127.0.0.1:${STUB_PORT}`);
  console.log('='.repeat(50));
  server.listen(STUB_PORT, '127.0.0.1', () => {
    console.log(`Server running at http://127.0.0.1:${STUB_PORT}`);
  });
}

export default server;
