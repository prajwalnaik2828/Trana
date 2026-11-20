// src/sync/status.js
// Purpose: Observable status store compatible with useSyncExternalStore
// Owner: Person B

let state = {
  browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  lastSyncAt: null,
  lastSyncOk: null,
  retryNextAt: 0,
  storageFull: false,
  pendingCount: 0,
  failedCount: 0,
  pendingPhotoCount: 0,
};

const listeners = new Set();

export function getStatusSnapshot() {
  return state;
}

export function updateStatus(partial) {
  state = { ...state, ...partial };
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeStatus(callback) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
