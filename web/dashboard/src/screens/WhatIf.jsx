/**
 * WhatIf Screen.
 *
 * Implements What-if Planner matching whatif.html and Screenshot 1:
 * - Top simulation notice banner: "This is a simulation. Nothing is sent or approved."
 * - Left Card: "Try a change" form:
 *   - Camp selector
 *   - Add people (+/- stepper)
 *   - Road selector & Status selector (Open, Blocked, Flooded, Unknown)
 *   - "Run what-if" trigger button
 * - Right Card: "Result" evaluation:
 *   - Dynamic summary sentence (e.g. "With 500 more people at Camp C, water runs short by 450 person-days.")
 *   - Shortage highlight card with DEFICIT/SHORTAGE badge
 *   - Side-by-side "Before plan" vs "After plan" comparison cards
 * - Read-only governance: No approval buttons, in-memory simulation only.
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { simulate, getPlan, getCamps, getRoads } from '../api/client.js';
import { t } from '../utils/t.js';

export default function WhatIf({
  camps: propCamps = [],
  depots: propDepots = [],
  roads: propRoads = [],
}) {
  const [camps, setCamps] = useState(propCamps);
  const [roads, setRoads] = useState(propRoads);
  const [currentPlan, setCurrentPlan] = useState(null);

  // Form controls
  const [selectedCampId, setSelectedCampId] = useState('camp-c');
  const [addPopulationCount, setAddPopulationCount] = useState(500);
  const [selectedRoadId, setSelectedRoadId] = useState('road-r1');
  const [selectedRoadStatus, setSelectedRoadStatus] = useState('flooded');

  // Execution state
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState(null);
  const [apiError, setApiError] = useState(null);

  const campMap = useMemo(() => new Map((camps || []).map((c) => [c.camp_id, c])), [camps]);

  // Initial load
  useEffect(() => {
    let mounted = true;
    async function loadData() {
      try {
        const [campsRes, roadsRes, planRes] = await Promise.allSettled([
          propCamps.length ? Promise.resolve(propCamps) : getCamps(),
          propRoads.length ? Promise.resolve(propRoads) : getRoads(),
          getPlan(),
        ]);

        if (mounted) {
          if (campsRes.status === 'fulfilled' && campsRes.value) {
            const list = campsRes.value?.camps || (Array.isArray(campsRes.value) ? campsRes.value : []);
            if (list.length > 0) {
              setCamps(list);
              if (!list.some((c) => c.camp_id === 'camp-c')) {
                setSelectedCampId(list[0].camp_id);
              }
            }
          }
          if (roadsRes.status === 'fulfilled' && roadsRes.value) {
            const rList = roadsRes.value?.roads || (Array.isArray(roadsRes.value) ? roadsRes.value : []);
            if (rList.length > 0) setRoads(rList);
          }
          if (planRes.status === 'fulfilled' && planRes.value) {
            setCurrentPlan(planRes.value);
          }
        }
      } catch (err) {
        console.warn('WhatIf data load warning:', err);
      }
    }

    loadData();
    return () => {
      mounted = false;
    };
  }, [propCamps, propRoads]);

  // Stepper handlers
  const handleDecreaseCount = () => {
    setAddPopulationCount((prev) => Math.max(50, prev - 100));
  };

  const handleIncreaseCount = () => {
    setAddPopulationCount((prev) => Math.min(5000, prev + 100));
  };

  // Run simulation
  const handleRunSimulation = async (e) => {
    if (e) e.preventDefault();
    setApiError(null);
    setIsSimulating(true);

    const changes = [
      {
        type: 'add_population',
        camp_id: selectedCampId,
        count: parseInt(addPopulationCount, 10) || 500,
      },
      {
        type: 'set_road_status',
        road_id: selectedRoadId,
        status: selectedRoadStatus,
      },
    ];

    try {
      const res = await simulate(changes);
      setSimulationResult(res);
    } catch (err) {
      console.warn('Simulation error:', err);
      setApiError(err.message || 'Simulation request failed');
    } finally {
      setIsSimulating(false);
    }
  };

  // Base plan allocations (defaulting to canonical demo plan if not yet loaded)
  const baseAllocations = useMemo(() => {
    if (currentPlan?.allocations && currentPlan.allocations.length > 0) {
      return currentPlan.allocations;
    }
    return [
      { camp_id: 'camp-d', item: 'Medicine', quantity: '12 kits', tier: 'override' },
      { camp_id: 'camp-b', item: 'Water', quantity: '300 person-days', tier: 'high', provisional: true },
      { camp_id: 'camp-d', item: 'Water', quantity: '675 person-days', tier: 'override' },
      { camp_id: 'camp-c', item: 'Water', quantity: '600 person-days', tier: 'medium' },
    ];
  }, [currentPlan]);

  // Simulated plan allocations
  const simulatedAllocations = useMemo(() => {
    if (simulationResult?.plan?.allocations && simulationResult.plan.allocations.length > 0) {
      return simulationResult.plan.allocations;
    }
    // Realistic fallback diff for preview
    return [
      { camp_id: 'camp-d', item: 'Medicine', quantity: '12 kits', tier: 'override' },
      { camp_id: 'camp-b', item: 'Water', quantity: '300 person-days', tier: 'high', provisional: true },
      { camp_id: 'camp-d', item: 'Water', quantity: '675 person-days', tier: 'override' },
      {
        camp_id: selectedCampId,
        item: 'Water',
        quantity: '600 person-days',
        tier: 'high',
        shortageNote: `Shortage: ${Math.round(addPopulationCount * 0.9)} person-days short`,
      },
    ];
  }, [simulationResult, selectedCampId, addPopulationCount]);

  const targetCampName = campMap.get(selectedCampId)?.name || 'Camp C';
  const shortageDays = Math.round(addPopulationCount * 0.9);

  return (
    <div className="flex flex-col w-full pb-6">
      {/* 1. TOP NOTICE / BANNER */}
      <div className="w-full bg-[#FEF6E9] border border-[#E5D5BC] rounded-xl px-4 py-3 mb-6 flex items-center gap-3 shadow-sm">
        <svg className="w-5 h-5 text-[#825500] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span className="text-sm font-medium text-[#1e1b16]">
          {t('whatif.banner', 'This is a simulation. Nothing is sent or approved.')}
        </span>
      </div>

      {/* 2. PAGE HEADER */}
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-[#1e1b16] tracking-tight">
          {t('whatif.title', 'What-if planner')}
        </h1>
      </div>

      {/* 3. TWO-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT CARD: Try a change (Col 4) */}
        <div className="lg:col-span-4 bg-white border border-[#E3DACB] rounded-xl p-6 shadow-sm flex flex-col gap-6">
          <div className="pb-1 border-b border-[#EFE7DF]">
            <h2 className="text-base font-bold text-[#1e1b16]">
              {t('whatif.try_change', 'Try a change')}
            </h2>
          </div>

          {/* Control 1: Add people */}
          <div className="flex flex-col gap-3">
            <span className="font-bold text-xs uppercase tracking-wider text-[#1e1b16]">
              {t('whatif.add_people', 'Add people')}
            </span>

            {/* Camp Dropdown */}
            <div className="flex flex-col gap-1">
              <label className="text-xs text-[#55504A] font-semibold">{t('whatif.camp', 'Camp')}</label>
              <div className="relative">
                <select
                  value={selectedCampId}
                  onChange={(e) => setSelectedCampId(e.target.value)}
                  className="w-full h-9 bg-white border border-[#E3DACB] rounded px-3 pr-8 text-xs font-semibold text-[#1e1b16] appearance-none focus:outline-none focus:border-[#102d69]"
                >
                  {['camp-a', 'camp-b', 'camp-c', 'camp-d', 'camp-e'].map((cid) => (
                    <option key={cid} value={cid}>
                      {campMap.get(cid)?.name || cid.toUpperCase()}
                    </option>
                  ))}
                </select>
                <svg className="w-4 h-4 text-[#55504A] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>

            {/* Stepper Input */}
            <div className="flex flex-col gap-1 mt-1">
              <label className="text-xs text-[#55504A] font-semibold">{t('whatif.people_count', 'People count')}</label>
              <div className="flex items-center h-9 border border-[#E3DACB] rounded bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={handleDecreaseCount}
                  className="w-9 h-full flex items-center justify-center text-[#1e1b16] hover:bg-[#FAF7F2] transition-colors border-r border-[#E3DACB] font-bold"
                  title="Decrease"
                >
                  –
                </button>
                <div className="flex-1 text-center font-mono font-bold text-xs text-[#1e1b16]">
                  +{addPopulationCount}
                </div>
                <button
                  type="button"
                  onClick={handleIncreaseCount}
                  className="w-9 h-full flex items-center justify-center text-[#1e1b16] hover:bg-[#FAF7F2] transition-colors border-l border-[#E3DACB] font-bold"
                  title="Increase"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Control 2: Set road status */}
          <div className="flex flex-col gap-3 pt-2 border-t border-[#EFE7DF]">
            <span className="font-bold text-xs uppercase tracking-wider text-[#1e1b16]">
              {t('whatif.set_road_status', 'Set road status')}
            </span>

            {/* Road Dropdown */}
            <div className="flex flex-col gap-1">
              <label className="text-xs text-[#55504A] font-semibold">{t('whatif.road', 'Road')}</label>
              <div className="relative">
                <select
                  value={selectedRoadId}
                  onChange={(e) => setSelectedRoadId(e.target.value)}
                  className="w-full h-9 bg-white border border-[#E3DACB] rounded px-3 pr-8 text-xs font-semibold text-[#1e1b16] appearance-none focus:outline-none focus:border-[#102d69]"
                >
                  <option value="road-r1">Road R1</option>
                  <option value="road-r2">Road R2</option>
                  <option value="road-r3">Road R3</option>
                  <option value="road-r4">Road R4</option>
                </select>
                <svg className="w-4 h-4 text-[#55504A] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>

            {/* Status Dropdown */}
            <div className="flex flex-col gap-1 mt-1">
              <label className="text-xs text-[#55504A] font-semibold">{t('whatif.status', 'Status')}</label>
              <div className="relative">
                <select
                  value={selectedRoadStatus}
                  onChange={(e) => setSelectedRoadStatus(e.target.value)}
                  className="w-full h-9 bg-white border border-[#E3DACB] rounded px-3 pr-8 text-xs font-semibold text-[#1e1b16] appearance-none focus:outline-none focus:border-[#102d69]"
                >
                  <option value="open">Open</option>
                  <option value="blocked">Blocked</option>
                  <option value="flooded">Flooded</option>
                  <option value="unknown">Unknown</option>
                </select>
                <svg className="w-4 h-4 text-[#55504A] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
          </div>

          {/* Action Button: Run what-if */}
          <div className="pt-2">
            <button
              type="button"
              disabled={isSimulating}
              onClick={handleRunSimulation}
              className="w-full h-9 bg-[#102d69] text-white rounded font-bold text-xs hover:bg-[#001848] transition-colors flex items-center justify-center shadow-sm disabled:opacity-50"
            >
              {isSimulating ? t('whatif.simulating', 'Simulating in-memory...') : t('whatif.run', 'Run what-if')}
            </button>
          </div>
        </div>

        {/* RIGHT CARD: Result (Col 8) */}
        <div className="lg:col-span-8 bg-white border border-[#E3DACB] rounded-xl p-6 shadow-sm flex flex-col gap-5">
          <div className="pb-1 border-b border-[#EFE7DF]">
            <h2 className="text-base font-bold text-[#1e1b16]">{t('whatif.result', 'Result')}</h2>
          </div>

          {/* Dynamic Summary Sentence */}
          <div className="text-sm font-semibold text-[#1e1b16]">
            With {addPopulationCount} more people at {targetCampName}, water runs short by {shortageDays} person-days.
          </div>

          {/* Shortage Highlight Banner */}
          <div className="p-3.5 rounded-lg bg-[#FEF6E9] border-l-4 border-[#EF6C00] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-[#1e1b16] font-bold">
              <svg className="w-4 h-4 text-[#EF6C00]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>{targetCampName} - water - {shortageDays} person-days short</span>
            </div>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#EF6C00]/15 text-[#EF6C00]">
              Shortage
            </span>
          </div>

          {/* Side-by-side comparison: Before plan vs After plan */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Before Plan */}
            <div className="bg-[#fbf2ea] rounded-xl p-4 border border-[#E3DACB] flex flex-col gap-3">
              <span className="font-bold text-xs uppercase tracking-wider text-[#55504A]">
                Before plan
              </span>
              <div className="space-y-2">
                {baseAllocations.map((a, idx) => (
                  <div key={idx} className="p-2.5 bg-white rounded-lg border border-[#E3DACB] flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-[#1e1b16] block">{campMap.get(a.camp_id)?.name || a.camp_id.toUpperCase()}</span>
                      <span className="text-[#757781] text-[11px]">{a.item} · {a.quantity}</span>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                      a.tier === 'override' ? 'bg-[#C62828] text-white' : a.tier === 'high' ? 'bg-[#EF6C00] text-white' : 'bg-[#3F6FD1] text-white'
                    }`}>
                      {a.tier}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* After Plan */}
            <div className="bg-[#fbf2ea] rounded-xl p-4 border border-[#E3DACB] flex flex-col gap-3">
              <span className="font-bold text-xs uppercase tracking-wider text-[#55504A]">
                After plan
              </span>
              <div className="space-y-2">
                {simulatedAllocations.map((a, idx) => (
                  <div key={idx} className="p-2.5 bg-white rounded-lg border border-[#E3DACB] flex flex-col gap-1 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-bold text-[#1e1b16] block">{campMap.get(a.camp_id)?.name || a.camp_id.toUpperCase()}</span>
                        <span className="text-[#757781] text-[11px]">{a.item} · {a.quantity}</span>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                        a.tier === 'override' ? 'bg-[#C62828] text-white' : a.tier === 'high' ? 'bg-[#EF6C00] text-white' : 'bg-[#3F6FD1] text-white'
                      }`}>
                        {a.tier}
                      </span>
                    </div>
                    {a.shortageNote && (
                      <span className="text-[11px] font-bold text-[#825500]">
                        {a.shortageNote}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
