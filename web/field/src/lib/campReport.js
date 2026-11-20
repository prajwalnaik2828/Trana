// src/lib/campReport.js
// Purpose: Camp report form validation, plausibility warnings, and event construction
// Owner: Person B

import { makeEvent } from './events.js';
import { newId } from './uuid.js';

export const UNIT_FOR_ITEM = {
  water: 'person_days',
  food: 'person_days',
  medicine: 'kits',
  blankets: 'pieces',
};

export const ITEMS = ['water', 'food', 'medicine', 'blankets'];

// DEMO ASSUMPTION (client UX only)
export const HEADCOUNT_JUMP_RATIO = 0.5;
// DEMO ASSUMPTION (client UX only)
export const HEADCOUNT_MAX_REASONABLE = 5000;
// DEMO ASSUMPTION (client UX only)
export const STOCK_DAYS_PER_PERSON_MAX = 14;
// DEMO ASSUMPTION (client UX only)
export const REQUEST_UNNEEDED_DAYS = 3;

/**
 * Validates the camp report form for hard errors that block submission.
 * Returns an object mapping field paths to error codes, or empty object if valid.
 */
export function validate(form) {
  const errors = {};

  if (!form) {
    errors.form = 'errors.form_required';
    return errors;
  }

  // 1. Headcount validation (required, non-negative integer)
  if (form.headcount === null || form.headcount === undefined || form.headcount === '') {
    errors.headcount = 'errors.headcount_required';
  } else {
    const hc = Number(form.headcount);
    if (!Number.isInteger(hc) || hc < 0) {
      errors.headcount = 'errors.headcount_invalid';
    }
  }

  // 2. Capacity validation (optional, must be non-negative integer if provided)
  if (form.capacity !== null && form.capacity !== undefined && form.capacity !== '') {
    const cap = Number(form.capacity);
    if (!Number.isInteger(cap) || cap < 0) {
      errors.capacity = 'errors.count_invalid';
    }
  }

  // 3. Vulnerable counts validation (optional, must be non-negative integers)
  if (form.vulnerable) {
    const vFields = ['elderly', 'children', 'medical'];
    for (const vf of vFields) {
      const val = form.vulnerable[vf];
      if (val !== null && val !== undefined && val !== '') {
        const num = Number(val);
        if (!Number.isInteger(num) || num < 0) {
          errors[`vulnerable.${vf}`] = 'errors.count_invalid';
        }
      }
    }
  }

  // 4. Stock validation (must be non-negative numbers if provided; null = not reported)
  if (form.stock) {
    for (const item of ITEMS) {
      const val = form.stock[item];
      if (val !== null && val !== undefined && val !== '') {
        const num = Number(val);
        if (Number.isNaN(num) || num < 0) {
          errors[`stock.${item}`] = 'errors.stock_negative';
        }
      }
    }
  }

  // 5. Shortage requests validation
  if (form.requests) {
    for (const item of ITEMS) {
      const req = form.requests[item];
      if (req && req.on) {
        const qty = Number(req.quantity_needed);
        if (Number.isNaN(qty) || qty <= 0) {
          errors[`requests.${item}.quantity_needed`] = 'errors.request_quantity_invalid';
        }
        if (req.note && typeof req.note === 'string' && req.note.length > 280) {
          errors[`requests.${item}.note`] = 'errors.note_too_long';
        }
      }
    }
  }

  return errors;
}

/**
 * Computes non-blocking client-side plausibility warnings.
 * Returns an array of { field, code, vars }.
 */
export function plausibilityWarnings(form, last = null) {
  const warnings = [];
  if (!form || form.headcount === null || form.headcount === undefined) {
    return warnings;
  }

  const hc = Number(form.headcount);
  if (Number.isNaN(hc) || hc < 0) return warnings;

  // 1. Headcount jump compared to last reported
  if (last && typeof last.headcount === 'number' && last.headcount > 0) {
    const diff = Math.abs(hc - last.headcount);
    if (diff / last.headcount > HEADCOUNT_JUMP_RATIO) {
      warnings.push({
        field: 'headcount',
        code: 'headcount_jump',
        vars: { current: hc, last: last.headcount, percent: Math.round((diff / last.headcount) * 100) },
      });
    }
  }

  // 2. Headcount unusually large
  if (hc > HEADCOUNT_MAX_REASONABLE) {
    warnings.push({
      field: 'headcount',
      code: 'headcount_huge',
      vars: { current: hc, max: HEADCOUNT_MAX_REASONABLE },
    });
  }

  // 3. Over capacity
  if (form.capacity !== null && form.capacity !== undefined && form.capacity !== '') {
    const cap = Number(form.capacity);
    if (cap > 0 && hc > cap) {
      warnings.push({
        field: 'capacity',
        code: 'over_capacity',
        vars: { headcount: hc, capacity: cap },
      });
    }
  }

  // 4. Vulnerable counts exceed headcount
  if (form.vulnerable) {
    const elderly = Number(form.vulnerable.elderly) || 0;
    const children = Number(form.vulnerable.children) || 0;
    const medical = Number(form.vulnerable.medical) || 0;

    if (elderly + children > hc) {
      warnings.push({
        field: 'vulnerable.elderly',
        code: 'vulnerable_exceeds',
        vars: { count: elderly + children, headcount: hc },
      });
    } else if (medical > hc) {
      warnings.push({
        field: 'vulnerable.medical',
        code: 'vulnerable_exceeds',
        vars: { count: medical, headcount: hc },
      });
    }
  }

  // 5. Stock implausible (for water and food person_days)
  if (form.stock && hc > 0) {
    for (const item of ['water', 'food']) {
      const qty = form.stock[item];
      if (qty !== null && qty !== undefined && qty !== '') {
        const num = Number(qty);
        if (num > STOCK_DAYS_PER_PERSON_MAX * hc) {
          warnings.push({
            field: `stock.${item}`,
            code: 'stock_implausible',
            vars: { item, days: (num / hc).toFixed(1), maxDays: STOCK_DAYS_PER_PERSON_MAX },
          });
        }
      }
    }
  }

  // 6. Request unneeded (requesting water or food when stock is already >= 3 days per person)
  if (form.requests && form.stock && hc > 0) {
    for (const item of ['water', 'food']) {
      const req = form.requests[item];
      const stockQty = form.stock[item];
      if (req && req.on && stockQty !== null && stockQty !== undefined && stockQty !== '') {
        const numStock = Number(stockQty);
        if (numStock >= REQUEST_UNNEEDED_DAYS * hc) {
          warnings.push({
            field: `requests.${item}`,
            code: 'request_unneeded',
            vars: { item, days: (numStock / hc).toFixed(1), threshold: REQUEST_UNNEEDED_DAYS },
          });
        }
      }
    }
  }

  return warnings;
}

/**
 * Builds array of events for a camp report:
 * - 1 camp_status
 * - 0..4 stock_report (only for non-null items)
 * - 0..4 shortage_request (only for items with on=true)
 */
export function buildCampReportEvents({
  session,
  form,
  fix = null,
  now = Date.now(),
  idGen = newId,
}) {
  if (!session || !session.camp_id) {
    throw new Error('Camp report requires a session with valid camp_id');
  }

  const events = [];
  const campId = session.camp_id;

  // 1. camp_status event
  const campStatusPayload = {
    camp_id: campId,
    headcount: Number(form.headcount),
  };

  if (form.capacity !== null && form.capacity !== undefined && form.capacity !== '') {
    campStatusPayload.capacity = Number(form.capacity);
  }

  if (form.vulnerable) {
    const vulnerableCounts = {};
    for (const k of ['elderly', 'children', 'medical']) {
      const val = form.vulnerable[k];
      if (val !== null && val !== undefined && val !== '') {
        vulnerableCounts[k] = Number(val);
      }
    }
    if (Object.keys(vulnerableCounts).length > 0) {
      campStatusPayload.vulnerable_counts = vulnerableCounts;
    }
  }

  events.push(
    makeEvent({
      session,
      fix,
      type: 'camp_status',
      subject: campId,
      payload: campStatusPayload,
      severity: 'info',
      now,
      idGen,
    })
  );

  // 2. stock_report events (only for non-null items; 0 is kept!)
  if (form.stock) {
    for (const item of ITEMS) {
      const val = form.stock[item];
      if (val !== null && val !== undefined && val !== '') {
        events.push(
          makeEvent({
            session,
            fix,
            type: 'stock_report',
            subject: campId,
            payload: {
              camp_id: campId,
              item,
              quantity: Number(val),
              unit: UNIT_FOR_ITEM[item],
            },
            severity: 'info',
            now,
            idGen,
          })
        );
      }
    }
  }

  // 3. shortage_request events (only for items with on=true)
  if (form.requests) {
    for (const item of ITEMS) {
      const req = form.requests[item];
      if (req && req.on) {
        const urgency = req.urgency || 'medium';
        const medicalFlag = Boolean(req.medical_flag);

        // TODO(decision) N3: shortage_request severity mapping
        let severity = 'info';
        if (urgency === 'critical' || medicalFlag) {
          severity = 'critical';
        } else if (urgency === 'high') {
          severity = 'warning';
        }

        const requestPayload = {
          camp_id: campId,
          item,
          quantity_needed: Number(req.quantity_needed),
          urgency,
          medical_flag: medicalFlag,
        };

        if (req.note && typeof req.note === 'string' && req.note.trim().length > 0) {
          requestPayload.note = req.note.trim();
        }

        events.push(
          makeEvent({
            session,
            fix,
            type: 'shortage_request',
            subject: campId,
            payload: requestPayload,
            severity,
            now,
            idGen,
          })
        );
      }
    }
  }

  return events;
}
