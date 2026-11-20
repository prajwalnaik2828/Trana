import React from 'react';

/**
 * Screen: Home
 * Responsibility: Primary dashboard landing screen for field workers based on role (Camp Lead / Volunteer).
 * Provides quick actions to create reports, view assigned tasks, check sync status, or view map.
 * Owner: Person B
 */
export default function Home() {
  return (
    <div className="p-4 border rounded bg-white shadow-sm">
      <h2 className="text-xl font-bold text-gray-800">Screen: Home</h2>
      <p className="text-sm text-gray-600 mt-1">
        Placeholder for field worker role-specific home screen.
      </p>
    </div>
  );
}
