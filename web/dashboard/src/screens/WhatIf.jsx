/**
 * WhatIf Screen.
 *
 * Interactive what-if simulation tool for command coordinators.
 * Evaluates hypothetical changes (e.g. population surges, road closures) against
 * the current state, calls POST /api/simulate, and compares against the real plan.
 *
 * Strictly adheres to humanitarian governance:
 * - Shows prominent banner: "WHAT-IF: simulated, not stored, cannot be approved"
 * - Does not persist any events or state changes
 * - Does not render any approval controls (read-only plan view)
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  simulate,
  getPlan,
  getCamps,
  getDepots,
  getRoads,
  USE_FIXTURES,
} from '../api/client.js';
import PlanTable from '../components/PlanTable.jsx';
import { computePlanDiff } from '../utils/planDiff.js';

const ROAD_STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'flooded', label: 'Flooded' },
  { value: 'unknown', label: 'Unknown' },
];

const DEFAULT_ROADS = [
  'road-r1', 'road-r2', 'road-r3', 'road-r4', 'road-r5',
  'road-r6', 'road-r7', 'road-r8', 'road-r9',
];

export default function WhatIf({
  camps: propCamps = [],
  depots: propDepots = [],
  roads: propRoads = [],
}) {
  // Loaded data state
  const [camps, setCamps] = useState(propCamps);
  const [depots, setDepots] = useState(propDepots);
  const [roads, setRoads] = useState(propRoads);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [initialLoading, setInitialLoading] = useState(true);

  // Simulation form state
  const [changes, setChanges] = useState([
    {
      id: 'ch-1',
      type: 'add_population',
      camp_id: 'camp-c',
      count: 500,
      road_id: 'road-r1',
      status: 'blocked',
    },
  ]);

  // Simulation execution state
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState(null);
  const [apiError, setApiError] = useState(null);

  // Lookups
  const campMap = useMemo(() => new Map((camps || []).map((c) => [c.camp_id, c])), [camps]);

  // Available road IDs
  const roadOptions = useMemo(() => {
    const list = [...(roads || []).map((r) => r.road_id || r.id).filter(Boolean)];
    DEFAULT_ROADS.forEach((dr) => {
      if (!list.includes(dr)) list.push(dr);
    });
    return list;
  }, [roads]);

  // Initial data loading
  useEffect(() => {
    let mounted = true;

    async function loadData() {
      try {
        const [campsRes, depotsRes, roadsRes, planRes] = await Promise.allSettled([
          propCamps.length ? Promise.resolve(propCamps) : getCamps(),
          propDepots.length ? Promise.resolve(propDepots) : getDepots(),
          propRoads.length ? Promise.resolve(propRoads) : getRoads(),
          getPlan(),
        ]);

        if (mounted) {
          if (campsRes.status === 'fulfilled' && campsRes.value) {
            setCamps(campsRes.value);
            // Default camp if unset
            if (campsRes.value.length > 0) {
              setChanges((prev) =>
                prev.map((ch) =>
                  !ch.camp_id ? { ...ch, camp_id: campsRes.value[0].camp_id } : ch
                )
              );
            }
          }
          if (depotsRes.status === 'fulfilled' && depotsRes.value) {
            setDepots(depotsRes.value);
          }
          if (roadsRes.status === 'fulfilled' && roadsRes.value) {
            setRoads(roadsRes.value);
          }
          if (planRes.status === 'fulfilled' && planRes.value) {
            setCurrentPlan(planRes.value);
          }
          setInitialLoading(false);
        }
      } catch (err) {
        if (mounted) setInitialLoading(false);
      }
    }

    loadData();
    return () => {
      mounted = false;
    };
  }, [propCamps, propDepots, propRoads]);

  // Row manipulation handlers
  const handleAddChange = () => {
    const newId = `ch-${Date.now()}`;
    const defaultCamp = camps[0]?.camp_id || 'camp-c';
    const defaultRoad = roadOptions[0] || 'road-r1';
    setChanges((prev) => [
      ...prev,
      {
        id: newId,
        type: 'add_population',
        camp_id: defaultCamp,
        count: 500,
        road_id: defaultRoad,
        status: 'blocked',
      },
    ]);
  };

  const handleRemoveChange = (index) => {
    if (changes.length <= 1) return;
    setChanges((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateChange = (index, field, value) => {
    setChanges((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  // Run simulation
  const handleRunSimulation = async (e) => {
    e.preventDefault();
    if (USE_FIXTURES) return;

    setApiError(null);
    setIsSimulating(true);

    // Format changes matching SimulateRequest schema exactly
    const payloadChanges = changes.map((ch) => {
      if (ch.type === 'add_population') {
        return {
          type: 'add_population',
          camp_id: ch.camp_id,
          count: parseInt(ch.count, 10) || 1,
        };
      } else {
        return {
          type: 'set_road_status',
          road_id: ch.road_id,
          status: ch.status,
        };
      }
    });

    try {
      const res = await simulate(payloadChanges);
      setSimulationResult(res);
    } catch (err) {
      setApiError({
        message: err.message || 'Simulation request failed',
        details: err.details || {},
      });
      setSimulationResult(null);
    } finally {
      setIsSimulating(false);
    }
  };

  // Compute client-side diff between real plan and simulated plan
  const planDiff = useMemo(() => {
    if (!currentPlan || !simulationResult?.plan) return null;
    return computePlanDiff(currentPlan, simulationResult.plan, campMap);
  }, [currentPlan, simulationResult?.plan, campMap]);

  if (initialLoading) {
    return (
      <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-8 text-center text-slate-400 max-w-4xl mx-auto my-6">
        <p className="text-sm">Loading camps, roads, and active plan...</p>
      </div>
    );
  }

  return (
    <div className="py-4 px-2 space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 shadow flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-white">What-If Scenario Planner</h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-600">
              Simulation Sandbox
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Test hypothetical population surges or road closures to preview how the allocation engine responds.
            Changes are calculated in memory and never stored in the append-only event stream.
          </p>
        </div>
        <div className="text-right text-xs text-slate-400">
          <div>Current Plan: <span className="font-mono text-slate-200">{currentPlan?.plan_id || 'None'}</span></div>
          <div>State Version: <span className="font-mono text-slate-200">{currentPlan?.state_version || 'sv-0001'}</span></div>
        </div>
      </div>

      {/* Simulation Form Card */}
      <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 shadow space-y-4">
        <div className="flex items-center justify-between border-b border-slate-700/80 pb-3">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">
            Hypothetical Changes ({changes.length})
          </h2>
          <button
            type="button"
            onClick={handleAddChange}
            className="text-xs px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-sky-300 hover:text-white font-medium border border-slate-600 transition flex items-center gap-1"
          >
            <span>+ Add Change</span>
          </button>
        </div>

        <form onSubmit={handleRunSimulation} className="space-y-4">
          <div className="space-y-3">
            {changes.map((item, idx) => (
              <div
                key={item.id || idx}
                className="bg-slate-900/60 border border-slate-700/60 rounded-lg p-3 flex flex-wrap items-center gap-3"
              >
                <div className="flex items-center gap-2 min-w-[200px] flex-1">
                  <label className="text-xs text-slate-400 font-medium whitespace-nowrap">
                    Change #{idx + 1}:
                  </label>
                  <select
                    value={item.type}
                    onChange={(e) => handleUpdateChange(idx, 'type', e.target.value)}
                    className="bg-slate-800 border border-slate-600 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 w-full"
                  >
                    <option value="add_population">Add Population</option>
                    <option value="set_road_status">Set Road Status</option>
                  </select>
                </div>

                {item.type === 'add_population' ? (
                  <>
                    <div className="flex items-center gap-2 min-w-[180px] flex-1">
                      <label className="text-xs text-slate-400 whitespace-nowrap">Camp:</label>
                      <select
                        value={item.camp_id}
                        onChange={(e) => handleUpdateChange(idx, 'camp_id', e.target.value)}
                        className="bg-slate-800 border border-slate-600 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 w-full font-mono"
                      >
                        {camps.map((c) => (
                          <option key={c.camp_id} value={c.camp_id}>
                            {c.name ? `${c.name} (${c.camp_id})` : c.camp_id}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2 min-w-[140px]">
                      <label className="text-xs text-slate-400 whitespace-nowrap">+ Count:</label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={item.count}
                        onChange={(e) =>
                          handleUpdateChange(idx, 'count', Math.max(1, parseInt(e.target.value, 10) || 1))
                        }
                        className="bg-slate-800 border border-slate-600 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 w-28 font-mono"
                        required
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-2 min-w-[180px] flex-1">
                      <label className="text-xs text-slate-400 whitespace-nowrap">Road:</label>
                      <select
                        value={item.road_id}
                        onChange={(e) => handleUpdateChange(idx, 'road_id', e.target.value)}
                        className="bg-slate-800 border border-slate-600 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 w-full font-mono"
                      >
                        {roadOptions.map((rid) => (
                          <option key={rid} value={rid}>
                            {rid}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2 min-w-[140px]">
                      <label className="text-xs text-slate-400 whitespace-nowrap">Status:</label>
                      <select
                        value={item.status}
                        onChange={(e) => handleUpdateChange(idx, 'status', e.target.value)}
                        className="bg-slate-800 border border-slate-600 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                      >
                        {ROAD_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {changes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveChange(idx)}
                    title="Remove this change"
                    className="text-slate-500 hover:text-rose-400 text-xs px-2 py-1 rounded bg-slate-800/80 border border-slate-700 hover:border-rose-600 transition"
                  >
                    ✕ Remove
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-700/60">
            <span className="text-[11px] text-slate-400 italic">
              * Evaluates synthetic events in memory. Real event stream is untouched.
            </span>

            {USE_FIXTURES ? (
              <div className="flex items-center gap-2">
                <button
                  disabled
                  title="not available in fixture mode"
                  className="px-4 py-2 text-xs font-semibold rounded bg-slate-700 text-slate-500 border border-slate-600 cursor-not-allowed"
                >
                  Run what-if (Disabled)
                </button>
                <span className="text-[11px] text-amber-400 italic">
                  (not available in fixture mode)
                </span>
              </div>
            ) : (
              <button
                type="submit"
                disabled={isSimulating}
                className="px-5 py-2 text-xs font-bold rounded bg-sky-600 hover:bg-sky-500 text-white transition disabled:opacity-50 disabled:cursor-not-allowed shadow flex items-center gap-2"
              >
                {isSimulating ? (
                  <>
                    <svg className="animate-spin h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Simulating Scenario...</span>
                  </>
                ) : (
                  <span>Run what-if</span>
                )}
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Validation or API Error Banner */}
      {apiError && (
        <div className="bg-rose-950/80 border border-rose-600 text-rose-200 rounded-lg p-4 space-y-1 shadow">
          <div className="font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 text-rose-300">
            <span>Validation Error</span>
          </div>
          <p className="text-xs">{apiError.message}</p>
          {apiError.details && Object.keys(apiError.details).length > 0 && (
            <pre className="text-[10px] bg-black/40 p-2 rounded text-rose-300 overflow-x-auto font-mono mt-1">
              {JSON.stringify(apiError.details, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* Results Section */}
      {simulationResult && (
        <div className="space-y-6 pt-2">
          {/* Prominent Required WHAT-IF Banner */}
          <div className="bg-amber-950/80 border-2 border-amber-500/90 rounded-lg p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-amber-200 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="text-2xl leading-none">⚠️</span>
              <div>
                <div className="font-black text-sm uppercase tracking-wider text-amber-300">
                  WHAT-IF: simulated, not stored, cannot be approved
                </div>
                <p className="text-xs text-amber-200/90 mt-0.5">
                  This allocation plan is a hypothetical projection calculated in memory. No events were appended to the audit log, and this plan cannot be approved by the coordinator.
                </p>
              </div>
            </div>
            <span className="shrink-0 px-3 py-1 bg-amber-900 border border-amber-600 rounded text-[11px] font-bold text-amber-100 uppercase tracking-wide">
              Hypothetical Simulation
            </span>
          </div>

          {/* Plan Comparison Section (Client-Side Diff) */}
          <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 shadow space-y-4">
            <div className="border-b border-slate-700/80 pb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Plan Comparison (Current Plan vs Simulated Plan)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Client-side evaluation showing per-camp and per-item differences caused by the hypothetical changes.
                </p>
              </div>
              <div className="text-xs text-slate-400 font-mono">
                Simulated ID: <span className="text-sky-300">{simulationResult.plan.plan_id}</span>
              </div>
            </div>

            {/* Quantity Changes Table */}
            {planDiff?.quantityChanges && planDiff.quantityChanges.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-700 uppercase text-[11px]">
                      <th className="py-2 px-3">Camp</th>
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-3 text-right">Current Allocation</th>
                      <th className="py-2 px-3 text-right">Simulated Allocation</th>
                      <th className="py-2 px-3 text-right">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/50">
                    {planDiff.quantityChanges.map((qc, idx) => (
                      <tr key={idx} className="hover:bg-slate-700/30">
                        <td className="py-2.5 px-3 font-semibold text-slate-200">
                          {qc.camp_name || qc.camp_id}
                        </td>
                        <td className="py-2.5 px-3 capitalize text-slate-300">{qc.item}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          {qc.before.toLocaleString()} {qc.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-300">
                          {qc.after.toLocaleString()} {qc.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {qc.diff > 0 ? (
                            <span className="text-emerald-400">+{qc.diff.toLocaleString()} {qc.unit}</span>
                          ) : qc.diff < 0 ? (
                            <span className="text-rose-400">{qc.diff.toLocaleString()} {qc.unit}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-slate-400 italic bg-slate-900/40 p-3 rounded border border-slate-800">
                No allocation quantity changes observed between the current plan and this simulated plan.
              </div>
            )}

            {/* Added and Removed Lines if any */}
            {(planDiff?.linesAdded?.length > 0 || planDiff?.linesRemoved?.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2">
                {planDiff.linesAdded.length > 0 && (
                  <div className="bg-emerald-950/40 border border-emerald-800/60 rounded p-3 text-emerald-200">
                    <span className="font-bold text-[10px] uppercase tracking-wider text-emerald-400">
                      Newly Added Allocations:
                    </span>
                    <ul className="list-disc list-inside space-y-1 mt-1 text-[11px]">
                      {planDiff.linesAdded.map((a, idx) => (
                        <li key={idx}>
                          {a.camp_name}: <strong>+{a.quantity.toLocaleString()} {a.unit}</strong> ({a.item})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {planDiff.linesRemoved.length > 0 && (
                  <div className="bg-rose-950/40 border border-rose-800/60 rounded p-3 text-rose-200">
                    <span className="font-bold text-[10px] uppercase tracking-wider text-rose-400">
                      Removed Allocations:
                    </span>
                    <ul className="list-disc list-inside space-y-1 mt-1 text-[11px]">
                      {planDiff.linesRemoved.map((a, idx) => (
                        <li key={idx}>
                          {a.camp_name}: -{a.quantity.toLocaleString()} {a.unit} ({a.item})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Shortages Section */}
          {simulationResult.shortages && simulationResult.shortages.length > 0 && (
            <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 shadow space-y-3">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Simulated Supply Shortages ({simulationResult.shortages.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-700 uppercase text-[11px]">
                      <th className="py-2 px-3">Camp</th>
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-3 text-right">Shortage Gap</th>
                      <th className="py-2 px-3">Unit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/50">
                    {simulationResult.shortages.map((s, idx) => (
                      <tr key={idx} className="hover:bg-slate-700/30">
                        <td className="py-2.5 px-3 font-semibold text-slate-200">
                          {campMap.get(s.camp_id)?.name || s.camp_id}
                        </td>
                        <td className="py-2.5 px-3 capitalize text-slate-300">{s.item}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-400">
                          {s.gap.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{s.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Simulated Plan Table (Read-Only, no ApproveBar) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
                Full Simulated Plan Details
              </h3>
              <span className="text-xs text-slate-500 italic">
                Read-Only (Cannot be approved)
              </span>
            </div>
            <PlanTable
              plan={simulationResult.plan}
              camps={camps}
              depots={depots}
              readOnly={true}
            />
          </div>
        </div>
      )}
    </div>
  );
}
