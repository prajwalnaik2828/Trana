// src/lib/asOf.js
// Purpose: Pure time formatting for "as of" snapshots and stale state detection
// Owner: Person B

// DEMO ASSUMPTION (client UX only)
export const AS_OF_STALE_MS = 600000; // 10 minutes

/**
 * Pure function to format an ISO timestamp into phone local clock time and human age.
 * Server time is approximated as now + skewMs.
 * Shows real clock time only, never scenario minutes (Decision N4).
 *
 * @param {string|null|undefined} iso
 * @param {object} options
 * @param {number} [options.now]
 * @param {number} [options.skewMs]
 * @returns {{ clock: string|null, ageText: string, stale: boolean }}
 */
export function formatAsOf(iso, { now = Date.now(), skewMs = 0 } = {}) {
  if (!iso || typeof iso !== 'string') {
    return { clock: null, ageText: 'no report yet', stale: false };
  }

  const reportTime = new Date(iso).getTime();
  if (Number.isNaN(reportTime)) {
    return { clock: null, ageText: 'no report yet', stale: false };
  }

  const effectiveNow = now + skewMs;
  const diffMs = Math.max(0, effectiveNow - reportTime);

  // Phone local time 'HH:MM'
  const dateObj = new Date(reportTime);
  const hours = String(dateObj.getHours()).padStart(2, '0');
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  const clock = `${hours}:${minutes}`;

  let ageText = 'just now';
  if (diffMs >= 3600000) {
    const h = Math.floor(diffMs / 3600000);
    ageText = `${h} h ago`;
  } else if (diffMs >= 60000) {
    const m = Math.floor(diffMs / 60000);
    ageText = `${m} min ago`;
  }

  const stale = diffMs >= AS_OF_STALE_MS;

  return {
    clock,
    ageText,
    stale,
  };
}
