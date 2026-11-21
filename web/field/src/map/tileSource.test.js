// src/map/tileSource.test.js
// Purpose: Unit tests for sliceArrayBuffer and CachedFileSource
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import { sliceArrayBuffer, CachedFileSource } from './tileSource.js';

test('sliceArrayBuffer: slices middle range correctly', () => {
  const bytes = new Uint8Array([10, 20, 30, 40, 50, 60]);
  const sliced = sliceArrayBuffer(bytes.buffer, 2, 3);
  const result = new Uint8Array(sliced);
  assert.deepEqual(Array.from(result), [30, 40, 50]);
});

test('sliceArrayBuffer: slices start and end ranges correctly', () => {
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  const startSlice = new Uint8Array(sliceArrayBuffer(bytes.buffer, 0, 2));
  assert.deepEqual(Array.from(startSlice), [1, 2]);

  const endSlice = new Uint8Array(sliceArrayBuffer(bytes.buffer, 3, 2));
  assert.deepEqual(Array.from(endSlice), [4, 5]);
});

test('sliceArrayBuffer: clamps length when extending beyond buffer bounds', () => {
  const bytes = new Uint8Array([10, 20, 30]);
  const sliced = new Uint8Array(sliceArrayBuffer(bytes.buffer, 1, 100));
  assert.deepEqual(Array.from(sliced), [20, 30]);
});

test('sliceArrayBuffer: handles out-of-range offset, negative offset, and zero length', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  // Offset >= byteLength
  assert.equal(sliceArrayBuffer(bytes.buffer, 10, 2).byteLength, 0);

  // Negative offset treated as 0
  const negOffset = new Uint8Array(sliceArrayBuffer(bytes.buffer, -5, 2));
  assert.deepEqual(Array.from(negOffset), [1, 2]);

  // Zero or negative length
  assert.equal(sliceArrayBuffer(bytes.buffer, 1, 0).byteLength, 0);
  assert.equal(sliceArrayBuffer(bytes.buffer, 1, -2).byteLength, 0);

  // Null or empty buffer
  assert.equal(sliceArrayBuffer(null, 0, 2).byteLength, 0);
  assert.equal(sliceArrayBuffer(new ArrayBuffer(0), 0, 2).byteLength, 0);
});

test('CachedFileSource: implements Source interface getKey() and getBytes()', async () => {
  const raw = new Uint8Array([100, 101, 102, 103, 104]);
  const source = new CachedFileSource('test-key', raw.buffer);

  assert.equal(source.getKey(), 'test-key');

  const resp = await source.getBytes(1, 3);
  assert.ok(resp.data instanceof ArrayBuffer);
  assert.deepEqual(Array.from(new Uint8Array(resp.data)), [101, 102, 103]);
});
