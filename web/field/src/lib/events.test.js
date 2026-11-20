// src/lib/events.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, priorityOf, URGENT_TYPES } from './events.js';

const mockSession = {
  user_id: 'u-vol-01',
  role: 'volunteer',
  camp_id: null,
};

test('makeEvent builds valid event envelope with required keys and no server fields', () => {
  const event = makeEvent({
    session: mockSession,
    type: 'volunteer_location',
    subject: mockSession.user_id,
    payload: {},
    now: 1700000000000,
    idGen: () => '11111111-2222-4333-8444-555555555555',
  });

  // Verify required fields
  assert.equal(event.id, '11111111-2222-4333-8444-555555555555');
  assert.equal(event.type, 'volunteer_location');
  assert.equal(event.subject, 'u-vol-01');
  assert.equal(event.source, 'volunteer');
  assert.equal(event.author_id, 'u-vol-01');
  assert.equal(event.schema_version, '1');
  assert.equal(event.severity, 'info');

  // Verify server fields are NEVER sent
  assert.equal('server_time' in event, false);
  assert.equal('seq' in event, false);

  // Verify device_time format
  const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  assert.match(event.device_time, isoPattern);
});

test('makeEvent handles location presence when fix is provided vs null', () => {
  // With usable fix
  const withFix = makeEvent({
    session: mockSession,
    type: 'volunteer_location',
    fix: { lat: 12.9716, lng: 77.5946, accuracy_m: 10 },
  });
  assert.deepEqual(withFix.location, { lat: 12.9716, lng: 77.5946, accuracy_m: 10 });

  // With null fix
  const withoutFix = makeEvent({
    session: mockSession,
    type: 'camp_status',
    fix: null,
  });
  assert.equal('location' in withoutFix, false);
});

test('priorityOf correctly identifies urgent vs normal types', () => {
  for (const t of URGENT_TYPES) {
    assert.equal(priorityOf(t), 0, `Type ${t} must have urgent priority 0`);
  }
  assert.equal(priorityOf('camp_status'), 1);
  assert.equal(priorityOf('road_status'), 1);
  assert.equal(priorityOf('volunteer_location'), 1);
});
