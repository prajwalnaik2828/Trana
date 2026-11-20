// src/db/db.js
// Purpose: Complete Dexie IndexedDB schema for offline store (version 1)
// Owner: Person B

import Dexie from 'dexie';

export const db = new Dexie('trana-field');

// Version 1 Complete Schema (frozen for later phases)
db.version(1).stores({
  outbox: 'id, status, priority, createdAt',
  photos: 'photo_id, eventId, status, createdAt',
  eventLog: 'id, type, subject, seq, createdAt',
  tasks: 'task_id',
  meta: 'key',
  stateCache: 'name',
});
