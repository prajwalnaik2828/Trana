// src/sync/outbox.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { outboxComparator, pullForwardDependencies } from './outbox.js';

test('outboxComparator prioritizes urgent (0) before normal (1)', () => {
  const urgentLater = { priority: 0, createdAt: 2000 };
  const normalEarlier = { priority: 1, createdAt: 1000 };

  const list = [normalEarlier, urgentLater];
  list.sort(outboxComparator);

  assert.equal(list[0], urgentLater, 'Urgent event must come before normal event regardless of createdAt');
  assert.equal(list[1], normalEarlier);
});

test('outboxComparator preserves FIFO creation order within identical priority', () => {
  const urgent1 = { priority: 0, createdAt: 100 };
  const urgent2 = { priority: 0, createdAt: 200 };
  const normal1 = { priority: 1, createdAt: 300 };
  const normal2 = { priority: 1, createdAt: 400 };

  const list = [normal2, urgent2, normal1, urgent1];
  list.sort(outboxComparator);

  assert.deepEqual(list, [urgent1, urgent2, normal1, normal2]);
});

test('pullForwardDependencies: pulls task_accepted immediately before its verification_report', () => {
  const acceptT1 = { id: 'a1', event: { type: 'task_accepted', payload: { task_id: 't1' } } };
  const reportT1 = { id: 'r1', event: { type: 'verification_report', payload: { task_id: 't1' } } };
  const roadStatus = { id: 'rd1', event: { type: 'road_status', payload: { road_id: 'r-1' } } };

  // reportT1 is first (due to urgent priority), acceptT1 is later (normal priority)
  const rows = [reportT1, roadStatus, acceptT1];
  const reordered = pullForwardDependencies(rows);

  // acceptT1 must now be immediately before reportT1
  assert.deepEqual(reordered, [acceptT1, reportT1, roadStatus]);
  assert.equal(reordered.length, 3, 'No duplicate rows created');
});

test('pullForwardDependencies: does not pull unrelated task_accepted or alter already ordered tasks', () => {
  const acceptT1 = { id: 'a1', event: { type: 'task_accepted', payload: { task_id: 't1' } } };
  const reportT1 = { id: 'r1', event: { type: 'verification_report', payload: { task_id: 't1' } } };
  const acceptT2 = { id: 'a2', event: { type: 'task_accepted', payload: { task_id: 't2' } } };

  // acceptT1 is already before reportT1; acceptT2 is for unrelated task t2
  const rows = [acceptT1, reportT1, acceptT2];
  const reordered = pullForwardDependencies(rows);

  assert.deepEqual(reordered, [acceptT1, reportT1, acceptT2]);
});
