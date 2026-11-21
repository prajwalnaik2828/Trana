// src/lib/bannerState.test.js
// Purpose: Unit tests for bannerState precedence, clock skew thresholds, and status mappings
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import { bannerState, CLOCK_SKEW_WARN_MS } from './bannerState.js';

test('bannerState: storageFull wins over all other conditions', () => {
  const result = bannerState({
    storageFull: true,
    clockSkewMs: 500000,
    browserOnline: false,
    failedCount: 5,
    pendingCount: 10,
  });
  assert.equal(result.kind, 'storageFull');
  assert.equal(result.severity, 'critical');
  assert.equal(result.textKey, 'banner.storageFull');
});

test('bannerState: clockOff triggers in both positive and negative directions when exceeding threshold', () => {
  // Positive skew (+10 minutes = +600,000 ms > 120,000 ms)
  const pos = bannerState({ clockSkewMs: 600000, browserOnline: true });
  assert.equal(pos.kind, 'clockOff');
  assert.equal(pos.severity, 'warning');
  assert.equal(pos.vars.mins, 10);

  // Negative skew (-5 minutes = -300,000 ms)
  const neg = bannerState({ clockSkewMs: -300000, browserOnline: true });
  assert.equal(neg.kind, 'clockOff');
  assert.equal(neg.vars.mins, 5);

  // Within threshold (|skew| <= 120,000 ms) should not trigger clockOff
  const within = bannerState({ clockSkewMs: 60000, browserOnline: true });
  assert.notEqual(within.kind, 'clockOff');
});

test('bannerState: offline triggers when browser is offline even if items are pending', () => {
  const result = bannerState({
    browserOnline: false,
    pendingCount: 3,
    pendingPhotoCount: 1,
  });
  assert.equal(result.kind, 'offline');
  assert.equal(result.severity, 'warning');
  assert.equal(result.vars.count, 4);
});

test('bannerState: failing triggers when lastSyncOk is false and calculates retry seconds', () => {
  const now = 1000000;
  const retryNextAt = now + 15000; // 15 seconds ahead

  const result = bannerState(
    {
      browserOnline: true,
      lastSyncOk: false,
      retryNextAt,
    },
    now
  );

  assert.equal(result.kind, 'failing');
  assert.equal(result.severity, 'warning');
  assert.equal(result.vars.seconds, 15);
});

test('bannerState: failedItems triggers when outbox has failed events', () => {
  const result = bannerState({
    browserOnline: true,
    lastSyncOk: true,
    failedCount: 2,
    pendingCount: 0,
  });
  assert.equal(result.kind, 'failedItems');
  assert.equal(result.severity, 'warning');
  assert.equal(result.vars.count, 2);
});

test('bannerState: pending triggers when items are waiting in outbox', () => {
  const result = bannerState({
    browserOnline: true,
    lastSyncOk: true,
    pendingCount: 2,
    pendingPhotoCount: 1,
    failedCount: 0,
  });
  assert.equal(result.kind, 'pending');
  assert.equal(result.severity, 'info');
  assert.equal(result.vars.count, 3);
});

test('bannerState: allSynced triggers when everything is clean and synchronized', () => {
  const result = bannerState({
    browserOnline: true,
    lastSyncOk: true,
    pendingCount: 0,
    failedCount: 0,
    pendingPhotoCount: 0,
  });
  assert.equal(result.kind, 'allSynced');
  assert.equal(result.severity, 'ok');
});
