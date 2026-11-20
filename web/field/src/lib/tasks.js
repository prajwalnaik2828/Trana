// src/lib/tasks.js
// Purpose: Pure task state resolution, event construction, and verification validation
// Owner: Person B

import { makeEvent } from './events.js';
import { PHOTO_TAGS } from './observation.js';

/**
 * Resolves the effective task status taking into account local outbox/eventLog actions.
 * Precedence:
 * 1. Server completed, unreachable, or expired wins.
 * 2. Local verification_report for this task_id -> 'reported'.
 * 3. Local task_accepted for this task_id -> 'accepted'.
 * 4. Otherwise, server task status.
 *
 * @param {object} task - { task_id, status, ... }
 * @param {Array<object>} localEvents - events from local eventLog / outbox
 * @returns {'assigned'|'accepted'|'reported'|'completed'|'unreachable'|'expired'|'unassigned'}
 */
export function effectiveTaskState(task, localEvents = []) {
  if (!task || !task.task_id) return 'unassigned';

  const serverStatus = task.status || 'unassigned';

  // 1. Server terminal states win
  if (['completed', 'unreachable', 'expired'].includes(serverStatus)) {
    return serverStatus;
  }

  // 2. Check local events for verification_report on this task
  const hasReport = localEvents.some(
    (e) => e.type === 'verification_report' && e.payload?.task_id === task.task_id
  );
  if (hasReport) {
    return 'reported';
  }

  // 3. Check local events for task_accepted on this task
  const hasAccept = localEvents.some(
    (e) => e.type === 'task_accepted' && e.payload?.task_id === task.task_id
  );
  if (hasAccept) {
    return 'accepted';
  }

  // 4. Default to server status
  return serverStatus;
}

/**
 * Validates a verification form input.
 * - outcome required ('confirmed'|'differs'|'unreachable')
 * - 'differs' requires at least one observed value (headcount, vulnerable counts, or stock)
 * - observed values must be non-negative
 * - headcount and vulnerable counts must be whole integers
 * - note <= 280 characters
 *
 * @param {object} form
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateVerification(form = {}) {
  const errors = [];
  const validOutcomes = ['confirmed', 'differs', 'unreachable'];

  if (!form.outcome || !validOutcomes.includes(form.outcome)) {
    errors.push('outcome_required');
  }

  if (form.note && typeof form.note === 'string' && form.note.length > 280) {
    errors.push('note_too_long');
  }

  if (form.outcome === 'differs') {
    const obs = form.observed || {};
    let hasAtLeastOne = false;

    // Check headcount
    if (obs.headcount !== null && obs.headcount !== undefined) {
      if (typeof obs.headcount !== 'number' || !Number.isInteger(obs.headcount) || obs.headcount < 0) {
        errors.push('headcount_invalid');
      } else {
        hasAtLeastOne = true;
      }
    }

    // Check vulnerable counts
    if (obs.vulnerable_counts) {
      const vc = obs.vulnerable_counts;
      for (const key of ['elderly', 'children', 'medical']) {
        if (vc[key] !== null && vc[key] !== undefined) {
          if (typeof vc[key] !== 'number' || !Number.isInteger(vc[key]) || vc[key] < 0) {
            errors.push(`${key}_invalid`);
          } else {
            hasAtLeastOne = true;
          }
        }
      }
    }

    // Check stock
    if (obs.stock) {
      const st = obs.stock;
      for (const key of ['water', 'food', 'medicine', 'blankets']) {
        if (st[key] !== null && st[key] !== undefined) {
          if (typeof st[key] !== 'number' || Number.isNaN(st[key]) || st[key] < 0) {
            errors.push(`stock_${key}_invalid`);
          } else {
            hasAtLeastOne = true;
          }
        }
      }
    }

    if (!hasAtLeastOne) {
      errors.push('observed_values_required');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Builds a task_accepted event envelope.
 * Subject = task.camp_id (SUBJECT_FOR[type] per OpenAPI / Decision 22).
 */
export function buildAcceptEvent({
  session,
  fix = null,
  task,
  now = Date.now(),
  idGen,
}) {
  if (!task || !task.task_id || !task.camp_id) {
    throw new Error('Task must have task_id and camp_id');
  }

  return makeEvent({
    session,
    fix,
    type: 'task_accepted',
    subject: task.camp_id,
    payload: {
      task_id: task.task_id,
    },
    severity: 'info',
    now,
    idGen,
  });
}

/**
 * Builds a verification_report event envelope.
 * - Subject = task.camp_id
 * - Observed values included ONLY for outcome 'differs', with empty objects omitted
 * - photo_tags included only if non-empty and unique
 * - photo_ref only with photoId
 * - note only if non-empty
 * - Severity: 'differs' and 'unreachable' -> 'warning', 'confirmed' -> 'info'
 * - Does NOT set verified_by (Decision N11)
 * - Never includes server_time or seq
 */
export function buildVerificationEvent({
  session,
  fix = null,
  task,
  form,
  photoId = null,
  now = Date.now(),
  idGen,
}) {
  if (!task || !task.task_id || !task.camp_id) {
    throw new Error('Task must have task_id and camp_id');
  }

  const validation = validateVerification(form);
  if (!validation.valid) {
    throw new Error(`Invalid verification report: ${validation.errors.join(', ')}`);
  }

  const payload = {
    task_id: task.task_id,
    camp_id: task.camp_id,
    outcome: form.outcome,
  };

  // Observed values ONLY for 'differs'
  if (form.outcome === 'differs' && form.observed) {
    const raw = form.observed;
    const observed = {};

    if (raw.headcount !== null && raw.headcount !== undefined) {
      observed.headcount = raw.headcount;
    }

    if (raw.vulnerable_counts) {
      const vc = {};
      for (const k of ['elderly', 'children', 'medical']) {
        if (raw.vulnerable_counts[k] !== null && raw.vulnerable_counts[k] !== undefined) {
          vc[k] = raw.vulnerable_counts[k];
        }
      }
      if (Object.keys(vc).length > 0) {
        observed.vulnerable_counts = vc;
      }
    }

    if (raw.stock) {
      const st = {};
      for (const k of ['water', 'food', 'medicine', 'blankets']) {
        if (raw.stock[k] !== null && raw.stock[k] !== undefined) {
          st[k] = raw.stock[k];
        }
      }
      if (Object.keys(st).length > 0) {
        observed.stock = st;
      }
    }

    if (Object.keys(observed).length > 0) {
      payload.observed = observed;
    }
  }

  // Photo tags
  if (Array.isArray(form.photo_tags) && form.photo_tags.length > 0) {
    const validUnique = Array.from(new Set(form.photo_tags.filter((t) => PHOTO_TAGS.includes(t))));
    if (validUnique.length > 0) {
      payload.photo_tags = validUnique;
    }
  }

  // Photo ref
  if (photoId) {
    payload.photo_ref = photoId;
  }

  // Note (max 280, omitted if empty)
  if (form.note && typeof form.note === 'string' && form.note.trim().length > 0) {
    payload.note = form.note.trim();
  }

  // Severity (Decision 23 / N3)
  const severity =
    form.outcome === 'differs' || form.outcome === 'unreachable' ? 'warning' : 'info';

  return makeEvent({
    session,
    fix,
    type: 'verification_report',
    subject: task.camp_id,
    payload,
    severity,
    now,
    idGen,
  });
}

/**
 * Calculates remaining milliseconds until an ISO deadline.
 * Server time approximated as now + skewMs.
 * For display only; no enforcement.
 */
export function remainingMs(iso, { now = Date.now(), skewMs = 0 } = {}) {
  if (!iso) return 0;
  const deadline = new Date(iso).getTime();
  if (Number.isNaN(deadline)) return 0;
  const effectiveNow = now + skewMs;
  return deadline - effectiveNow;
}

/**
 * Formats deadline text with absolute time and remaining minutes.
 */
export function formatDeadlineText(iso, { now = Date.now(), skewMs = 0 } = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';

  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const clock = `${hours}:${minutes}`;

  const ms = remainingMs(iso, { now, skewMs });
  if (ms <= 0) {
    return `${clock} (deadline passed)`;
  }

  const mins = Math.max(1, Math.round(ms / 60000));
  return `${clock} (${mins} min left)`;
}
