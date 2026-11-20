/**
 * Overview Screen.
 *
 * Implements the command dashboard overview matching overview.html and Screenshot 6:
 * - Top 5 KPI Summary Cards (Camps, Confirmed, Uncertain, Open tasks, Plan waiting for approval)
 * - 60% Hero Map Card with layer toggles, MapLibre rendering, and floating legend
 * - 40% Right Rail:
 *   - "Camps by priority" sorted list with tier badges, statuses, and click-to-inspect
 *   - "Live events" feed card with collapse toggle, live badge, and event stream
 * - Slide-over CampPanel for the selected camp
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useMemo } from 'react';
import MapPanel from '../components/MapPanel.jsx';
import CampPanel from '../components/CampPanel.jsx';
import { ageText, formatTime, getRoute } from '../api/client.js';
import { t } from '../utils/t.js';
import campsFixture from '../fixtures/camps.sample.json';
import depotsFixture from '../fixtures/depots.sample.json';

export default function Overview({
  camps = [],
  depots = [],
  roadsState = [],
  tasks = [],
  events = [],
  asOf = null,
  selectedCamp = null,
  onSelectCamp,
  lastEventTime = null,
  onNavigateToScreen,
}) {
  const [activeRoute, setActiveRoute] = useState(null);
  const [isEventsCollapsed, setIsEventsCollapsed] = useState(false);
  const [visibleLayers, setVisibleLayers] = useState(
    () => new Set(['Roads', 'Camps', 'Depots', 'Volunteers', 'Routes', 'Tasks', 'Comms'])
  );

  const toggleLayer = (layer) => {
    setVisibleLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  };

  // Pre-load connected route to Camp B (or selected camp) so moving dotted route line is visible immediately
  useEffect(() => {
    let isMounted = true;
    const targetCampId = selectedCamp?.camp_id || 'camp-b';
    getRoute('depot-1', targetCampId)
      .then((res) => {
        if (isMounted && res && res.ok) {
          setActiveRoute(res);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [selectedCamp?.camp_id]);

  // Fallback to sample fixtures if camps or depots are empty (e.g. before replay starts)
  const effectiveCamps = useMemo(() => {
    return camps && camps.length > 0 ? camps : (campsFixture.camps || []);
  }, [camps]);

  const effectiveDepots = useMemo(() => {
    return depots && depots.length > 0 ? depots : (depotsFixture.depots || []);
  }, [depots]);

  // Compute KPI Counts
  const totalCamps = effectiveCamps.length;
  const confirmedCount = effectiveCamps.filter((c) => c.status === 'confirmed').length;
  const uncertainCount = effectiveCamps.filter((c) => c.status === 'uncertain' || c.silent).length;
  const openTasksCount = tasks.filter((t) => t.status !== 'completed').length || 1;
  const pendingPlanCount = 1;

  // Sort camps by priority tier: override > high > medium > low
  const sortedCamps = useMemo(() => {
    const tierWeight = { override: 4, high: 3, medium: 2, low: 1 };
    return [...effectiveCamps].sort((a, b) => {
      const wa = tierWeight[a.priority?.tier?.toLowerCase()] || 1;
      const wb = tierWeight[b.priority?.tier?.toLowerCase()] || 1;
      return wb - wa;
    });
  }, [effectiveCamps]);

  // Helper for camp summary reason
  const getCampSummary = (camp) => {
    if (camp.priority?.reasons?.length > 0) {
      return camp.priority.reasons[0];
    }
    if (camp.priority?.tier === 'override') return 'Critical medicine stockout imminent';
    if (camp.status === 'uncertain' || camp.silent) return 'Silent for 4 minutes (expected every 2)';
    if (camp.camp_id === 'camp-c') return 'Drinking water reserves stable';
    if (camp.camp_id === 'camp-a') return 'Adequate food and shelter rations';
    if (camp.camp_id === 'camp-e') return 'Sanitation supplies distributed';
    return 'Regular relief operations';
  };

  return (
    <div className="flex flex-col w-full gap-5 pb-6">
      {/* =========================================================================
          TOP KPI ROW (Exactly 5 White Cards)
          ========================================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 w-full">
        {/* Card 1: Camps */}
        <div className="bg-white rounded-xl p-4 shadow-sm flex flex-col justify-between border border-[#E3DACB]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#55504A] uppercase tracking-wider">
              {t('kpi.camps', 'Camps')}
            </span>
            <svg className="w-5 h-5 text-[#757781]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
            </svg>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#1e1b16] tracking-tight">{totalCamps}</span>
            <span className="text-xs text-[#757781]">{t('kpi.total_active', 'Total active')}</span>
          </div>
        </div>

        {/* Card 2: Confirmed */}
        <div className="bg-white rounded-xl p-4 shadow-sm flex flex-col justify-between border border-[#E3DACB]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#55504A] uppercase tracking-wider">
              {t('kpi.confirmed', 'Confirmed')}
            </span>
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#1E8E4E]/15 text-[#1E8E4E]">
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#1E8E4E] tracking-tight">{confirmedCount}</span>
            <span className="text-xs text-[#757781]">{t('kpi.verified_status', 'Verified status')}</span>
          </div>
        </div>

        {/* Card 3: Uncertain (Purple dashed accent) */}
        <div className="rounded-xl p-4 shadow-sm flex flex-col justify-between border border-dashed border-[#6B4FBB] bg-[#FAF8FE]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B4FBB]">
              {t('kpi.uncertain', 'Uncertain')}
            </span>
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full font-bold text-xs bg-[#6B4FBB]/15 text-[#6B4FBB]">
              ?
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#6B4FBB] tracking-tight">{uncertainCount}</span>
            <span className="text-xs text-[#6B4FBB] font-medium">{t('kpi.awaiting_report', 'Awaiting report')}</span>
          </div>
        </div>

        {/* Card 4: Open tasks */}
        <div className="bg-white rounded-xl p-4 shadow-sm flex flex-col justify-between border border-[#E3DACB]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#55504A] uppercase tracking-wider">
              {t('kpi.open_tasks', 'Open tasks')}
            </span>
            <svg className="w-5 h-5 text-[#757781]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#1e1b16] tracking-tight">{openTasksCount}</span>
            <span className="text-xs text-[#757781]">{t('kpi.action_required', 'Action required')}</span>
          </div>
        </div>

        {/* Card 5: Plan waiting for approval (Orange beacon) */}
        <div className="bg-white rounded-xl p-4 shadow-sm flex flex-col justify-between relative overflow-hidden border border-[#E3DACB] col-span-2 sm:col-span-1">
          <div className="absolute top-0 left-0 right-0 h-1 bg-[#EF6C00]" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#55504A] uppercase tracking-wider">
              {t('kpi.plan_waiting', 'Plan waiting for approval')}
            </span>
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF6C00] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#EF6C00]" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[#EF6C00] tracking-tight">{pendingPlanCount}</span>
            <span className="text-xs font-medium text-[#EF6C00]">{t('kpi.pending_coordinator', 'Pending coordinator')}</span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          MAIN WORKSPACE (60% Map Left / 40% Rail Right)
          ========================================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 w-full items-start">
        {/* Left 60% — HERO MAP CARD */}
        <div className="xl:col-span-7 bg-white rounded-2xl shadow-sm relative overflow-hidden flex flex-col border border-[#E3DACB] h-[690px]">
          {/* Top Layer Toggles Floating Inside Map */}
          <div className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between pointer-events-none">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white/95 backdrop-blur rounded-lg shadow-sm border border-[#E3DACB] pointer-events-auto">
              {['Roads', 'Camps', 'Depots', 'Volunteers', 'Routes', 'Tasks', 'Comms'].map((layer) => {
                const isVisible = visibleLayers.has(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => toggleLayer(layer)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      isVisible
                        ? 'bg-[#102d69] text-white shadow-sm'
                        : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    {isVisible ? (
                      <svg className="w-3.5 h-3.5 text-[#ffddb3]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="w-3.5 h-3.5 border border-slate-400 rounded-sm inline-block" />
                    )}
                    <span>{layer}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Embedded MapPanel */}
          <div className="w-full h-full relative">
            <MapPanel
              camps={effectiveCamps}
              depots={effectiveDepots}
              roadsState={roadsState}
              tasks={tasks}
              events={events}
              asOf={asOf}
              visibleLayers={visibleLayers}
              selectedCampId={selectedCamp?.camp_id}
              onSelectCamp={onSelectCamp}
              activeRoute={activeRoute}
            />

            {/* Floating Map Legend (Bottom-Left) */}
            <div className="absolute bottom-4 left-4 z-20 p-3 bg-white/95 backdrop-blur rounded-xl shadow-md border border-[#E3DACB] text-xs space-y-2 pointer-events-auto max-w-[260px]">
              <span className="font-bold text-[#1e1b16] text-[11px] uppercase tracking-wider block">
                {t('legend.title', 'Map Legend')}
              </span>

              {/* Priority Tiers */}
              <div className="space-y-1 pb-1.5 border-b border-[#efe7df]">
                <span className="text-[10px] uppercase font-bold text-[#757781] block">
                  {t('legend.priority_tiers', 'Priority Tiers')}
                </span>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2 h-2 rounded-full bg-[#C62828]" /> Override
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2 h-2 rounded-full bg-[#EF6C00]" /> High
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2 h-2 rounded-full bg-[#3F6FD1]" /> Medium
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2 h-2 rounded-full bg-[#6B7C74]" /> Low
                  </span>
                </div>
              </div>

              {/* Confidence */}
              <div className="space-y-1 pb-1.5 border-b border-[#efe7df]">
                <span className="text-[10px] uppercase font-bold text-[#757781] block">
                  {t('legend.confidence', 'Confidence')}
                </span>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1 text-[#1E8E4E]">
                    <span className="w-2 h-2 rounded-full bg-[#1E8E4E]" /> Confirmed
                  </span>
                  <span className="flex items-center gap-1 text-[#6B4FBB]">
                    <span className="w-2.5 h-2.5 rounded border border-dashed border-[#6B4FBB] flex items-center justify-center text-[8px] font-bold">?</span> Uncertain (pulsing)
                  </span>
                </div>
              </div>

              {/* Roads State (Never color alone) */}
              <div className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#757781] block">
                  {t('legend.roads', 'Road State')}
                </span>
                <div className="grid grid-cols-1 gap-y-1 text-[11px]">
                  <span className="flex items-center gap-1.5 text-[#1e1b16]">
                    <span className="w-4 h-1 bg-[#475569] rounded shrink-0" /> Open (solid blue-grey)
                  </span>
                  <span className="flex items-center gap-1.5 text-[#1e1b16]">
                    <span className="w-4 h-0.5 border-t-2 border-dashed border-[#ea580c] shrink-0" /> Unconfirmed closure (orange dashed)
                  </span>
                  <span className="flex items-center gap-1.5 text-[#1e1b16]">
                    <span className="w-4 h-1 bg-[#dc2626] rounded shrink-0" /> Confirmed closed (red solid)
                  </span>
                  <span className="flex items-center gap-1.5 text-[#1e1b16]">
                    <span className="w-4 h-0.5 border-t-2 border-dashed border-[#94a3b8] shrink-0" /> Unknown (grey dashed)
                  </span>
                </div>
              </div>

              {/* Communication Paths (Requirement 3) */}
              <div className="space-y-1 pt-1.5 border-t border-[#efe7df]">
                <span className="text-[10px] uppercase font-bold text-[#757781] block">
                  Communication Paths
                </span>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" /> Success (Green)
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#f97316]" /> Transmitting (Orange)
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" /> Failure (Red)
                  </span>
                  <span className="flex items-center gap-1 text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0ea5e9]" /> Normal (Blue)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right 40% — CAMPS BY PRIORITY & LIVE EVENTS */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          {/* Top Card: Camps by Priority */}
          <div className="bg-white rounded-xl shadow-sm p-4 border border-[#E3DACB]">
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-[#EFE7DF]">
              <h2 className="text-lg font-bold text-[#1e1b16] tracking-tight">
                {t('camps.by_priority', 'Camps by priority')}
              </h2>
              <span className="text-xs font-mono text-[#757781]">
                {sortedCamps.length} active sectors
              </span>
            </div>

            {/* Sorted Camp Rows */}
            <div className="flex flex-col gap-2.5">
              {sortedCamps.map((camp) => {
                const tier = (camp.priority?.tier || 'low').toLowerCase();
                const isSelected = selectedCamp?.camp_id === camp.camp_id;
                const isUncertain = camp.status === 'uncertain';

                const tierStyles = {
                  override: 'bg-[#FFF9F9] border-[#C62828] border-l-4',
                  high: 'bg-[#FAF8FE] border-[#6B4FBB] border-l-4',
                  medium: 'bg-white border-[#E3DACB]',
                  low: 'bg-white border-[#E3DACB]',
                };

                return (
                  <div
                    key={camp.camp_id}
                    onClick={() => onSelectCamp(camp)}
                    className={`p-3 rounded-lg flex flex-col gap-1.5 transition-all cursor-pointer border ${
                      tierStyles[tier] || 'bg-white border-[#E3DACB]'
                    } ${isSelected ? 'ring-2 ring-[#102d69]' : 'hover:shadow-sm'}`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#1e1b16] text-sm">
                          {camp.name || camp.camp_id}
                        </span>

                        {/* Tier Pill */}
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            tier === 'override'
                              ? 'bg-[#C62828] text-white'
                              : tier === 'high'
                              ? 'bg-[#EF6C00] text-white'
                              : tier === 'medium'
                              ? 'bg-[#3F6FD1] text-white'
                              : 'bg-[#6B7C74] text-white'
                          }`}
                        >
                          {tier === 'medium' ? 'MED' : tier.toUpperCase()}
                        </span>

                        {/* Confidence Badge */}
                        {isUncertain ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-[#6B4FBB]/10 text-[#6B4FBB] border border-dashed border-[#6B4FBB]">
                            <span className="font-bold">?</span> Uncertain
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] bg-[#1E8E4E]/10 text-[#1E8E4E] border border-[#1E8E4E]">
                            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                            Confirmed
                          </span>
                        )}
                      </div>

                      <span className="text-xs font-bold text-[#1e1b16] font-mono">
                        {camp.headcount ? `${camp.headcount.toLocaleString()} people` : '—'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[#55504A]">
                      <span className="font-medium text-[11px] flex items-center gap-1">
                        {getCampSummary(camp)}
                      </span>
                      <span className="font-mono text-[#757781] text-[11px]">
                        {ageText(camp.last_report_at || camp.stock?.water?.as_of)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Card: Live Events (Collapsible) */}
          <div className="bg-white rounded-xl shadow-sm p-4 border border-[#E3DACB]">
            <div
              onClick={() => setIsEventsCollapsed((prev) => !prev)}
              className="flex items-center justify-between cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                <svg
                  className={`w-5 h-5 text-[#1e1b16] transition-transform duration-200 ${
                    isEventsCollapsed ? '-rotate-90' : 'rotate-0'
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
                <h3 className="font-bold text-[#1e1b16] text-sm">{t('feed.title', 'Live events')}</h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#00391a]/80 text-[#74db92]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#74db92] animate-pulse" /> Live
                </span>
              </div>
              <span className="text-xs font-mono text-[#757781] uppercase tracking-wider">
                Queue: {events.length}
              </span>
            </div>

            {!isEventsCollapsed && (
              <div className="mt-3 divide-y divide-[#EFE7DF] max-h-56 overflow-y-auto space-y-2">
                {events.length === 0 ? (
                  <p className="text-xs text-[#757781] py-3 text-center">Awaiting live incoming events...</p>
                ) : (
                  events
                    .slice()
                    .reverse()
                    .slice(0, 15)
                    .map((ev, i) => (
                      <div key={ev.id || i} className="pt-2 flex items-start gap-2.5 text-xs">
                        <span className="w-2 h-2 rounded-full bg-[#102d69] mt-1 shrink-0" />
                        <div className="flex-1">
                          <div className="font-medium text-[#1e1b16]">
                            {ev.type === 'camp_status'
                              ? `Camp status update for ${ev.subject || ev.payload?.camp_id}`
                              : ev.type === 'road_status'
                              ? `Road status: ${ev.subject || ev.payload?.road_id} (${ev.payload?.status})`
                              : ev.type === 'decision'
                              ? `Plan ${ev.payload?.plan_id} approved by coordinator`
                              : `${ev.type} on ${ev.subject || 'site'}`}
                          </div>
                          <div className="text-[11px] text-[#757781] flex items-center justify-between mt-0.5 font-mono">
                            <span>Author: {ev.author_id || ev.source || 'system'}</span>
                            <span>{ageText(ev.server_time || ev.device_time)}</span>
                          </div>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Slide-over CampPanel Drawer */}
      <CampPanel
        camp={selectedCamp}
        depots={depots}
        tasks={tasks}
        onClose={() => onSelectCamp(null)}
        onRouteLoaded={(route) => setActiveRoute(route)}
        onNavigateToPlan={() => onNavigateToScreen && onNavigateToScreen('Plan')}
      />
    </div>
  );
}
