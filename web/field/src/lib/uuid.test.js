// src/lib/uuid.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { newId } from './uuid.js';

test('newId produces RFC4122 v4 UUID matching the required pattern', () => {
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  for (let i = 0; i < 50; i++) {
    const id = newId();
    assert.match(id, pattern, `UUID "${id}" must match RFC4122 v4 pattern`);
  }
});

test('newId generates unique IDs across 1000 invocations', () => {
  const count = 1000;
  const set = new Set();
  for (let i = 0; i < count; i++) {
    set.add(newId());
  }
  assert.equal(set.size, count, 'All 1000 generated UUIDs must be distinct');
});
