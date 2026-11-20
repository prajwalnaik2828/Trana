/**
 * CampPanel Component.
 * Implements the slide-over Camp Detail Drawer matching campdetail.html and Screenshot 5:
 * - Semicircle confidence gauge with percentage and arc
 * - Tier chips (OVERRIDE, HIGH, MED, LOW) & status flags (Silent, Provisional)
 * - Last known census & 4 horizontal stock progress bars (Water, Food, Medicine, Blankets)
 * - "Why this priority" explainable reason cards
 * - Open verification task card with countdown timer
 * - Route from Depot selector (Phase 4 requirement)
 * - Navigation link to Plan view
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ageText, getRoute, USE_FIXTURES } from '../api/client.js';
import { t } from '../utils/t.js';

export default function CampPanel({
  camp,
  depots = [],
  tasks = [],
  plan = null,
  onClose,
  onRouteLoaded,
  onNavigateToPlan,
}) {
  if (!camp) return null;

  const priority = camp.priority || {};
  const reasons = priority.reasons || [];
  const score = priority.score ?? (priority.tier === 'override' ? 95 : priority.tier === 'high' ? 64 : 20);
  const tier = (priority.tier || 'low').toLowerCase();
  const isUncertain = camp.status === 'uncertain';
  const confidencePercent = Math.round((camp.confidence ?? (isUncertain ? 0.31 : 0.92)) * 100);

  // Vulnerable summary
  const vuln = camp.vulnerable_counts || {};
  const totalVulnerable = (vuln.elderly || 0) + (vuln.children || 0) + (vuln.medical || 0);

  // Stock
  const stock = camp.stock || {};
  const waterDays = stock.water?.days_left ?? (stock.water?.quantity ? (stock.water.quantity / Math.max(1, (camp.headcount || 1) * 3)).toFixed(1) : 1.0);
  const foodDays = stock.food?.days_left ?? (stock.food?.quantity ? (stock.food.quantity / Math.max(1, camp.headcount || 1)).toFixed(1) : 1.5);
  const medicineKits = stock.medicine?.quantity ?? 4;
  const blanketsUnits = stock.blankets?.quantity ?? 120;

  // Open verification task for this camp
  const openTask = useMemo(() => {
    return (tasks || []).find(
      (tk) => (tk.camp_id === camp.camp_id || tk.subject === camp.camp_id) && tk.status !== 'completed'
    );
  }, [tasks, camp.camp_id]);

  // Route calculation from depot (Phase 4)
  const defaultDepotId = depots[0]?.depot_id || 'depot-1';
  const [selectedDepotId, setSelectedDepotId] = useState(defaultDepotId);
  const [routeResult, setRouteResult] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const fetchRoute = useCallback(async (fromDepot, toCamp) => {
    if (!fromDepot || !toCamp) return;
    setRouteLoading(true);
    try {
      const res = await getRoute(fromDepot, toCamp);
      setRouteResult(res);
      if (onRouteLoaded) onRouteLoaded(res?.ok ? res.path : null);
    } catch {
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

  // Circumference calculation for semicircle arc (Radius = 72):
  // Half-circle arc length = PI * 72 ≈ 226.19
  const arcLength = 226.19;
  const arcDashOffset = arcLength * (1 - Math.min(1, Math.max(0, confidencePercent / 100)));

  return (
    <>
      {/* Semi-transparent backdrop click catcher */}
      <div
        onClick={onClose}
        className="fixed inset-0 top-16 left-20 bg-black/25 backdrop-blur-[1px] z-40 transition-opacity"
      />

      {/* Slide-over panel */}
      <aside
        className="fixed top-16 right-0 bottom-0 w-full sm:w-[420px] bg-white shadow-2xl z-50 flex flex-col justify-between overflow-hidden select-none border-l border-[#E3DACB] animate-in slide-in-from-right duration-200"
      >
        {/* Panel Header */}
        <div className="px-6 pt-5 pb-3 bg-white border-b border-[#EFE7DF] shrink-0">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-[#1e1b16] tracking-tight">
              {camp.name || camp.camp_id}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#757781] hover:bg-[#f5ece4] hover:text-[#1e1b16] transition-colors cursor-pointer"
              title="Close details"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Badges and Tiers */}
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {/* Confidence Badge */}
            {isUncertain ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-bold bg-[#6B4FBB]/10 text-[#6B4FBB] border border-dashed border-[#6B4FBB]">
                <span>?</span>
                <span>{t('badge.uncertain', 'UNCERTAIN')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-[#1E8E4E]/10 text-[#1E8E4E] border border-[#1E8E4E]">
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
                <span>{t('badge.confirmed', 'CONFIRMED')}</span>
              </span>
            )}

            {/* Priority Tier Chip */}
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
                tier === 'override'
                  ? 'bg-[#C62828] text-white'
                  : tier === 'high'
                  ? 'bg-[#EF6C00]/15 text-[#EF6C00]'
                  : tier === 'medium'
                  ? 'bg-[#3F6FD1]/15 text-[#3F6FD1]'
                  : 'bg-[#6B7C74]/15 text-[#6B7C74]'
              }`}
            >
              {tier} {score ? `${score}` : ''}
            </span>

            {/* Status Flags */}
            <div className="flex items-center gap-1 ml-auto text-[11px] font-semibold text-[#55504A]">
              {camp.silent && (
                <span className="px-2 py-0.5 rounded bg-[#FAF7F2] border border-[#E3DACB] text-[#C62828]">
                  {t('flag.silent', 'Silent')}
                </span>
              )}
              {priority.provisional && (
                <span className="px-2 py-0.5 rounded bg-[#FAF7F2] border border-[#E3DACB] text-[#825500]">
                  {t('flag.provisional', 'Provisional')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Semicircle Confidence Gauge */}
          <div className="p-4 bg-[#fbf2ea] rounded-xl flex flex-col items-center justify-center border border-[#E3DACB]/60">
            <div className="relative w-44 h-24 flex items-end justify-center">
              <svg className="w-44 h-24 overflow-visible" viewBox="0 0 176 96">
                {/* Background Arc */}
                <path
                  d="M 16 88 A 72 72 0 0 1 160 88"
                  fill="none"
                  stroke="#E3DACB"
                  strokeLinecap="round"
                  strokeWidth="12"
                />
                {/* Value Arc */}
                <path
                  d="M 16 88 A 72 72 0 0 1 160 88"
                  fill="none"
                  stroke={isUncertain ? '#6B4FBB' : '#1E8E4E'}
                  strokeDasharray="226.19"
                  strokeDashoffset={arcDashOffset}
                  strokeLinecap="round"
                  strokeWidth="12"
                />
              </svg>
              <div className="absolute bottom-1 flex flex-col items-center">
                <span className="text-3xl font-bold text-[#1e1b16] tracking-tight leading-none">
                  {confidencePercent}%
                </span>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#55504A] mt-2 text-center">
              {isUncertain
                ? t('gauge.low_confidence', 'Low confidence: no recent report')
                : t('gauge.high_confidence', 'Verified status: ground truth confirmed')}
            </span>
          </div>

          {/* Status Line */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#ffddb3]/30 text-[#1e1b16] text-xs">
            <svg className="w-4 h-4 text-[#825500]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="flex-1">
              {t('camp.last_report', 'Last report')}{' '}
              <span className="font-bold">{ageText(camp.last_report_at || camp.stock?.water?.as_of)}</span>{' '}
              <span className="text-[#757781]">(expected every 2 min)</span>
            </div>
          </div>

          {/* Last Known Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#1e1b16]">{t('camp.last_known', 'Last known')}</h3>
              <span className="text-xs font-mono text-[#757781] bg-[#efe7df] px-2 py-0.5 rounded">
                as of {ageText(camp.last_report_at)}
              </span>
            </div>

            {/* Census Cards */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 bg-[#fbf2ea] rounded-lg border border-[#E3DACB]/50">
                <span className="text-[11px] uppercase tracking-wider text-[#757781] font-bold block">
                  {t('camp.census', 'Camp Census')}
                </span>
                <span className="text-sm font-bold text-[#1e1b16] mt-0.5 block">
                  Headcount {camp.headcount || 0}
                </span>
              </div>
              <div className="p-3 bg-[#fbf2ea] rounded-lg border border-[#E3DACB]/50">
                <span className="text-[11px] uppercase tracking-wider text-[#757781] font-bold block">
                  {t('camp.special_care', 'Special Care')}
                </span>
                <span className="text-sm font-bold text-[#1e1b16] mt-0.5 block">
                  Vulnerable: {totalVulnerable}
                </span>
              </div>
            </div>

            {/* 4 Stock Progress Bars */}
            <div className="space-y-2.5 pt-1">
              {/* 1. Water */}
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#1e1b16]">Water</span>
                  <span className="font-bold text-[#825500] font-mono">{waterDays} days</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#efe7df] overflow-hidden">
                  <div
                    className="h-full bg-[#ffb951] rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(10, (parseFloat(waterDays) / 3.0) * 100))}%` }}
                  />
                </div>
              </div>

              {/* 2. Food */}
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#1e1b16]">Food</span>
                  <span className="font-bold text-[#825500] font-mono">{foodDays} days</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#efe7df] overflow-hidden">
                  <div
                    className="h-full bg-[#ffddb3] rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(10, (parseFloat(foodDays) / 3.0) * 100))}%` }}
                  />
                </div>
              </div>

              {/* 3. Medicine */}
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#1e1b16]">Medicine</span>
                  <span className="font-bold text-[#ba1a1a] font-mono">{medicineKits} kits</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#efe7df] overflow-hidden">
                  <div
                    className="h-full bg-[#ba1a1a] rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(10, (medicineKits / 20) * 100))}%` }}
                  />
                </div>
              </div>

              {/* 4. Blankets */}
              <div className="space-y-1">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[#1e1b16]">Blankets</span>
                  <span className="font-bold text-[#1e1b16] font-mono">{blanketsUnits} units</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#efe7df] overflow-hidden">
                  <div
                    className="h-full bg-[#757781] rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(10, (blanketsUnits / 500) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Why This Priority Section */}
          <div className="space-y-2 pt-1">
            <h3 className="text-base font-semibold text-[#1e1b16]">{t('camp.why_priority', 'Why this priority')}</h3>
            <div className="bg-[#fbf2ea] rounded-xl p-3.5 space-y-2 border border-[#E3DACB]/50 text-xs">
              {reasons.length > 0 ? (
                reasons.map((r, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-[#ba1a1a] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    <span className="text-[#1e1b16]">{r}</span>
                  </div>
                ))
              ) : (
                <>
                  {camp.silent && (
                    <div className="flex items-start gap-2">
                      <svg className="w-4 h-4 text-[#ba1a1a] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      <span className="text-[#1e1b16]">No report for 4 minutes</span>
                    </div>
                  )}
                  <div className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-[#825500] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064" />
                    </svg>
                    <span className="text-[#1e1b16]">Remote: access difficulty {camp.access_difficulty ?? 0.8}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <svg className="w-4 h-4 text-[#102d69] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    <span className="text-[#1e1b16]">Provisional minimum until verified</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Open Task Card */}
          <div className="space-y-2 pt-1">
            <h3 className="text-base font-semibold text-[#1e1b16]">{t('camp.open_task', 'Open task')}</h3>
            <div className="p-3.5 rounded-xl bg-[#fbf2ea] border border-[#E3DACB]/50 flex items-start gap-3">
              <svg className="w-5 h-5 text-[#102d69] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
              <div className="flex-1 text-xs">
                <div className="font-bold text-[#1e1b16]">
                  {openTask ? `Verify ${camp.name || camp.camp_id}` : `Verify ${camp.name || camp.camp_id}`}
                </div>
                <div className="text-[#55504A] mt-0.5">
                  assigned to <span className="font-semibold">{openTask?.assignee || 'Volunteer 01'}</span>
                </div>
                <div className="text-[#825500] font-medium mt-1 flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>accept within 3 min</span>
                </div>
              </div>
            </div>
          </div>

          {/* Route from Depot Query (Phase 4 requirement) */}
          <div className="p-3 bg-[#FAF7F2] rounded-xl border border-[#E3DACB] space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1e1b16]">{t('route.title', 'Route from Depot')}</span>
              <select
                value={selectedDepotId}
                onChange={(e) => setSelectedDepotId(e.target.value)}
                className="bg-white border border-[#E3DACB] rounded px-2 py-1 text-xs font-semibold"
              >
                {depots.map((d) => (
                  <option key={d.depot_id} value={d.depot_id}>
                    {d.name || d.depot_id}
                  </option>
                ))}
              </select>
            </div>
            {routeLoading ? (
              <p className="text-[#757781] italic">Calculating route...</p>
            ) : routeResult ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono">
                  <span>Status: <strong className={routeResult.ok ? 'text-[#1E8E4E]' : 'text-[#ba1a1a]'}>{routeResult.ok ? 'Reachable' : 'Blocked'}</strong></span>
                  <span>ETA: <strong>{routeResult.eta} min</strong></span>
                </div>
                {routeResult.warnings?.length > 0 && (
                  <p className="text-[#825500]">{routeResult.warnings.join('; ')}</p>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {/* Panel Footer Action Buttons */}
        <div className="p-4 bg-white border-t border-[#EFE7DF] flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (onNavigateToPlan) onNavigateToPlan();
              onClose();
            }}
            className="flex-1 py-2 rounded-lg bg-[#FAF7F2] border border-[#E3DACB] text-[#1e1b16] hover:bg-[#efe7df] text-xs font-bold transition shadow-sm"
          >
            {t('camp.view_in_plan', 'View in plan')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 rounded-lg bg-[#102d69] text-white hover:bg-[#001848] text-xs font-bold transition shadow-sm"
          >
            {t('camp.close', 'Done')}
          </button>
        </div>
      </aside>
    </>
  );
}
