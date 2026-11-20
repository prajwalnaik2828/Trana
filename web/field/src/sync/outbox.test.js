// src/sync/outbox.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { outboxComparator } from './outbox.js';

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
