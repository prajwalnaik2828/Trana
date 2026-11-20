import React from 'react';

/**
 * Screen: Join
 * Responsibility: Join code entry (POST /api/join) for Camp Lead, Volunteer, and Coordinator roles.
 * Validates join codes while online, initializes persistent local session, and navigates to role home.
 * Owner: Person B
 */
export default function Join() {
  return (
    <div className="p-4 border rounded bg-white shadow-sm">
      <h2 className="text-xl font-bold text-gray-800">Screen: Join</h2>
      <p className="text-sm text-gray-600 mt-1">
        Placeholder for join-code entry and role authentication.
      </p>
    </div>
  );
}
