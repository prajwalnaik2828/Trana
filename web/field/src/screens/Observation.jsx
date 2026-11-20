import React from 'react';

/**
 * Screen: Observation
 * Responsibility: Field observations including road status, flood water level in categories, photo capture with tag chips,
 * image downscaling, and queuing events into outbox before photo upload.
 * Owner: Person B
 */
export default function Observation() {
  return (
    <div className="p-4 border rounded bg-white shadow-sm">
      <h2 className="text-xl font-bold text-gray-800">Screen: Observation</h2>
      <p className="text-sm text-gray-600 mt-1">
        Placeholder for road status, water level, and tagged photo observations.
      </p>
    </div>
  );
}
