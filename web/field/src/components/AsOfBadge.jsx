// src/components/AsOfBadge.jsx
// Purpose: "As of" time badge with age text and explicit "old" label when stale (not color alone)
// Owner: Person B

import React from 'react';
import { formatAsOf } from '../lib/asOf.js';
import { t } from '../i18n/index.js';

export default function AsOfBadge({ iso, label, now, skewMs, className = '' }) {
  const { clock, ageText, stale } = formatAsOf(iso, { now, skewMs });

  if (!iso || !clock) {
    return (
      <span className={`inline-flex items-center text-xs text-gray-400 italic ${className}`}>
        {label && <span className="font-sans mr-1">{label}:</span>}
        <span>{ageText}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-mono px-2 py-0.5 rounded border transition-colors ${
        stale
          ? 'bg-amber-50 text-amber-950 border-amber-300'
          : 'bg-gray-100 text-gray-700 border-gray-200'
      } ${className}`}
    >
      {label && <span className="font-sans font-medium text-gray-600">{label}:</span>}
      <span className="font-semibold">{clock}</span>
      <span className="text-[11px] text-gray-500 font-sans">({ageText})</span>
      {stale && (
        <span
          className="px-1 py-0.5 bg-amber-200 text-amber-950 text-[10px] font-bold font-sans uppercase rounded tracking-wider"
          title={t('badge.oldTitle')}
        >
          {t('badge.old')}
        </span>
      )}
    </span>
  );
}
