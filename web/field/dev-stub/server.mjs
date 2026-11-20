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

console.log('='.repeat(50));
console.log('TRANA DEV STUB — SIMULATED DATA');
console.log(`Stub server listening on http://127.0.0.1:${STUB_PORT}`);
console.log('='.repeat(50));

const server = http.createServer(async (req, res) => {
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

      // TODO(decision): fixture values only
      if (code === 'CAMP-A1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'u-camp-a1',
          role: 'camp_lead',
          camp_id: 'camp-a1',
          display_name: 'Camp A1 lead (SIMULATED)',
        }));
        return;
      }

      // TODO(decision): fixture values only
      if (code === 'VOL-01') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'u-vol-01',
          role: 'volunteer',
          camp_id: null,
          display_name: 'Volunteer 01 (SIMULATED)',
        }));
        return;
      }

      if (code === 'COORD-01') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'coord-01',
          role: 'coordinator',
          camp_id: null,
          display_name: 'Coordinator (SIMULATED)',
        }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: 'invalid_code',
        message: 'Unknown code',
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
        }
      }

      // Fetch new_events (events with seq > last_cursor)
      const cursorNum = parseInt(last_cursor, 10) || 0;
      const new_events = storedEvents.filter((e) => e.seq > cursorNum).slice(0, 500);

      // Tasks for volunteer u-vol-01
      let tasks = [];
      if (user_id === 'u-vol-01') {
        const nowMs = Date.now();
        tasks = [
          {
            task_id: 'task-demo-1',
            kind: 'verify_camp',
            camp_id: 'camp-demo-1',
            camp_name: 'Demo Camp 1 (SIMULATED)',
            camp_location: DEMO_CENTER,
            status: 'assigned',
            assigned_to: 'u-vol-01',
            reason: 'No report within the expected interval (SIMULATED)',
            created_at: new Date(nowMs - 300000).toISOString(),
            accept_by: new Date(nowMs + 600000).toISOString(),
            complete_by: new Date(nowMs + 1800000).toISOString(),
          },
        ];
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

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found', message: 'stub' }));
  });
});

server.listen(STUB_PORT, '127.0.0.1', () => {
  console.log(`Server running at http://127.0.0.1:${STUB_PORT}`);
});
