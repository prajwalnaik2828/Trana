// src/lib/events.js
// Purpose: Event envelope generation and prioritization
// Owner: Person B

import { newId } from './uuid.js';

export const URGENT_TYPES = ['verification_report', 'shortage_request'];

// TODO(decision) N1: default subjects for specific types; other types are chosen by the caller
export const SUBJECT_FOR = {
  task_accepted: 'task_id',
  verification_report: 'camp_id',
  volunteer_location: 'user_id',
};

/**
 * Returns 0 for urgent events, 1 for normal events.
 */
export function priorityOf(type) {
  return URGENT_TYPES.includes(type) ? 0 : 1;
}

/**
 * Pure function to construct a valid EventIn envelope.
 * Never includes server_time or seq.
 */
export function makeEvent({
  session,
  fix = null,
  type,
  subject = null,
  payload = {},
  severity = 'info',
  now = Date.now(),
  idGen = newId,
  verified_by = null,
}) {
  if (!session || !session.user_id || !session.role) {
    throw new Error('makeEvent requires an active session with user_id and role');
  }

  // Determine subject if not explicitly supplied
  let eventSubject = subject;
  if (!eventSubject && SUBJECT_FOR[type]) {
    if (SUBJECT_FOR[type] === 'user_id') {
      eventSubject = session.user_id;
    } else if (SUBJECT_FOR[type] === 'camp_id') {
      eventSubject = session.camp_id || payload?.camp_id || '';
    } else if (SUBJECT_FOR[type] === 'task_id') {
      eventSubject = payload?.task_id || '';
    }
  }

  const envelope = {
    id: idGen(),
    type,
    subject: eventSubject || '',
    payload,
    severity,
    source: session.role,
    author_id: session.user_id,
    device_time: new Date(now).toISOString(),
    schema_version: '1',
  };

  if (fix && typeof fix.lat === 'number' && typeof fix.lng === 'number') {
    envelope.location = {
      lat: fix.lat,
      lng: fix.lng,
      ...(typeof fix.accuracy_m === 'number' ? { accuracy_m: fix.accuracy_m } : {}),
    };
  }

  if (verified_by) {
    envelope.verified_by = verified_by;
  }

  return envelope;
}
