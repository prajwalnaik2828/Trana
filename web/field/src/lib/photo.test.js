// src/lib/photo.test.js
// Purpose: Unit tests for photo scaling logic
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import { planScale, PHOTO_MAX_SIDE_PX } from './photo.js';

test('planScale: landscape larger than maxSide scales down proportionally', () => {
  const result = planScale(2560, 1440, 1280);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 720);
});

test('planScale: portrait larger than maxSide scales down proportionally', () => {
  const result = planScale(1000, 2000, 1280);
  assert.equal(result.height, 1280);
  assert.equal(result.width, 640);
});

test('planScale: square larger than maxSide scales to square maxSide', () => {
  const result = planScale(2000, 2000, 1280);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 1280);
});

test('planScale: already smaller than maxSide is preserved (no upscaling)', () => {
  const result = planScale(800, 600, 1280);
  assert.equal(result.width, 800);
  assert.equal(result.height, 600);
});

test('planScale: exact maxSide is preserved', () => {
  const result = planScale(1280, 720, 1280);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 720);
});

test('planScale: invalid or zero dimensions return {0, 0}', () => {
  assert.deepEqual(planScale(0, 500), { width: 0, height: 0 });
  assert.deepEqual(planScale(500, 0), { width: 0, height: 0 });
  assert.deepEqual(planScale(-100, 200), { width: 0, height: 0 });
  assert.deepEqual(planScale(null, null), { width: 0, height: 0 });
  assert.deepEqual(planScale(800, 600, 0), { width: 0, height: 0 });
});

test('planScale: uses default PHOTO_MAX_SIDE_PX (1280) when not provided', () => {
  const result = planScale(2560, 1440);
  assert.equal(result.width, PHOTO_MAX_SIDE_PX);
  assert.equal(result.height, 720);
});
