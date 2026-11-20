/**
 * BaselineCompare Component.
 *
 * DECISION NEEDED/NEEDS TEAM DECISION:
 * Per-camp baseline allocation lines are not in the API contract, so only the four metrics are compared.
 *
 * Owner: Person C (Command).
 */

import React from 'react';
import { formatTime, ageText } from '../api/client.js';

const METRICS = [
  {
    key: 'min_guarantee_coverage',
    label: 'Priority camps that get the minimum guarantee',
    format: (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '—'),
    diffFormat: (d) => (typeof d === 'number' ? `${d >= 0 ? '+' : ''}${Math.round(d * 100)}%` : '—'),
    higherIsBetter: true,
  },
  {
    key: 'worst_days_of_supply',
    label: 'Days of supply at the worst-served camp',
    format: (v) => (typeof v === 'number' ? `${v.toFixed(1)} d` : '—'),
    diffFormat: (d) => (typeof d === 'number' ? `${d >= 0 ? '+' : ''}${d.toFixed(1)} d` : '—'),
    higherIsBetter: true,
  },
  {
    key: 'need_ratio_min',
    label: 'Lowest allocated / need ratio',
    format: (v) => (typeof v === 'number' ? v.toFixed(2) : '—'),
    diffFormat: (d) => (typeof d === 'number' ? `${d >= 0 ? '+' : ''}${d.toFixed(2)}` : '—'),
    higherIsBetter: true,
  },
  {
    key: 'need_ratio_spread',
    label: 'Spread of allocated / need (lower is fairer)',
    format: (v) => (typeof v === 'number' ? v.toFixed(2) : '—'),
    diffFormat: (d) => (typeof d === 'number' ? `${d >= 0 ? '+' : ''}${d.toFixed(2)}` : '—'),
    higherIsBetter: false, // lower spread is fairer
  },
];

export default function BaselineCompare({ equity = {}, asOf = null, isFixture = false }) {
  const trana = equity?.trana || {};
  const baseline = equity?.baseline || {};

  return (
    <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 text-slate-100 flex flex-col gap-4 max-w-4xl mx-auto shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 pb-3">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span>Equity Metrics: TRANA vs Request-Count Baseline</span>
            {isFixture && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-950 text-purple-300 border border-purple-700">
                Sample data
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Compares TRANA's trust-aware, vulnerability-weighted allocation against a naive request-count baseline.
          </p>
        </div>
        {asOf && (
          <div className="text-xs text-slate-400 font-mono">
            As of: <span className="text-slate-200">{formatTime(asOf)}</span> ({ageText(asOf)})
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-700 text-slate-400 uppercase text-[11px] tracking-wider">
              <th className="py-2.5 px-3">Metric</th>
              <th className="py-2.5 px-3 font-semibold text-sky-400">TRANA Engine</th>
              <th className="py-2.5 px-3 font-semibold text-slate-300">Request Baseline</th>
              <th className="py-2.5 px-3">Difference</th>
              <th className="py-2.5 px-3 text-center">Advantage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/50">
            {METRICS.map((m) => {
              const tVal = trana[m.key];
              const bVal = baseline[m.key];

              let better = 'Equal';
              let badgeColor = 'bg-slate-700 text-slate-300';
              let diff = null;

              if (typeof tVal === 'number' && typeof bVal === 'number') {
                diff = tVal - bVal;
                if (m.higherIsBetter) {
                  if (tVal > bVal) {
                    better = 'TRANA';
                    badgeColor = 'bg-emerald-950 text-emerald-300 border border-emerald-600';
                  } else if (bVal > tVal) {
                    better = 'Baseline';
                    badgeColor = 'bg-amber-950 text-amber-300 border border-amber-600';
                  }
                } else {
                  // lower is better (spread)
                  if (tVal < bVal) {
                    better = 'TRANA';
                    badgeColor = 'bg-emerald-950 text-emerald-300 border border-emerald-600';
                  } else if (bVal < tVal) {
                    better = 'Baseline';
                    badgeColor = 'bg-amber-950 text-amber-300 border border-amber-600';
                  }
                }
              }

              return (
                <tr key={m.key} className="hover:bg-slate-700/30 transition">
                  <td className="py-3 px-3 font-medium text-slate-200">
                    {m.label}
                  </td>
                  <td className="py-3 px-3 font-bold text-sky-300 text-sm">
                    {m.format(tVal)}
                  </td>
                  <td className="py-3 px-3 text-slate-300 text-sm">
                    {m.format(bVal)}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-300">
                    {diff !== null ? m.diffFormat(diff) : '—'}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${badgeColor}`}>
                      {better}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="bg-slate-900/60 border border-slate-700/60 rounded p-3 text-xs text-slate-400 space-y-1">
        <p>
          <strong className="text-slate-300">Why this matters:</strong> Naive baselines distribute supplies only to camps that shout loudest (submitting frequent requests), completely overlooking silent or cut-off camps.
        </p>
        <p>
          TRANA guarantees a minimum allocation to all reachable camps, prioritizes medical urgency, and verifies silent camps before starvation occurs.
        </p>
      </div>
    </div>
  );
}
