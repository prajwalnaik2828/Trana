// src/sync/stateRefresh.test.js
// Purpose: Unit tests for state refresh logic and preserving old data on failure
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStateResponse, refreshState } from './stateRefresh.js';

test('applyStateResponse: updates entry when response is ok', () => {
  const current = null;
  const response = {
    kind: 'ok',
    status: 200,
    data: {
      as_of: '2026-11-20T10:00:00Z',
      state_version: 'v42',
      camps: [{ camp_id: 'camp-1', name: 'Camp Alpha' }],
    },
  };

  const result = applyStateResponse(current, 'camps', response);
  assert.equal(result.name, 'camps');
  assert.equal(result.as_of, '2026-11-20T10:00:00Z');
  assert.equal(result.state_version, 'v42');
  assert.deepEqual(result.data, [{ camp_id: 'camp-1', name: 'Camp Alpha' }]);
});

test('applyStateResponse: preserves old entry on failure (network or http error)', () => {
  const current = {
    name: 'roads',
    data: [{ road_id: 'road-1', status: 'open' }],
    as_of: '2026-11-20T09:00:00Z',
    state_version: 'v10',
  };

  const failHttp = { kind: 'http', status: 500, data: null };
  assert.deepEqual(applyStateResponse(current, 'roads', failHttp), current);

  const failNetwork = { kind: 'network', status: 0, data: null };
  assert.deepEqual(applyStateResponse(current, 'roads', failNetwork), current);

  const failTimeout = { kind: 'timeout', status: 0, data: null };
  assert.deepEqual(applyStateResponse(current, 'roads', failTimeout), current);
});

test('refreshState: writes updated items to mock database and skips failed ones', async () => {
  const mockCache = new Map();
  const mockDb = {
    stateCache: {
      get: async (name) => mockCache.get(name) || null,
      put: async (entry) => mockCache.set(entry.name, entry),
    },
  };

  // camps succeeds, depots fails with 500, roads succeeds
  const mockApi = async (path) => {
    if (path.includes('/camps')) {
      return {
        kind: 'ok',
        status: 200,
        data: { as_of: '2026-11-20T12:00:00Z', camps: [{ camp_id: 'c1' }] },
      };
    }
    if (path.includes('/depots')) {
      return { kind: 'http', status: 500, data: null };
    }
    if (path.includes('/roads')) {
      return {
        kind: 'ok',
        status: 200,
        data: { as_of: '2026-11-20T12:00:00Z', roads: [{ road_id: 'r1' }] },
      };
    }
    return { kind: 'network', status: 0 };
  };

  const result = await refreshState({ api: mockApi, database: mockDb });
  assert.deepEqual(result.updated.sort(), ['camps', 'roads']);
  assert.deepEqual(result.failed, ['depots']);
  assert.equal(mockCache.has('camps'), true);
  assert.equal(mockCache.has('depots'), false);
  assert.equal(mockCache.has('roads'), true);
});
