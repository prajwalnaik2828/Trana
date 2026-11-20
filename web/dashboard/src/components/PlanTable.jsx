/**
 * PlanTable Component.
 *
 * Displays recommended allocation lines sorted by priority tier and camp name.
 * Renders camp status, confidence, provisional badge, reasons via ReasonList,
 * shortages table, plan notes, and the required priority ranking disclaimer.
 *
 * Owner: Person C (Command).
 */

import React, { useMemo } from 'react';
import ReasonList from './ReasonList.jsx';
import ConfidenceBadge from './ConfidenceBadge.jsx';

const TIER_ORDER = {
  override: 1,
  high: 2,
  medium: 3,
  low: 4,
};

const TIER_STYLES = {
  override: 'bg-rose-950/80 text-rose-300 border-rose-600/70',
  high: 'bg-amber-950/80 text-amber-300 border-amber-600/70',
  medium: 'bg-blue-950/80 text-blue-300 border-blue-600/70',
  low: 'bg-slate-800 text-slate-400 border-slate-700',
};

export default function PlanTable({ plan, camps = [], depots = [], readOnly = false }) {
  // Camp & Depot lookups
  const campMap = useMemo(() => new Map((camps || []).map((c) => [c.camp_id, c])), [camps]);
  const depotMap = useMemo(() => new Map((depots || []).map((d) => [d.depot_id, d])), [depots]);

  // Sort allocations: tier (override > high > medium > low), then camp name
  const sortedAllocations = useMemo(() => {
    if (!plan?.allocations) return [];
    return [...plan.allocations].sort((a, b) => {
      const orderA = TIER_ORDER[a.tier] || 99;
      const orderB = TIER_ORDER[b.tier] || 99;
      if (orderA !== orderB) return orderA - orderB;

      const nameA = campMap.get(a.camp_id)?.name || a.camp_id;
      const nameB = campMap.get(b.camp_id)?.name || b.camp_id;
      return nameA.localeCompare(nameB);
    });
  }, [plan?.allocations, campMap]);

  return (
    <div className="space-y-6">
      {/* Priority Disclaimer Required Sentence */}
      <div className="text-xs text-slate-400 italic bg-slate-900/60 border border-slate-800 rounded px-3 py-2">
        Priority ranks needs; it does not mean full requests are met.
      </div>

      {/* Recommended Allocations Table */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-lg overflow-hidden shadow">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              Recommended Allocations ({sortedAllocations.length})
            </h3>
            {readOnly && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                Read-Only
              </span>
            )}
          </div>
          <span className="text-xs text-slate-400">
            Sorted by priority tier &amp; camp
          </span>
        </div>

        {sortedAllocations.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 italic">
            No allocations recommended in this plan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-semibold uppercase text-[11px] tracking-wider">
                  <th className="py-2.5 px-3">Camp</th>
                  <th className="py-2.5 px-3">Tier</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3 text-right">Quantity</th>
                  <th className="py-2.5 px-3">From Depot</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Reasons</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {sortedAllocations.map((alloc) => {
                  const camp = campMap.get(alloc.camp_id);
                  const depot = depotMap.get(alloc.from_depot_id);
                  const campName = camp?.name || alloc.camp_id;
                  const tierStyle = TIER_STYLES[alloc.tier] || TIER_STYLES.low;

                  return (
                    <tr key={alloc.allocation_id} className="hover:bg-slate-800/40 transition">
                      {/* Camp Name with Status & Confidence */}
                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-slate-100">{campName}</div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[11px] text-slate-400 capitalize">
                            {camp?.status || 'normal'}
                          </span>
                          {camp && (
                            <ConfidenceBadge
                              confidence={camp.confidence}
                              status={camp.status_confidence_band || camp.confidence_band || (camp.confidence >= 0.7 ? 'confirmed' : camp.confidence < 0.4 ? 'uncertain' : 'unconfirmed')}
                            />
                          )}
                        </div>
                      </td>

                      {/* Tier Badge */}
                      <td className="py-3 px-3 align-top">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold uppercase border ${tierStyle}`}
                        >
                          {alloc.tier}
                        </span>
                      </td>

                      {/* Item */}
                      <td className="py-3 px-3 align-top">
                        <span className="font-medium text-slate-200 capitalize">
                          {alloc.item}
                        </span>
                      </td>

                      {/* Quantity with Unit */}
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <span className="font-mono font-bold text-slate-100">
                          {alloc.quantity.toLocaleString()}
                        </span>{' '}
                        <span className="text-slate-400 text-[11px]">{alloc.unit}</span>
                      </td>

                      {/* From Depot */}
                      <td className="py-3 px-3 align-top text-slate-300">
                        {depot ? depot.name : alloc.from_depot_id || '—'}
                      </td>

                      {/* Provisional Badge (Text, not color only) */}
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        {alloc.provisional ? (
                          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/40 tracking-wider">
                            PROVISIONAL
                          </span>
                        ) : (
                          <span className="text-slate-500 text-[11px]">—</span>
                        )}
                      </td>

                      {/* Reasons */}
                      <td className="py-3 px-3 align-top max-w-xs">
                        <ReasonList reasons={alloc.reasons} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Shortages Table */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-lg overflow-hidden shadow">
        <div className="px-4 py-2.5 border-b border-slate-800">
          <h3 className="text-sm font-bold text-rose-300 uppercase tracking-wider">
            Unmet Needs / Shortages
          </h3>
        </div>

        {!plan?.shortages || plan.shortages.length === 0 ? (
          <div className="p-4 text-xs text-slate-500 italic">
            No shortages identified in this plan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-semibold uppercase text-[11px]">
                  <th className="py-2 px-3">Camp</th>
                  <th className="py-2 px-3">Item</th>
                  <th className="py-2 px-3 text-right">Shortage Gap</th>
                  <th className="py-2 px-3">Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {plan.shortages.map((s, idx) => {
                  const campName = campMap.get(s.camp_id)?.name || s.camp_id;
                  return (
                    <tr key={idx} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-semibold text-slate-200">{campName}</td>
                      <td className="py-2.5 px-3 capitalize text-slate-300">{s.item}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-400">
                        {s.gap.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">{s.unit}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Plan Notes */}
      {plan?.notes && plan.notes.length > 0 && (
        <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-4">
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
            Plan Notes
          </h4>
          <ul className="list-disc list-inside space-y-1 text-xs text-amber-300/90 font-mono">
            {plan.notes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
