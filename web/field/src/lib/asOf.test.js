// src/lib/asOf.test.js
// Purpose: Unit tests for formatAsOf logic
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAsOf, AS_OF_STALE_MS } from './asOf.js';

test('formatAsOf: handles null, undefined, or invalid iso string', () => {
  assert.deepEqual(formatAsOf(null), { clock: null, ageText: 'no report yet', stale: false });
  assert.deepEqual(formatAsOf(undefined), { clock: null, ageText: 'no report yet', stale: false });
  assert.deepEqual(formatAsOf('invalid-date'), { clock: null, ageText: 'no report yet', stale: false });
});

test('formatAsOf: returns "just now" for age under 1 minute', () => {
  const now = new Date('2026-11-20T10:00:30Z').getTime();
  const iso = new Date('2026-11-20T10:00:00Z').toISOString();
  const res = formatAsOf(iso, { now });
  assert.equal(res.ageText, 'just now');
  assert.equal(res.stale, false);
});

test('formatAsOf: returns "N min ago" for age in minutes', () => {
  const now = new Date('2026-11-20T10:07:00Z').getTime();
  const iso = new Date('2026-11-20T10:00:00Z').toISOString();
  const res = formatAsOf(iso, { now });
  assert.equal(res.ageText, '7 min ago');
  assert.equal(res.stale, false); // 7 min < 10 min (AS_OF_STALE_MS)
});

test('formatAsOf: correctly flags stale when age >= AS_OF_STALE_MS (10 min)', () => {
  const now = new Date('2026-11-20T10:11:00Z').getTime();
  const iso = new Date('2026-11-20T10:00:00Z').toISOString();
  const res = formatAsOf(iso, { now });
  assert.equal(res.ageText, '11 min ago');
  assert.equal(res.stale, true);
});

test('formatAsOf: returns "N h ago" for age over 1 hour', () => {
  const now = new Date('2026-11-20T13:30:00Z').getTime();
  const iso = new Date('2026-11-20T10:00:00Z').toISOString();
  const res = formatAsOf(iso, { now });
  assert.equal(res.ageText, '3 h ago');
  assert.equal(res.stale, true);
});

test('formatAsOf: applies skewMs to effective now', () => {
  // Report is at 10:00:00. Now is 10:04:00, but clockSkewMs is +7 minutes (+420,000ms), making effective now 10:11:00.
  const now = new Date('2026-11-20T10:04:00Z').getTime();
  const iso = new Date('2026-11-20T10:00:00Z').toISOString();
  const res = formatAsOf(iso, { now, skewMs: 7 * 60 * 1000 });
  assert.equal(res.ageText, '11 min ago');
  assert.equal(res.stale, true);
});

test('formatAsOf: clock matches local HH:MM of the iso timestamp', () => {
  const date = new Date(2026, 10, 20, 14, 25);
  const iso = date.toISOString();
  const res = formatAsOf(iso, { now: date.getTime() });
  assert.equal(res.clock, '14:25');
});
