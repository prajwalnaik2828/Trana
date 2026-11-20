// src/sync/stateRefresh.js
// Purpose: Fetch and cache server snapshots of camps, depots, and roads with fail-safe preservation of old state
// Owner: Person B

import { getJson } from '../lib/api.js';
import { db } from '../db/db.js';

// DEMO ASSUMPTION (client UX only)
export const STATE_TIMEOUT_MS = 10000;
// DEMO ASSUMPTION (client UX only)
export const STATE_REFRESH_MS = 60000;

/**
 * Pure helper function to apply a state endpoint response to an existing state entry.
 * Keeps old data on failure.
 *
 * @param {object|null} currentEntry - existing entry in cache
 * @param {'camps'|'depots'|'roads'} name
 * @param {object} response - { kind, status, data }
 * @returns {object|null} - new entry or currentEntry if failed
 */
export function applyStateResponse(currentEntry, name, response) {
  if (!response || response.kind !== 'ok' || !response.data) {
    return currentEntry;
  }

  const payload = response.data;
  let items = [];
  if (name === 'camps' && Array.isArray(payload.camps)) {
    items = payload.camps;
  } else if (name === 'depots' && Array.isArray(payload.depots)) {
    items = payload.depots;
  } else if (name === 'roads' && Array.isArray(payload.roads)) {
    items = payload.roads;
  }

  return {
    name,
    data: items,
    as_of: payload.as_of || new Date().toISOString(),
    state_version: payload.state_version ? String(payload.state_version) : '1',
  };
}

/**
 * Refreshes /api/state/camps, /api/state/depots, /api/state/roads.
 * Puts successful responses into db.stateCache; keeps old row on failure.
 *
 * @param {object} options
 * @param {number} [options.timeoutMs]
 * @param {Function} [options.api]
 * @param {object} [options.database]
 * @returns {Promise<{ updated: string[], failed: string[] }>}
 */
export async function refreshState({
  timeoutMs = STATE_TIMEOUT_MS,
  api = getJson,
  database = db,
} = {}) {
  const endpoints = [
    { name: 'camps', path: '/api/state/camps' },
    { name: 'depots', path: '/api/state/depots' },
    { name: 'roads', path: '/api/state/roads' },
  ];

  const updated = [];
  const failed = [];

  for (const { name, path } of endpoints) {
    try {
      const res = await api(path, { timeoutMs });
      if (res.kind === 'ok' && res.data) {
        const existing = await database.stateCache.get(name);
        const newEntry = applyStateResponse(existing, name, res);
        if (newEntry) {
          await database.stateCache.put(newEntry);
          updated.push(name);
        } else {
          failed.push(name);
        }
      } else {
        // Failed fetch: keep old row untouched
        failed.push(name);
      }
    } catch {
      failed.push(name);
    }
  }

  return { updated, failed };
}
