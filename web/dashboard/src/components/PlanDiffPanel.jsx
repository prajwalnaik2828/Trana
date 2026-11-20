/**
 * PlanDiffPanel Component.
 *
 * Displays client-side diff between old and new plan when HTTP 409 plan_out_of_date
 * or SSE plan_updated occurs.
 * Highlights:
 * - state_version transition (old -> new)
 * - quantity changes per (camp, item)
 * - added allocation lines
 * - removed allocation lines
 * - new notes
 *
 * Owner: Person C (Command).
 */

import React from 'react';

export default function PlanDiffPanel({ diff, onDismiss }) {
  if (!diff) return null;

  const {
    oldVersion,
    newVersion,
    quantityChanges = [],
    linesAdded = [],
    linesRemoved = [],
    newNotes = [],
  } = diff;

  return (
    <div className="bg-amber-950/70 border border-amber-600/80 rounded-lg p-4 space-y-3 shadow-lg">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-base">⚠️</span>
          <h3 className="text-sm font-bold text-amber-200 uppercase tracking-wide">
            Plan Changed (Inputs updated while reviewing)
          </h3>
        </div>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="text-xs text-amber-300 hover:text-white px-2 py-0.5 rounded bg-amber-900/60 border border-amber-700/60 transition"
          >
            Dismiss
          </button>
        )}
      </div>

      {/* State version transition */}
      <div className="text-xs text-slate-300">
        State version updated from{' '}
        <span className="font-mono font-bold text-amber-300">{oldVersion || 'unknown'}</span>{' '}
        to{' '}
        <span className="font-mono font-bold text-emerald-400">{newVersion || 'unknown'}</span>.
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {/* Quantity Changes */}
        {quantityChanges.length > 0 && (
          <div className="bg-slate-900/80 border border-slate-800 rounded p-2.5">
            <h4 className="font-semibold text-slate-300 mb-1.5 uppercase text-[10px] tracking-wider">
              Quantity Changed ({quantityChanges.length})
            </h4>
            <ul className="space-y-1 font-mono text-slate-200">
              {quantityChanges.map((c, i) => (
                <li key={i} className="flex justify-between border-b border-slate-800/60 pb-1">
                  <span>
                    {c.camp_name} ({c.item}):
                  </span>
                  <span>
                    <span className="line-through text-slate-500 mr-1.5">
                      {c.before}
                    </span>
                    <span className="text-amber-400 font-bold">
                      {c.after} {c.unit}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Lines Added */}
        {linesAdded.length > 0 && (
          <div className="bg-slate-900/80 border border-slate-800 rounded p-2.5">
            <h4 className="font-semibold text-emerald-400 mb-1.5 uppercase text-[10px] tracking-wider">
              Allocations Added ({linesAdded.length})
            </h4>
            <ul className="space-y-1 font-mono text-slate-200">
              {linesAdded.map((a, i) => (
                <li key={i} className="flex justify-between border-b border-slate-800/60 pb-1">
                  <span>
                    {a.camp_name} ({a.item}):
                  </span>
                  <span className="text-emerald-400 font-bold">
                    +{a.quantity} {a.unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Lines Removed */}
        {linesRemoved.length > 0 && (
          <div className="bg-slate-900/80 border border-slate-800 rounded p-2.5">
            <h4 className="font-semibold text-rose-400 mb-1.5 uppercase text-[10px] tracking-wider">
              Allocations Removed ({linesRemoved.length})
            </h4>
            <ul className="space-y-1 font-mono text-slate-200">
              {linesRemoved.map((r, i) => (
                <li key={i} className="flex justify-between border-b border-slate-800/60 pb-1">
                  <span>
                    {r.camp_name} ({r.item}):
                  </span>
                  <span className="text-rose-400 font-bold line-through">
                    {r.quantity} {r.unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* New Notes */}
        {newNotes.length > 0 && (
          <div className="bg-slate-900/80 border border-slate-800 rounded p-2.5">
            <h4 className="font-semibold text-amber-300 mb-1.5 uppercase text-[10px] tracking-wider">
              New Plan Notes
            </h4>
            <ul className="list-disc list-inside space-y-1 text-slate-200 font-mono">
              {newNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="text-xs text-amber-300/90 italic pt-1">
        Please review the updated plan allocations before confirming approval.
      </div>
    </div>
  );
}
