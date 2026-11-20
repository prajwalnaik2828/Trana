// src/lib/code.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCode, isPlausibleCode } from './code.js';

test('normalizeCode trims, converts to uppercase, and collapses internal spaces', () => {
  assert.equal(normalizeCode('  camp-a1  '), 'CAMP-A1');
  assert.equal(normalizeCode('vol-01'), 'VOL-01');
  assert.equal(normalizeCode('  camp   lead   1  '), 'CAMP LEAD 1');
  assert.equal(normalizeCode('already-UPPER'), 'ALREADY-UPPER');
});

test('normalizeCode handles edge cases (empty, non-string, whitespace-only)', () => {
  assert.equal(normalizeCode(''), '');
  assert.equal(normalizeCode('   '), '');
  assert.equal(normalizeCode(null), '');
  assert.equal(normalizeCode(undefined), '');
});

test('isPlausibleCode validates plausibility (non-empty and length <= 32)', () => {
  assert.equal(isPlausibleCode('CAMP-A1'), true);
  assert.equal(isPlausibleCode('  vol-01  '), true);
  assert.equal(isPlausibleCode('A'.repeat(32)), true);

  // Invalid: empty or whitespace
  assert.equal(isPlausibleCode(''), false);
  assert.equal(isPlausibleCode('    '), false);
  assert.equal(isPlausibleCode(null), false);

  // Invalid: length > 32
  assert.equal(isPlausibleCode('A'.repeat(33)), false);
  assert.equal(isPlausibleCode('   ' + 'B'.repeat(33) + '   '), false);
});
