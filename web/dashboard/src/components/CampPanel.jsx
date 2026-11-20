/**
 * CampPanel Component.
 * Displays details for the selected camp: status, confidence, stocks, demographics,
 * open verification tasks, and the Route from Depot selector with ETA & warnings.
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import ConfidenceBadge from './ConfidenceBadge.jsx';
import { formatTime, ageText, getRoute, USE_FIXTURES } from '../api/client.js';

export default function CampPanel({
  camp,
  depots = [],
  plan = null,
  onClose,
  onRouteLoaded,
}) {
  if (!camp) {
    return (
      <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-5 text-center text-slate-400">
        <p className="text-sm">Select a camp on the map to view details.</p>
      </div>
    );
  }

  const priority = camp.priority || {};
  const reasons = priority.reasons || [];
  const flags = camp.flags || [];
  const vulnerable = camp.vulnerable_counts || {};
  const stock = camp.stock || {};

  const tierColors = {
    override: 'bg-rose-900/60 text-rose-200 border-rose-600',
    high: 'bg-amber-900/60 text-amber-200 border-amber-600',
    medium: 'bg-blue-900/60 text-blue-200 border-blue-600',
    low: 'bg-slate-700/60 text-slate-200 border-slate-500',
  };
  const tierClass = tierColors[priority.tier] || tierColors.low;

  // Determine default depot: from_depot_id of plan allocation line, else first depot
  const planDepotId = useMemo(() => {
    if (!plan?.allocations || !camp?.camp_id) return null;
    const alloc = plan.allocations.find((a) => a.camp_id === camp.camp_id && a.from_depot_id);
    return alloc?.from_depot_id || null;
  }, [plan, camp?.camp_id]);

  const defaultDepotId = planDepotId || depots[0]?.depot_id || 'depot-1';
  const [selectedDepotId, setSelectedDepotId] = useState(defaultDepotId);
  const [routeResult, setRouteResult] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);

  useEffect(() => {
    setSelectedDepotId(defaultDepotId);
  }, [defaultDepotId, camp?.camp_id]);

  const fetchRoute = useCallback(async (fromDepot, toCamp) => {
    if (USE_FIXTURES || !fromDepot || !toCamp) {
      setRouteResult(null);
      if (onRouteLoaded) onRouteLoaded(null);
      return;
    }

    setRouteLoading(true);
    setRouteError(null);
    try {
      const res = await getRoute(fromDepot, toCamp);
      const data = { ...res, asOf: new Date().toISOString() };
      setRouteResult(data);
      if (onRouteLoaded) {
        onRouteLoaded(data.ok ? data.path : null);
      }
    } catch (err) {
      setRouteError(err.message || 'Route query failed');
      setRouteResult(null);
      if (onRouteLoaded) onRouteLoaded(null);
    } finally {
      setRouteLoading(false);
    }
  }, [onRouteLoaded]);

  useEffect(() => {
    if (camp?.camp_id && selectedDepotId) {
      fetchRoute(selectedDepotId, camp.camp_id);
    }
  }, [camp?.camp_id, selectedDepotId, fetchRoute]);

  return (
    <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-4 text-slate-100 flex flex-col gap-4 max-h-[540px] overflow-y-auto shadow">
      {/* Header */}
      <div className="flex items-start justify-between border-b border-slate-700/60 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-white">{camp.name || camp.camp_id}</h2>
            <ConfidenceBadge confidence={camp.confidence} status={camp.status} />
            {camp.silent && (
              <span className="px-2 py-0.5 rounded text-xs font-bold bg-rose-900 text-rose-100 border border-rose-600 animate-pulse">
                SILENT
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Last report: {formatTime(camp.last_report_at)} ({ageText(camp.last_report_at)})
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded bg-slate-700/50 hover:bg-slate-700 transition"
          >
            Close
          </button>
        )}
      </div>

      {/* Flags */}
      {flags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {flags.map((f) => (
            <span
              key={f}
              className="px-2 py-0.5 rounded text-xs font-medium bg-slate-700/80 text-slate-300 border border-slate-600"
            >
              #{f}
            </span>
          ))}
        </div>
      )}

      {/* Priority & Score */}
      <div className="bg-slate-900/60 border border-slate-700/60 rounded p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Priority</span>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded text-xs font-bold border uppercase ${tierClass}`}>
              {priority.tier || 'unscored'}
            </span>
            {typeof priority.score === 'number' && (
              <span className="text-xs font-mono font-bold text-slate-200">
                Score: {priority.score}
              </span>
            )}
          </div>
        </div>
        {reasons.length > 0 && (
          <ul className="text-xs text-slate-300 list-disc list-inside space-y-0.5">
            {reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Route from Depot Selector (Phase 6) */}
      <div className="bg-slate-900/70 border border-slate-700/70 rounded p-3 flex flex-col gap-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-300 uppercase tracking-wider text-[11px]">
            Route From Depot
          </span>
          {routeResult?.asOf && (
            <span className="text-[10px] text-slate-400 font-mono">
              As of: {formatTime(routeResult.asOf)}
            </span>
          )}
        </div>

        {USE_FIXTURES ? (
          <div className="text-slate-500 italic text-xs py-0.5">
            Route queries unavailable in fixture mode.
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <label htmlFor="depot-select" className="text-slate-400">Depot:</label>
              <select
                id="depot-select"
                value={selectedDepotId}
                onChange={(e) => setSelectedDepotId(e.target.value)}
                className="flex-1 bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-slate-200 text-xs focus:outline-none focus:border-blue-500"
              >
                {depots.map((d) => (
                  <option key={d.depot_id} value={d.depot_id}>
                    {d.name || d.depot_id}
                  </option>
                ))}
              </select>
            </div>

            {routeLoading && (
              <div className="text-slate-400 text-xs flex items-center gap-1.5 py-0.5">
                <span className="animate-spin text-sm">↻</span> Calculating route...
              </div>
            )}

            {routeError && (
              <div className="text-rose-400 text-xs py-0.5">{routeError}</div>
            )}

            {routeResult && (
              routeResult.ok ? (
                <div className="flex flex-col gap-1.5 pt-1.5 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Estimated Travel Time:</span>
                    <span className="font-mono font-bold text-white text-sm bg-blue-950/80 px-2 py-0.5 rounded border border-blue-700/60">
                      {routeResult.eta} min
                    </span>
                  </div>
                  {routeResult.warnings && routeResult.warnings.length > 0 && (
                    <div className="flex flex-col gap-1 mt-1 bg-amber-950/40 border border-amber-800/60 rounded p-2 text-amber-200">
                      <span className="font-bold text-[10px] uppercase tracking-wider text-amber-400">
                        Route Warnings:
                      </span>
                      <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                        {routeResult.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-rose-950/60 border border-rose-800 text-rose-200 p-2.5 rounded text-xs">
                  <div className="font-bold mb-1">No open route</div>
                  {routeResult.warnings && (
                    <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-300">
                      {routeResult.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            )}
          </>
        )}
      </div>

      {/* Demographics (Aggregated counts only) */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="bg-slate-900/40 p-2.5 rounded border border-slate-700/40">
          <span className="text-slate-400 block mb-0.5">Headcount</span>
          <span className="text-sm font-bold text-white">
            {camp.headcount ?? '—'} <span className="text-xs text-slate-400 font-normal">/ {camp.capacity || '—'}</span>
          </span>
        </div>
        <div className="bg-slate-900/40 p-2.5 rounded border border-slate-700/40">
          <span className="text-slate-400 block mb-0.5">Vulnerable Counts</span>
          <span className="text-xs text-slate-200">
            Elderly: <b className="text-white">{vulnerable.elderly ?? 0}</b> | Kids: <b className="text-white">{vulnerable.children ?? 0}</b> | Med: <b className="text-white">{vulnerable.medical ?? 0}</b>
          </span>
        </div>
      </div>

      {/* Stock Levels */}
      <div>
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Supplies on Hand</h3>
        <div className="grid grid-cols-2 gap-2 text-xs">
          {['water', 'food', 'medicine', 'blankets'].map((item) => {
            const st = stock[item] || {};
            const qty = st.quantity ?? '—';
            const unit = st.unit || '';
            const days = typeof st.days_left === 'number' ? `${st.days_left.toFixed(1)}d supply` : null;
            const asOfTime = st.as_of ? ageText(st.as_of) : null;

            return (
              <div key={item} className="bg-slate-900/40 p-2 rounded border border-slate-700/40 flex flex-col justify-between">
                <div className="flex justify-between items-baseline">
                  <span className="capitalize font-semibold text-slate-300">{item}</span>
                  {days && (
                    <span className={`text-[10px] font-bold ${st.days_left < 1.0 ? 'text-rose-400' : 'text-slate-400'}`}>
                      {days}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-baseline justify-between text-slate-200">
                  <span className="text-sm font-bold text-white">{qty} <span className="text-[10px] font-normal text-slate-400">{unit}</span></span>
                  {asOfTime && <span className="text-[10px] text-slate-500">{asOfTime}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Open Verification Task */}
      {camp.open_task_id && (
        <div className="bg-amber-950/40 border border-amber-700/50 rounded p-2.5 text-xs text-amber-200 flex items-center justify-between">
          <span>Active Verification Task:</span>
          <span className="font-mono font-bold text-amber-100">{camp.open_task_id}</span>
        </div>
      )}
    </div>
  );
}
