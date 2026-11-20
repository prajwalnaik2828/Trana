import React from 'react';

/**
 * Component: PhotoTagPicker
 * Responsibility: Multi-select chip picker for observation photo tags (e.g., road flooded, road blocked,
 * camp damaged, supplies low) associated with field images.
 * Owner: Person B
 */
export default function PhotoTagPicker() {
  return (
    <div className="p-2 border border-dashed rounded bg-gray-50 text-xs text-gray-600">
      <span className="font-semibold">Component: PhotoTagPicker</span> — Tag chips for field photos.
    </div>
  );
}
