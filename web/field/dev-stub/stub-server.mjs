// dev-stub/stub-server.mjs
// Purpose: Development HTTP stub server matching /contracts/openapi.yaml
// Owner: Person B

import http from 'node:http';

const PORT = 8010;

console.log('='.repeat(50));
console.log('TRANA DEV STUB: SIMULATED DATA');
console.log(`Stub server listening on http://localhost:${PORT}`);
console.log('='.repeat(50));

const server = http.createServer((req, res) => {
  // CORS support for development
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const host = req.headers.host || `localhost:${PORT}`;
  const url = new URL(req.url, `http://${host}`);
  const pathname = url.pathname;

  let body = '';
  req.on('data', chunk => {
    body += chunk;
  });

  req.on('end', () => {
    let parsedBody = {};
    if (body) {
      try {
        parsedBody = JSON.parse(body);
      } catch {
        // Body may be binary or non-JSON for photos
      }
    }

    // POST /api/join
    if (req.method === 'POST' && pathname === '/api/join') {
      const code = parsedBody.code;
      if (code === 'CAMP-A1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'lead-a1',
          role: 'camp_lead',
          camp_id: 'camp-a',
          display_name: 'Camp A lead (SIMULATED)',
        }));
      } else if (code === 'VOL-01') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'vol-01',
          role: 'volunteer',
          camp_id: null,
          display_name: 'Volunteer 01 (SIMULATED)',
        }));
      } else if (code === 'COORD-01') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          user_id: 'coord-01',
          role: 'coordinator',
          camp_id: null,
          display_name: 'Coordinator (SIMULATED)',
        }));
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          error: 'invalid_code',
          message: 'Unknown code',
        }));
      }
      return;
    }

    // POST /api/sync
    if (req.method === 'POST' && pathname === '/api/sync') {
      const events = Array.isArray(parsedBody.events) ? parsedBody.events : [];
      const acceptedIds = events.map(e => e.id).filter(Boolean);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        accepted: acceptedIds,
        rejected: [],
        new_events: [],
        tasks: [],
        cursor: '0',
        has_more: false,
        server_time: new Date().toISOString(),
      }));
      return;
    }

    // GET /api/tasks
    if (req.method === 'GET' && pathname === '/api/tasks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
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

    // PUT /api/photos/{id}
    if (req.method === 'PUT' && pathname.startsWith('/api/photos/')) {
      res.writeHead(204);
      res.end();
      return;
    }

    // Fallback 404
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: 'not_found',
      message: 'stub',
    }));
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Server is running on http://127.0.0.1:${PORT}`);
});
