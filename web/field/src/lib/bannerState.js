// src/lib/bannerState.js
// Purpose: Pure resolution of global status banner state and priority hierarchy
// Owner: Person B

// DEMO ASSUMPTION (client UX only)
export const CLOCK_SKEW_WARN_MS = 120000; // 2 minutes

/**
 * Pure function to resolve banner state from the status snapshot.
 * Precedence hierarchy:
 * storageFull > clockOff > offline > failing > failedItems > pending > allSynced
 *
 * @param {object} status - Status snapshot
 * @param {number} [now=Date.now()] - Current epoch ms
 * @returns {{ kind: string, severity: 'critical'|'warning'|'info'|'ok', textKey: string, vars: object }}
 */
export function bannerState(
  {
    browserOnline = true,
    reachable = 'unknown',
    syncing = false,
    lastSyncAt = null,
    lastSyncOk = null,
    retryNextAt = 0,
    storageFull = false,
    clockSkewMs = 0,
    pendingCount = 0,
    failedCount = 0,
    pendingPhotoCount = 0,
  } = {},
  now = Date.now()
) {
  // 1. Storage Full (Highest priority)
  if (storageFull) {
    return {
      kind: 'storageFull',
      severity: 'critical',
      textKey: 'banner.storageFull',
      vars: {},
    };
  }

  // 2. Phone clock skew looks wrong (|skew| > CLOCK_SKEW_WARN_MS)
  const absSkew = Math.abs(clockSkewMs || 0);
  if (absSkew > CLOCK_SKEW_WARN_MS) {
    const mins = Math.max(1, Math.round(absSkew / 60000));
    return {
      kind: 'clockOff',
      severity: 'warning',
      textKey: 'banner.clockOff',
      vars: { mins },
    };
  }

  // 3. Offline (Browser offline or explicit unreachable without failing retry)
  if (!browserOnline || (reachable === 'no' && lastSyncOk !== false)) {
    const totalPending = (pendingCount || 0) + (pendingPhotoCount || 0);
    return {
      kind: 'offline',
      severity: 'warning',
      textKey: 'banner.offline',
      vars: { count: totalPending },
    };
  }

  // 4. Failing (lastSyncOk is false while browser is online, or active retry backoff)
  if (lastSyncOk === false || (retryNextAt && retryNextAt > now)) {
    const seconds = Math.max(1, Math.ceil(((retryNextAt || now) - now) / 1000));
    return {
      kind: 'failing',
      severity: 'warning',
      textKey: 'banner.failing',
      vars: { seconds },
    };
  }

  // 5. Failed items present in outbox
  if (failedCount > 0) {
    return {
      kind: 'failedItems',
      severity: 'warning',
      textKey: 'banner.failedItems',
      vars: { count: failedCount },
    };
  }

  // 6. Pending items in outbox or currently syncing
  const totalPending = (pendingCount || 0) + (pendingPhotoCount || 0);
  if (totalPending > 0 || syncing) {
    return {
      kind: 'pending',
      severity: 'info',
      textKey: 'banner.pending',
      vars: { count: totalPending, syncing },
    };
  }

  // 7. All Synced (Clean state)
  return {
    kind: 'allSynced',
    severity: 'ok',
    textKey: 'banner.allSynced',
    vars: {},
  };
}
