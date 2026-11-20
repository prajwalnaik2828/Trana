// src/lib/tasks.test.js
// Purpose: Unit tests for task resolution, event generation, and validation
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  effectiveTaskState,
  validateVerification,
  buildAcceptEvent,
  buildVerificationEvent,
  remainingMs,
  formatDeadlineText,
} from './tasks.js';

const mockSession = {
  user_id: 'usr-vol-01',
  role: 'volunteer',
  display_name: 'Volunteer Alice',
};

const mockTask = {
  task_id: 'task-100',
  camp_id: 'camp-alpha',
  camp_name: 'Camp Alpha',
  status: 'assigned',
  accept_by: '2026-11-20T10:30:00Z',
  complete_by: '2026-11-20T11:00:00Z',
};

test('effectiveTaskState: server terminal states (completed, unreachable, expired) win', () => {
  const localEvents = [
    { type: 'task_accepted', payload: { task_id: 'task-100' } },
    { type: 'verification_report', payload: { task_id: 'task-100' } },
  ];

  assert.equal(effectiveTaskState({ ...mockTask, status: 'completed' }, localEvents), 'completed');
  assert.equal(effectiveTaskState({ ...mockTask, status: 'unreachable' }, localEvents), 'unreachable');
  assert.equal(effectiveTaskState({ ...mockTask, status: 'expired' }, localEvents), 'expired');
});

test('effectiveTaskState: local verification_report resolves to "reported"', () => {
  const localEvents = [
    { type: 'task_accepted', payload: { task_id: 'task-100' } },
    { type: 'verification_report', payload: { task_id: 'task-100' } },
  ];
  assert.equal(effectiveTaskState(mockTask, localEvents), 'reported');
});

test('effectiveTaskState: local task_accepted resolves to "accepted"', () => {
  const localEvents = [{ type: 'task_accepted', payload: { task_id: 'task-100' } }];
  assert.equal(effectiveTaskState(mockTask, localEvents), 'accepted');
});

test('effectiveTaskState: falls back to server status when no local events match', () => {
  const localEvents = [{ type: 'task_accepted', payload: { task_id: 'unrelated-task' } }];
  assert.equal(effectiveTaskState(mockTask, localEvents), 'assigned');
});

test('validateVerification: validates outcomes and rules correctly', () => {
  // Invalid outcome
  assert.equal(validateVerification({ outcome: 'unknown' }).valid, false);

  // Confirmed and unreachable do not need observed
  assert.equal(validateVerification({ outcome: 'confirmed' }).valid, true);
  assert.equal(validateVerification({ outcome: 'unreachable' }).valid, true);

  // Differs requires at least one observed value
  assert.equal(validateVerification({ outcome: 'differs' }).valid, false);
  assert.equal(validateVerification({ outcome: 'differs', observed: {} }).valid, false);

  // Differs with valid observed headcount
  assert.equal(
    validateVerification({ outcome: 'differs', observed: { headcount: 150 } }).valid,
    true
  );

  // Differs with negative or non-integer headcount
  assert.equal(
    validateVerification({ outcome: 'differs', observed: { headcount: -10 } }).valid,
    false
  );
  assert.equal(
    validateVerification({ outcome: 'differs', observed: { headcount: 12.5 } }).valid,
    false
  );

  // Note length boundary
  const longNote = 'a'.repeat(281);
  assert.equal(validateVerification({ outcome: 'confirmed', note: longNote }).valid, false);
  assert.equal(validateVerification({ outcome: 'confirmed', note: 'All good' }).valid, true);
});

test('buildAcceptEvent: creates valid task_accepted envelope', () => {
  const event = buildAcceptEvent({
    session: mockSession,
    task: mockTask,
    now: 1700000000000,
    idGen: () => 'fixed-uuid',
  });

  assert.equal(event.type, 'task_accepted');
  assert.equal(event.subject, 'camp-alpha');
  assert.equal(event.payload.task_id, 'task-100');
  assert.equal(event.severity, 'info');
  assert.equal(event.source, 'volunteer');
  assert.equal(event.author_id, 'usr-vol-01');
  assert.equal(event.server_time, undefined);
  assert.equal(event.seq, undefined);
});

test('buildVerificationEvent: confirmed and unreachable drop observed, sets severity', () => {
  const confirmedEv = buildVerificationEvent({
    session: mockSession,
    task: mockTask,
    form: { outcome: 'confirmed', observed: { headcount: 99 } },
    idGen: () => 'id-1',
  });
  assert.equal(confirmedEv.type, 'verification_report');
  assert.equal(confirmedEv.severity, 'info');
  assert.equal(confirmedEv.payload.observed, undefined, 'confirmed MUST drop observed values');
  assert.equal(confirmedEv.verified_by, undefined, 'verified_by MUST NOT be set (N11)');

  const unreachableEv = buildVerificationEvent({
    session: mockSession,
    task: mockTask,
    form: { outcome: 'unreachable', note: 'Road completely washed out' },
    idGen: () => 'id-2',
  });
  assert.equal(unreachableEv.severity, 'warning');
  assert.equal(unreachableEv.payload.note, 'Road washed out' ? 'Road completely washed out' : '');
  assert.equal(unreachableEv.payload.observed, undefined);
});

test('buildVerificationEvent: differs includes observed and photo_ref', () => {
  const differsEv = buildVerificationEvent({
    session: mockSession,
    task: mockTask,
    form: {
      outcome: 'differs',
      observed: {
        headcount: 120,
        vulnerable_counts: { elderly: 10, children: 20 },
        stock: { water: 300 },
      },
      photo_tags: ['camp_damaged', 'supplies_low'],
      note: 'Found extra tents on north side',
    },
    photoId: 'photo-uuid-999',
    idGen: () => 'id-3',
  });

  assert.equal(differsEv.severity, 'warning');
  assert.equal(differsEv.payload.photo_ref, 'photo-uuid-999');
  assert.deepEqual(differsEv.payload.photo_tags, ['camp_damaged', 'supplies_low']);
  assert.equal(differsEv.payload.observed.headcount, 120);
  assert.deepEqual(differsEv.payload.observed.vulnerable_counts, { elderly: 10, children: 20 });
  assert.deepEqual(differsEv.payload.observed.stock, { water: 300 });
});

test('remainingMs and formatDeadlineText: calculates time remaining and applies skew', () => {
  const now = new Date('2026-11-20T10:00:00Z').getTime();
  const deadline = '2026-11-20T10:20:00Z'; // 20 minutes ahead

  assert.equal(remainingMs(deadline, { now, skewMs: 0 }), 20 * 60 * 1000);

  // With 5 minutes positive skew (effective now is 10:05), remaining is 15 min
  assert.equal(remainingMs(deadline, { now, skewMs: 5 * 60 * 1000 }), 15 * 60 * 1000);

  // Past deadline
  const pastDeadline = '2026-11-20T09:50:00Z';
  assert.ok(remainingMs(pastDeadline, { now }) < 0);
  assert.ok(formatDeadlineText(pastDeadline, { now }).includes('deadline passed'));
});
