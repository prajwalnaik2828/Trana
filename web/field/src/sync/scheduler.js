// src/sync/scheduler.js
// Purpose: Trigger periodic, visibility, online, and enqueue-driven syncs
// Owner: Person B

import { syncOnce } from './syncClient.js';
import { onEnqueue, getPendingCount, resetSendingToPending } from './outbox.js';
import { updateStatus } from './status.js';
import { db } from '../db/db.js';

// DEMO ASSUMPTION (client UX only)
export const SYNC_INTERVAL_MS = 30000;
// DEMO ASSUMPTION (client UX only)
export const ENQUEUE_SYNC_DELAY_MS = 500;

let intervalId = null;
let enqueueTimer = null;
let unsubscribeEnqueue = null;
let isStarted = false;

function handleOnline() {
  updateStatus({ browserOnline: true });
  syncOnce({ reason: 'online_event', ignoreBackoff: true });
}

function handleOffline() {
  updateStatus({ browserOnline: false });
}

function handleVisibility() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    syncOnce({ reason: 'visibility_visible' });
  }
}

/**
 * Starts background sync triggers.
 */
export async function startScheduler() {
  if (isStarted) return;
  isStarted = true;

  // Reset any orphaned 'sending' items to 'pending' from previous app run
  await resetSendingToPending();

  // App start sync check: if never synced or outbox is non-empty
  const lastSyncRow = await db.meta.get('lastSyncAt');
  const pending = await getPendingCount();
  if (!lastSyncRow || pending > 0) {
    syncOnce({ reason: 'app_start' });
  }

  // Window network events
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }

  // Document visibility
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  // Periodic interval while visible
  intervalId = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      syncOnce({ reason: 'periodic_interval' });
    }
  }, SYNC_INTERVAL_MS);

  // Triggered on enqueue: 0ms if urgent, otherwise ENQUEUE_SYNC_DELAY_MS
  unsubscribeEnqueue = onEnqueue((_event, isUrgent) => {
    if (enqueueTimer) clearTimeout(enqueueTimer);
    const delay = isUrgent ? 0 : ENQUEUE_SYNC_DELAY_MS;
    enqueueTimer = setTimeout(() => {
      syncOnce({ reason: isUrgent ? 'urgent_enqueue' : 'normal_enqueue' });
    }, delay);
  });
}

/**
 * Stops background sync triggers and cleans up listeners.
 */
export function stopScheduler() {
  if (!isStarted) return;
  isStarted = false;

  if (intervalId) clearInterval(intervalId);
  if (enqueueTimer) clearTimeout(enqueueTimer);
  if (unsubscribeEnqueue) unsubscribeEnqueue();

  if (typeof window !== 'undefined') {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  }

  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibility);
  }
}
