// dev-stub/server.mjs
// Purpose: Minimal simulated HTTP server for local development matching /contracts/openapi.yaml
// Owner: Person B

import http from 'node:http';

const STUB_PORT = 8010;

console.log('='.repeat(50));
console.log('TRANA DEV STUB — SIMULATED DATA');
console.log(`Stub server listening on http://localhost:${STUB_PORT}`);
console.log('='.repeat(50));

const server = http.createServer((req, res) => {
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
        // non-JSON body
      }
    }

    // GET /api/health (HealthResponse schema)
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

    // All other paths
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: 'not_found',
      message: 'stub',
    }));
  });
});

server.listen(STUB_PORT, '127.0.0.1', () => {
  console.log(`Server running at http://127.0.0.1:${STUB_PORT}`);
});
