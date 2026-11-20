import React from 'react';

/**
 * Screen: Outbox
 * Responsibility: Shows pending events queued in IndexedDB outbox, retry counts, urgent event ordering,
 * online/offline state, and a manual "Sync now" trigger button.
 * Owner: Person B
 */
export default function Outbox() {
  return (
    <div className="p-4 border rounded bg-white shadow-sm">
      <h2 className="text-xl font-bold text-gray-800">Screen: Outbox</h2>
      <p className="text-sm text-gray-600 mt-1">
        Placeholder for offline outbox event queue and sync inspection.
      </p>
    </div>
  );
}
