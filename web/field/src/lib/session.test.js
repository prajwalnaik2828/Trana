// src/lib/session.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSession, saveSession, clearSession, getDeviceId } from './session.js';

// Setup mock window.localStorage if running in Node environment
if (typeof window === 'undefined') {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => store.get(k) || null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
  };
}

test('session functions handle save, get, and clear', () => {
  clearSession();
  assert.equal(getSession(), null);

  const testSession = {
    user_id: 'u-vol-01',
    role: 'volunteer',
    camp_id: null,
    display_name: 'Volunteer 01 (SIMULATED)',
  };

  saveSession(testSession);
  const loaded = getSession();
  assert.equal(loaded.user_id, 'u-vol-01');
  assert.equal(loaded.role, 'volunteer');
  assert.equal(loaded.camp_id, null);
  assert.equal(loaded.display_name, 'Volunteer 01 (SIMULATED)');
  assert.ok(loaded.device_id);
  assert.ok(loaded.joined_at);

  clearSession();
  assert.equal(getSession(), null);
});

test('getDeviceId returns stable device ID and generates valid UUID', () => {
  const id1 = getDeviceId();
  const id2 = getDeviceId();
  assert.equal(id1, id2, 'getDeviceId must return stable ID across invocations');
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(id1, pattern);
});
