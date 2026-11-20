import React from 'react';

/**
 * Component: AsOfBadge
 * Responsibility: Core principle display badge showing data staleness ("As of X min ago" or formatted scenario/device time)
 * on every cached state item, road status, and camp fact.
 * Owner: Person B
 */
export default function AsOfBadge() {
  return (
    <span className="inline-block px-2 py-0.5 text-xs bg-gray-200 text-gray-700 rounded">
      Component: AsOfBadge (As of: --)
    </span>
  );
}
