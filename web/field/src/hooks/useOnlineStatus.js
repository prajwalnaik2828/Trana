// src/hooks/useOnlineStatus.js
// Purpose: React hook for reactive online, reachability, and outbox queue status
// Owner: Person B

import { useSyncExternalStore, useEffect } from 'react';
import { subscribeStatus, getStatusSnapshot, updateStatus } from '../sync/status.js';
import { getPendingCount, getFailedCount, getPendingPhotoCount } from '../sync/outbox.js';
import { db } from '../db/db.js';

export function useOnlineStatus() {
  const status = useSyncExternalStore(subscribeStatus, getStatusSnapshot);

  // Poll/refresh Dexie counts on mount or when syncing finishes
  useEffect(() => {
    let mounted = true;

    async function refresh() {
      try {
        const [pendingCount, failedCount, pendingPhotoCount, lastSyncRow, lastSyncOkRow] = await Promise.all([
          getPendingCount(),
          getFailedCount(),
          getPendingPhotoCount(),
          db.meta.get('lastSyncAt'),
          db.meta.get('lastSyncOk'),
        ]);

        if (mounted) {
          updateStatus({
            pendingCount,
            failedCount,
            pendingPhotoCount,
            lastSyncAt: lastSyncRow?.value || status.lastSyncAt,
            lastSyncOk: lastSyncOkRow?.value !== undefined ? lastSyncOkRow.value : status.lastSyncOk,
          });
        }
      } catch {
        // ignore if db not ready
      }
    }

    refresh();
    const interval = setInterval(refresh, 5000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [status.syncing]);

  let reachable = 'unknown';
  if (status.lastSyncOk === true) reachable = 'yes';
  else if (status.lastSyncOk === false) reachable = 'no';

  return {
    ...status,
    reachable,
  };
}
