// src/sync/backoff.js
// Purpose: Exponential backoff with jitter and global retry state
// Owner: Person B

import { db } from '../db/db.js';

// DEMO ASSUMPTION (client UX only)
export const BACKOFF_BASE_MS = 2000;
// DEMO ASSUMPTION (client UX only)
export const BACKOFF_FACTOR = 2;
// DEMO ASSUMPTION (client UX only)
export const BACKOFF_MAX_MS = 60000;
// DEMO ASSUMPTION (client UX only)
export const BACKOFF_JITTER = 0.2;

/**
 * Computes backoff duration in milliseconds with +/- BACKOFF_JITTER.
 * attempt 1 = first failure (BASE_MS).
 */
export function computeBackoffMs(attempt, rand = Math.random) {
  if (attempt <= 0) return 0;
  const raw = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * Math.pow(BACKOFF_FACTOR, attempt - 1));
  const jitterMultiplier = 1 + (rand() * 2 - 1) * BACKOFF_JITTER;
  return Math.round(raw * jitterMultiplier);
}

/**
 * Read global backoff state from Dexie meta table.
 */
export async function getBackoffState() {
  const attemptsRow = await db.meta.get('retryAttempts');
  const nextAtRow = await db.meta.get('retryNextAt');
  return {
    retryAttempts: attemptsRow?.value || 0,
    retryNextAt: nextAtRow?.value || 0,
  };
}

/**
 * Increment global failure attempt, compute next retry timestamp, and store in meta.
 */
export async function recordBackoffFailure(rand = Math.random) {
  const current = await getBackoffState();
  const nextAttempts = current.retryAttempts + 1;
  const backoffMs = computeBackoffMs(nextAttempts, rand);
  const retryNextAt = Date.now() + backoffMs;

  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: 'retryAttempts', value: nextAttempts });
    await db.meta.put({ key: 'retryNextAt', value: retryNextAt });
  });

  return { nextAttempts, retryNextAt, backoffMs };
}

/**
 * Reset global backoff after any sync success.
 */
export async function resetBackoff() {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: 'retryAttempts', value: 0 });
    await db.meta.put({ key: 'retryNextAt', value: 0 });
  });
}
