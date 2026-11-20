import React from 'react';

/**
 * Screen: Tasks
 * Responsibility: List of verification tasks assigned to the volunteer, filtered from local cache and sync responses.
 * Shows status (pending, accepted, completed) and navigation to verify task.
 * Owner: Person B
 */
export default function Tasks() {
  return (
    <div className="p-4 border rounded bg-white shadow-sm">
      <h2 className="text-xl font-bold text-gray-800">Screen: Tasks</h2>
      <p className="text-sm text-gray-600 mt-1">
        Placeholder for volunteer verification task list.
      </p>
    </div>
  );
}
