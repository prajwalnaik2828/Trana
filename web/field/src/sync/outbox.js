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
 * Returns pending rows sorted by priority asc, then createdAt asc.
 */
export async function nextBatch(limit = 50) {
  const pendingRows = await db.outbox
    .where('status')
    .equals('pending')
    .toArray();

  pendingRows.sort(outboxComparator);
  return pendingRows.slice(0, limit);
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
