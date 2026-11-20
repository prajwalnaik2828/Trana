/**
 * ReasonList Component.
 *
 * Renders a plain bullet list of rule-based explanation strings directly from the API.
 * Never invent or write custom reasons.
 *
 * Owner: Person C (Command).
 */

import React from 'react';

export default function ReasonList({ reasons = [] }) {
  if (!reasons || reasons.length === 0) {
    return <span className="text-slate-500 italic text-xs">No reasons provided</span>;
  }

  return (
    <ul className="list-disc list-inside space-y-0.5 text-xs text-slate-300">
      {reasons.map((r, i) => (
        <li key={i} className="leading-tight">
          {r}
        </li>
      ))}
    </ul>
  );
}
