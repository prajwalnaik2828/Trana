/**
 * ConfidenceBadge Component.
 * Displays confidence score and status band with distinct visual styling.
 * Owner: Person C (Command).
 */

import React from 'react';

export default function ConfidenceBadge({ confidence, status }) {
  const score = typeof confidence === 'number' ? Math.round(confidence * 100) : null;
  const band = (status || 'uncertain').toLowerCase();

  let style = 'bg-rose-950/80 text-rose-300 border-rose-600/60';
  let label = 'Uncertain';

  if (band === 'confirmed') {
    style = 'bg-emerald-950/80 text-emerald-300 border-emerald-600/60';
    label = 'Confirmed';
  } else if (band === 'unconfirmed') {
    style = 'bg-amber-950/80 text-amber-300 border-amber-600/60';
    label = 'Unconfirmed';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${style}`}>
      <span>{label}</span>
      {score !== null && <span className="opacity-80">({score}%)</span>}
    </span>
  );
}
