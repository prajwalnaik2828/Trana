// src/sync/outbox.js
// Purpose: Offline IndexedDB queue operations for events and photos
// Owner: Person B

import { db } from '../db/db.js';
import { priorityOf } from '../lib/events.js';

// DEMO ASSUMPTION (client UX only)
export const MAX_CACHED_EVENTS = 2000;

const enqueueListeners = new Set();

export function onEnqueue(callback) {
  enqueueListeners.add(callback);
  return () => enqueueListeners.delete(callback);
}

function notifyEnqueue(event, isUrgent) {
  for (const listener of enqueueListeners) {
    try {
      listener(event, isUrgent);
    } catch {
      // ignore listener errors
    }
  }
}

/**
 * Pure comparator for ordering outbox items:
 * Priority asc (0 = urgent before 1 = normal), then createdAt asc.
 */
export function outboxComparator(a, b) {
  if (a.priority !== b.priority) {
    return a.priority - b.priority;
  }
  return a.createdAt - b.createdAt;
}

/**
 * Enqueue a single event (and optional photo) in one atomic transaction.
 */
export async function enqueue(event, { photo = null } = {}) {
  if (!event || !event.id) {
    throw new Error('Cannot enqueue invalid event');
  }

  // Validate photo_ref consistency if photo is provided
  if (photo) {
    if (!event.payload || event.payload.photo_ref === undefined) {
      throw new Error('Photo provided but event payload has no photo_ref');
    }
    // Photo blob validation
    const photoId = event.payload.photo_ref;
    if (!photoId) {
      throw new Error('photo_ref cannot be empty');
    }
  }

  const priority = priorityOf(event.type);
  const now = Date.now();

  await db.transaction('rw', [db.outbox, db.eventLog, db.photos], async () => {
    // Check if event already exists in outbox; if so, ignore duplicate
    const existing = await db.outbox.get(event.id);
    if (existing) {
      return;
    }

    // 1. Add to outbox
    await db.outbox.add({
      id: event.id,
      event,
      priority,
      status: 'pending',
      attempts: 0,
      lastError: null,
      rejectedReason: null,
      createdAt: now,
    });

    // 2. Add / put to local eventLog cache
    await db.eventLog.put({
      id: event.id,
      type: event.type,
      subject: event.subject,
      seq: null,
      createdAt: now,
      ...event,
    });

    // 3. Add to photos if provided
    if (photo) {
      await db.photos.put({
        photo_id: event.payload.photo_ref,
        eventId: event.id,
        blob: photo,
        bytes: photo.size,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now,
      });
    }

    // 4. Trim oldest in eventLog beyond MAX_CACHED_EVENTS
    const count = await db.eventLog.count();
    if (count > MAX_CACHED_EVENTS) {
      const deleteCount = count - MAX_CACHED_EVENTS;
      const oldestKeys = await db.eventLog.orderBy('createdAt').limit(deleteCount).primaryKeys();
      await db.eventLog.bulkDelete(oldestKeys);
    }
  });

  notifyEnqueue(event, priority === 0);
}

/**
 * Enqueue multiple events in one transaction.
 */
export async function enqueueMany(events) {
  if (!Array.isArray(events) || events.length === 0) return;

  const now = Date.now();
  let hasUrgent = false;

  await db.transaction('rw', [db.outbox, db.eventLog], async () => {
    for (const event of events) {
      const existing = await db.outbox.get(event.id);
      if (existing) continue;

      const priority = priorityOf(event.type);
      if (priority === 0) hasUrgent = true;

      await db.outbox.add({
        id: event.id,
        event,
        priority,
        status: 'pending',
        attempts: 0,
        lastError: null,
        rejectedReason: null,
        createdAt: now,
      });

      await db.eventLog.put({
        id: event.id,
        type: event.type,
        subject: event.subject,
        seq: null,
        createdAt: now,
        ...event,
      });
    }
  });

  notifyEnqueue(events[0], hasUrgent);
}

/**
 * Pure dependency re-ordering for pending outbox rows (Decision N12):
 * If the batch contains a verification_report row, any pending task_accepted row
 * for the SAME task_id (priority normal) is moved immediately BEFORE that report.
 * Preserves all other ordering and avoids duplicates.
 *
 * @param {Array<object>} rows
 * @returns {Array<object>}
 */
export function pullForwardDependencies(rows) {
  if (!Array.isArray(rows) || rows.length <= 1) return [...(rows || [])];

  const result = [...rows];
  for (let i = 0; i < result.length; i++) {
    const row = result[i];
    if (row.event?.type === 'verification_report') {
      const taskId = row.event?.payload?.task_id;
      if (taskId) {
        // Find if there is a pending task_accepted for this taskId later in the array
        const acceptIdx = result.findIndex(
          (r, idx) =>
            idx > i &&
            r.event?.type === 'task_accepted' &&
            r.event?.payload?.task_id === taskId
        );
        if (acceptIdx !== -1) {
          const [acceptedRow] = result.splice(acceptIdx, 1);
          result.splice(i, 0, acceptedRow);
          i++;
        }
      }
    }
  }
  return result;
}

/**
 * Returns pending rows sorted by priority asc, then createdAt asc,
 * with task_accepted pulled forward before its verification_report (Decision N12).
 */
export async function nextBatch(limit = 50) {
  const pendingRows = await db.outbox
    .where('status')
    .equals('pending')
    .toArray();

  pendingRows.sort(outboxComparator);
  const reordered = pullForwardDependencies(pendingRows);
  return reordered.slice(0, limit);
}

/**
 * Reset rows in status 'sending' back to 'pending' on app restart.
 */
export async function resetSendingToPending() {
  await db.outbox
    .where('status')
    .equals('sending')
    .modify({ status: 'pending' });
}

export async function getPendingCount() {
  return db.outbox.where('status').equals('pending').count();
}

export async function getFailedCount() {
  return db.outbox.where('status').equals('failed').count();
}

export async function getPendingPhotoCount() {
  return db.photos.where('status').equals('pending').count();
}
