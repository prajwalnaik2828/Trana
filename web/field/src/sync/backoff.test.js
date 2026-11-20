// src/sync/backoff.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackoffMs,
  BACKOFF_BASE_MS,
  BACKOFF_FACTOR,
  BACKOFF_MAX_MS,
  BACKOFF_JITTER,
} from './backoff.js';

test('computeBackoffMs respects exponential growth without jitter (rand = 0.5)', () => {
  const nominal = (attempt) => computeBackoffMs(attempt, () => 0.5);

  assert.equal(nominal(1), BACKOFF_BASE_MS); // 2000
  assert.equal(nominal(2), BACKOFF_BASE_MS * BACKOFF_FACTOR); // 4000
  assert.equal(nominal(3), BACKOFF_BASE_MS * Math.pow(BACKOFF_FACTOR, 2)); // 8000
  assert.equal(nominal(4), BACKOFF_BASE_MS * Math.pow(BACKOFF_FACTOR, 3)); // 16000
});

test('computeBackoffMs caps at BACKOFF_MAX_MS', () => {
  const highAttempt = computeBackoffMs(20, () => 0.5);
  assert.equal(highAttempt, BACKOFF_MAX_MS); // 60000
});

test('computeBackoffMs enforces jitter bounds (+/- BACKOFF_JITTER)', () => {
  const attempt = 1;
  const raw = BACKOFF_BASE_MS;

  const minJitter = computeBackoffMs(attempt, () => 0); // -20%
  const maxJitter = computeBackoffMs(attempt, () => 1); // +20%

  assert.equal(minJitter, Math.round(raw * (1 - BACKOFF_JITTER))); // 1600
  assert.equal(maxJitter, Math.round(raw * (1 + BACKOFF_JITTER))); // 2400
});
