import React from 'react';

/**
 * Component: StatusBanner
 * Responsibility: Persistent header banner displaying online/offline connectivity, last sync time,
 * count of pending outbox events, and a quick "Sync now" button.
 * Owner: Person B
 */
export default function StatusBanner() {
  return (
    <div className="p-3 bg-amber-50 border-b border-amber-200 text-amber-900 text-sm">
      <span className="font-semibold">Component: StatusBanner</span> — Connectivity, pending outbox, and sync status.
    </div>
  );
}
