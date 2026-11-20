// src/sync/syncClient.js
// Purpose: Batch sync client for /api/sync with retry, priority ordering, and photo uploads
// Owner: Person B

import { db } from '../db/db.js';
import { getSession } from '../lib/session.js';
import { getUsableFix } from '../lib/gps.js';
import { makeEvent } from '../lib/events.js';
import { nextBatch, enqueue, getPendingCount, getFailedCount, getPendingPhotoCount } from './outbox.js';
import { getBackoffState, recordBackoffFailure, resetBackoff } from './backoff.js';
import { updateStatus } from './status.js';

// DEMO ASSUMPTION (client UX only)
export const SYNC_BATCH_SIZE = 50;
// DEMO ASSUMPTION (client UX only)
export const SYNC_TIMEOUT_MS = 15000;
// DEMO ASSUMPTION (client UX only)
export const MAX_SYNC_LOOPS = 10;
// DEMO ASSUMPTION (client UX only)
export const PHOTO_UPLOAD_TIMEOUT_MS = 30000;
// DEMO ASSUMPTION (client UX only)
export const PHOTO_MAX_BYTES = 1000000;

let isSyncing = false;
let currentSyncPromise = null;

async function refreshCounts() {
  try {
    const pendingCount = await getPendingCount();
    const failedCount = await getFailedCount();
    const pendingPhotoCount = await getPendingPhotoCount();
    updateStatus({ pendingCount, failedCount, pendingPhotoCount });
  } catch {
    // ignore in case db closed
  }
}

/**
 * Execute a single sync cycle (text events first, followed by eligible photos).
 * Uses a single-flight lock so concurrent calls share one run.
 */
export function syncOnce(options = {}) {
  if (isSyncing && currentSyncPromise) {
    return currentSyncPromise;
  }
  isSyncing = true;
  updateStatus({ syncing: true });

  currentSyncPromise = runSync(options)
    .finally(() => {
      isSyncing = false;
      currentSyncPromise = null;
      updateStatus({ syncing: false });
      refreshCounts();
    });

  return currentSyncPromise;
}

async function runSync({ reason = 'manual', ignoreBackoff = false } = {}) {
  const session = getSession();
  if (!session || !session.user_id) {
    return { ok: false, reason: 'no_session' };
  }

  // 1. Check global backoff unless ignoreBackoff is true
  if (!ignoreBackoff) {
    const { retryNextAt } = await getBackoffState();
    if (Date.now() < retryNextAt) {
      updateStatus({ retryNextAt });
      return { ok: false, reason: 'backoff_active', retryNextAt };
    }
  }

  try {
    let loops = 0;
    let hasMore = true;

    while (hasMore && loops < MAX_SYNC_LOOPS) {
      loops++;

      // 2. Inject volunteer location if volunteer role, fix available, and no pending volunteer_location exists
      if (session.role === 'volunteer') {
        const fix = getUsableFix();
        if (fix) {
          const pendingLoc = await db.outbox
            .where('status')
            .equals('pending')
            .filter((r) => r.event?.type === 'volunteer_location')
            .first();

          if (!pendingLoc) {
            const locEvent = makeEvent({
              session,
              fix,
              type: 'volunteer_location',
              subject: session.user_id,
              payload: {},
              severity: 'info',
            });
            await enqueue(locEvent);
          }
        }
      }

      // 3. Fetch next batch of pending outbox events
      let batch = await nextBatch(SYNC_BATCH_SIZE);
      const cursorRow = await db.meta.get('cursor');
      const lastCursor = cursorRow?.value ?? null;

      // Check if we need to isolate single events due to earlier 422
      const isolatedRow = batch.find((r) => r.isolate);
      if (isolatedRow) {
        batch = [isolatedRow];
      }

      if (batch.length === 0 && loops > 1) {
        break;
      }

      const batchIds = batch.map((r) => r.id);
      if (batchIds.length > 0) {
        await db.outbox.where('id').anyOf(batchIds).modify({ status: 'sending' });
      }

      // 4. Send POST /api/sync
      const syncBody = {
        device_id: session.device_id,
        user_id: session.user_id,
        last_cursor: lastCursor,
        events: batch.map((r) => r.event),
      };

      const startMidpoint = Date.now();
      let res;
      let timedOut = false;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, SYNC_TIMEOUT_MS);

      try {
        const response = await fetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(syncBody),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const data = await response.json().catch(() => null);
        res = { status: response.status, data };
      } catch (err) {
        clearTimeout(timeoutId);
        res = { status: 0, error: err, timedOut };
      }

      const endMidpoint = Date.now();
      const localMidpoint = Math.round((startMidpoint + endMidpoint) / 2);

      // 5. Handle response
      if (res.status === 200 && res.data) {
        const { accepted = [], rejected = [], new_events = [], tasks = [], cursor, server_time, has_more } = res.data;

        await db.transaction('rw', [db.outbox, db.eventLog, db.tasks, db.meta], async () => {
          // A. Delete accepted rows from outbox
          if (accepted.length > 0) {
            await db.outbox.where('id').anyOf(accepted).delete();
          }

          // B. Rejected events become 'failed'
          for (const rej of rejected) {
            await db.outbox.where('id').equals(rej.id).modify({
              status: 'failed',
              rejectedReason: rej.reason || 'rejected',
              lastError: rej.detail || rej.message || 'Server rejected event',
            });
          }

          // C. Upsert new_events into eventLog by id
          for (const ev of new_events) {
            await db.eventLog.put({
              id: ev.id,
              type: ev.type,
              subject: ev.subject,
              seq: ev.seq ?? null,
              createdAt: ev.server_time ? new Date(ev.server_time).getTime() : Date.now(),
              ...ev,
            });
          }

          // D. Replace tasks table
          await db.tasks.clear();
          for (const task of tasks) {
            await db.tasks.put({
              ...task,
              as_of: server_time,
            });
          }

          // E. Save cursor, lastSyncAt, clockSkewMs
          if (cursor !== undefined && cursor !== null) {
            await db.meta.put({ key: 'cursor', value: String(cursor) });
          }
          if (server_time) {
            await db.meta.put({ key: 'lastSyncAt', value: server_time });
            const clockSkewMs = new Date(server_time).getTime() - localMidpoint;
            await db.meta.put({ key: 'clockSkewMs', value: clockSkewMs });
          }
          await db.meta.put({ key: 'lastSyncOk', value: true });
        });

        await resetBackoff();
        updateStatus({
          lastSyncAt: server_time,
          lastSyncOk: true,
          retryNextAt: 0,
        });

        hasMore = Boolean(has_more);
        if (batch.length === 0 && !hasMore) {
          break;
        }
      } else if (res.status === 422) {
        // Validation error
        if (batch.length > 1) {
          // Mark rows as pending with isolate flag so they are sent one by one next
          await db.outbox.where('id').anyOf(batchIds).modify({
            status: 'pending',
            isolate: true,
          });
        } else if (batch.length === 1) {
          const singleId = batch[0].id;
          await db.outbox.where('id').equals(singleId).modify({
            status: 'failed',
            rejectedReason: 'validation_error',
            lastError: res.data?.message || 'Schema validation error on server',
          });
        }
        await recordBackoffFailure();
        updateStatus({ lastSyncOk: false });
        break;
      } else {
        // Network failure, timeout, 5xx, or offline
        if (batchIds.length > 0) {
          await db.outbox.where('id').anyOf(batchIds).modify((row) => {
            row.status = 'pending';
            row.attempts = (row.attempts || 0) + 1;
            row.lastError = res.timedOut ? 'timeout' : 'network_error';
          });
        }
        const { retryNextAt } = await recordBackoffFailure();
        await db.meta.put({ key: 'lastSyncOk', value: false });
        updateStatus({ lastSyncOk: false, retryNextAt });
        break;
      }
    }

    // 6. Photo upload phase (after text events)
    await uploadEligiblePhotos();

    return { ok: true };
  } catch (err) {
    if (err?.name === 'QuotaExceededError') {
      updateStatus({ storageFull: true });
    }
    return { ok: false, error: err };
  }
}

/**
 * Upload photos whose parent event has already been accepted (no pending/failed outbox row).
 */
async function uploadEligiblePhotos() {
  const pendingPhotos = await db.photos.where('status').equals('pending').toArray();

  for (const photoRow of pendingPhotos) {
    // Check parent event in outbox
    const parentInQueue = await db.outbox.get(photoRow.eventId);

    if (parentInQueue) {
      if (parentInQueue.status === 'failed') {
        // Parent event rejected -> block photo
        await db.photos.where('photo_id').equals(photoRow.photo_id).modify({ status: 'blocked' });
      }
      // Still pending or sending; wait until accepted
      continue;
    }

    // Parent is accepted! Check byte size
    if (photoRow.bytes > PHOTO_MAX_BYTES) {
      await db.photos.where('photo_id').equals(photoRow.photo_id).modify({
        status: 'failed',
        lastError: 'too_large',
      });
      continue;
    }

    // Upload via PUT /api/photos/{photo_id}
    await db.photos.where('photo_id').equals(photoRow.photo_id).modify({ status: 'uploading' });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), PHOTO_UPLOAD_TIMEOUT_MS);

    try {
      const putRes = await fetch(`/api/photos/${photoRow.photo_id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'image/jpeg',
        },
        body: photoRow.blob,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (putRes.status === 204) {
        // Successfully uploaded: delete photos row
        await db.photos.delete(photoRow.photo_id);
      } else {
        await db.photos.where('photo_id').equals(photoRow.photo_id).modify((r) => {
          r.status = 'pending';
          r.attempts = (r.attempts || 0) + 1;
          r.lastError = `Server returned ${putRes.status}`;
        });
      }
    } catch (uploadErr) {
      clearTimeout(timeoutId);
      await db.photos.where('photo_id').equals(photoRow.photo_id).modify((r) => {
        r.status = 'pending';
        r.attempts = (r.attempts || 0) + 1;
        r.lastError = uploadErr?.name === 'AbortError' ? 'timeout' : 'network_error';
      });
    }
  }
}
