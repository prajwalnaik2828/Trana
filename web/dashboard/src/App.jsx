/**
 * TRANA Dashboard Main Application Component.
 * Implements high-fidelity Command Center layout:
 * - Top header with TRANA brand, scenario clock, replay controls, status badges, and user profile
 * - Left vertical sidebar navigation (Overview, Plan, Tasks, Insights, What-if)
 * - Main workspace with warm humanitarian theme (bg-[#fff8f3], card borders #E3DACB)
 * - Offline fixture mode and disconnected fallback banners
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  USE_FIXTURES,
  ensureJoined,
  getEvents,
  getTasks,
  formatTime,
  enableFixtureMode,
  disableFixtureMode,
} from './api/client.js';
import { useStream } from './hooks/useStream.js';
import { useCamps } from './hooks/useCamps.js';
import Overview from './screens/Overview.jsx';
import Plan from './screens/Plan.jsx';
import Tasks from './screens/Tasks.jsx';
import Insights from './screens/Insights.jsx';
import WhatIf from './screens/WhatIf.jsx';
import { t } from './utils/t.js';

const MAX_EVENTS = 500;

export default function App() {
  const [screen, setScreen] = useState('Overview');
  const [session, setSession] = useState(null);
  const [events, setEvents] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [selectedCampId, setSelectedCampId] = useState(null);
  const [refetchSignal, setRefetchSignal] = useState(0);
  const [planUpdateSignal, setPlanUpdateSignal] = useState(0);
  const [taskUpdateSignal, setTaskUpdateSignal] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState('1x');
  const [isPaused, setIsPaused] = useState(false);

  // Unified State Hook (Camps, Depots, Roads)
  const { camps, depots, roads, asOf, stateVersion, error: stateError } = useCamps(refetchSignal);

  // SSE Stream handler
  const handleStreamEvent = useCallback((streamMsg) => {
    const { type, data } = streamMsg;
    if (type === 'event_added' && data) {
      setEvents((prev) => {
        const existingIds = new Set(prev.map((e) => e.id));
        if (data.id && existingIds.has(data.id)) return prev;
        const next = [...prev, data];
        if (next.length > MAX_EVENTS) {
          return next.slice(next.length - MAX_EVENTS);
        }
        return next;
      });
    } else if (type === 'state_changed') {
      setRefetchSignal((s) => s + 1);
      setPlanUpdateSignal((s) => s + 1);
    } else if (type === 'plan_updated') {
      setRefetchSignal((s) => s + 1);
      setPlanUpdateSignal((s) => s + 1);
    } else if (type === 'task_updated') {
      setTaskUpdateSignal((s) => s + 1);
      getTasks()
        .then((res) => {
          if (Array.isArray(res)) setTasks(res);
          else if (res && Array.isArray(res.tasks)) setTasks(res.tasks);
        })
        .catch(() => {});
    }
  }, []);

  const { status: streamStatus } = useStream(handleStreamEvent);

  // Initial Load: Session, Initial Events, and Tasks
  useEffect(() => {
    ensureJoined()
      .then(setSession)
      .catch((err) => console.warn('ensureJoined failed:', err));

    getEvents({ limit: 100 })
      .then((res) => {
        if (res && res.events) {
          setEvents(res.events);
          setCursor(res.cursor || null);
        } else if (Array.isArray(res)) {
          setEvents(res);
        }
      })
      .catch((err) => console.warn('getEvents failed:', err));

    getTasks()
      .then((res) => {
        if (Array.isArray(res)) setTasks(res);
        else if (res && Array.isArray(res.tasks)) setTasks(res.tasks);
      })
      .catch((err) => console.warn('getTasks failed:', err));
  }, []);

  // Merge new events into main events feed (deduplicated by id)
  const handleMergeEvents = useCallback((newEvents) => {
    if (!newEvents || newEvents.length === 0) return;
    setEvents((prev) => {
      const existingIds = new Set(prev.map((e) => e.id));
      const toAdd = newEvents.filter((e) => e && e.id && !existingIds.has(e.id));
      if (toAdd.length === 0) return prev;
      const next = [...prev, ...toAdd];
      if (next.length > MAX_EVENTS) {
        return next.slice(next.length - MAX_EVENTS);
      }
      return next;
    });
  }, []);

  // Sync selected camp with latest camps data
  const selectedCamp = useMemo(() => {
    if (!selectedCampId) return null;
    return camps.find((c) => c.camp_id === selectedCampId) || null;
  }, [selectedCampId, camps]);

  // Last event time
  const lastEventTime = useMemo(() => {
    if (events.length === 0) return null;
    const last = events[events.length - 1];
    return last?.server_time || last?.device_time || null;
  }, [events]);

  const isDisconnected = !USE_FIXTURES && (streamStatus === 'error' || Boolean(stateError));

  return (
    <div className="flex flex-col min-h-screen bg-[#fff8f3] text-[#1e1b16] font-sans antialiased">
      {/* =========================================================================
          TOP APPLICATION HEADER (Navy Blue #102d69)
          ========================================================================= */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-[#102d69] z-50 flex items-center justify-between px-5 select-none shadow-sm">
        {/* Left: Brand & Tagline */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-white">
            <svg className="w-7 h-7 text-[#ffb951]" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 2.18l7 3.12v4.7c0 4.67-3.13 9.03-7 10.18-3.87-1.15-7-5.51-7-10.18V6.3l7-3.12z" />
            </svg>
            <div className="flex flex-col">
              <span className="text-white font-bold text-base tracking-tight leading-none">
                {t('brand.name', 'TRANA')}
              </span>
              <span className="text-[#b2c5ff] text-[11px] font-medium leading-tight">
                {t('brand.tagline', 'Trusted relief decisions')}
              </span>
            </div>
          </div>
        </div>

        {/* Center: Scenario Time & Demo Replay Controls */}
        <div className="hidden md:flex items-center gap-3 bg-[#001848]/50 px-3 py-1.5 rounded-lg border border-white/10 text-white">
          <div className="flex items-center gap-1.5 text-xs font-mono">
            <svg className="w-4 h-4 text-[#ffddb3]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="font-medium text-[#fff8f3]">
              {t('header.scenario_time', 'Scenario time')} {formatTime(lastEventTime || asOf) || '04:30'}
            </span>
          </div>

          <div className="h-4 w-px bg-white/20" />

          {/* Play / Pause Toggle */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsPaused(false)}
              className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                !isPaused ? 'bg-[#2b4481] text-white' : 'text-[#b2c5ff] hover:text-white'
              }`}
              title="Resume replay"
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setIsPaused(true)}
              className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                isPaused ? 'bg-[#2b4481] text-white' : 'text-[#b2c5ff] hover:text-white'
              }`}
              title="Pause replay"
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            </button>
          </div>

          {/* Speed Buttons */}
          <div className="flex items-center gap-0.5 text-[11px] font-semibold">
            {['1x', '2x', '4x'].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setReplaySpeed(spd)}
                className={`px-1.5 py-0.5 rounded transition ${
                  replaySpeed === spd
                    ? 'bg-[#2b4481] text-white'
                    : 'text-[#b2c5ff] hover:text-white hover:bg-white/10'
                }`}
              >
                {spd}
              </button>
            ))}
          </div>

          <span className="text-[#c5c6d1] text-[10px] uppercase font-bold tracking-wider pl-1">
            {t('header.demo_replay', 'DEMO REPLAY')}
          </span>
        </div>

        {/* Right: Simulated Data, Live Indicator, Coordinator User Profile */}
        <div className="flex items-center gap-3 text-xs">
          <span className="bg-white/10 text-white font-bold text-[11px] px-2.5 py-1 rounded-full border border-white/20 uppercase tracking-wider">
            {t('header.simulated_data', 'SIMULATED DATA')}
          </span>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00391a]/70 border border-[#74db92]/40 text-[#90f8ad] font-bold text-[11px] uppercase tracking-wider">
            <span className="w-2 h-2 rounded-full bg-[#74db92] animate-pulse" />
            <span>{USE_FIXTURES ? 'FIXTURE' : streamStatus === 'open' ? 'LIVE' : streamStatus}</span>
          </div>

          <div className="flex items-center gap-2 pl-2 border-l border-white/15 text-white">
            <div className="w-7 h-7 rounded-full bg-[#001848] flex items-center justify-center text-white">
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
            </div>
            <span className="font-semibold text-white hidden sm:inline text-xs">
              {session?.display_name || 'Coordinator 01'}
            </span>
          </div>
        </div>
      </header>

      {/* =========================================================================
          LEFT VERTICAL NAVIGATION SIDEBAR (Width 20 = 80px)
          ========================================================================= */}
      <aside className="fixed top-16 left-0 bottom-0 w-20 bg-[#102d69] z-40 flex flex-col items-center py-4 select-none border-r border-[#0d2352]">
        <nav className="w-full flex flex-col items-center gap-1.5 px-2">
          {[
            {
              id: 'Overview',
              label: t('nav.overview', 'Overview'),
              icon: (
                <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                </svg>
              ),
            },
            {
              id: 'Plan',
              label: t('nav.plan', 'Plan'),
              icon: (
                <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                </svg>
              ),
            },
            {
              id: 'Tasks',
              label: t('nav.tasks', 'Tasks'),
              icon: (
                <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              ),
            },
            {
              id: 'Insights',
              label: t('nav.insights', 'Insights'),
              icon: (
                <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              ),
            },
            {
              id: 'WhatIf',
              label: t('nav.whatif', 'What-if'),
              icon: (
                <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                </svg>
              ),
            },
          ].map((tab) => {
            const active = screen === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setScreen(tab.id)}
                className={`w-full flex flex-col items-center justify-center py-2.5 px-1 rounded-lg text-xs transition-all relative ${
                  active
                    ? 'bg-[#001848] text-white font-bold shadow-inner before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:bg-[#ffb951] before:rounded-r'
                    : 'text-[#b2c5ff] hover:bg-[#1f3f7a] hover:text-white'
                }`}
              >
                {tab.icon}
                <span className="text-[11px] tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* =========================================================================
          MAIN WORKSPACE (Offset pl-20 for sidebar, pt-16 for topbar)
          ========================================================================= */}
      <div className="pl-20 pt-16 flex-1 flex flex-col">
        {/* Offline Demo Fixture Mode Banner */}
        {USE_FIXTURES && (
          <div className="bg-[#FAF8FE] border-b border-[#6B4FBB]/30 px-6 py-2 flex items-center justify-between text-xs font-semibold text-[#6B4FBB]">
            <div className="flex items-center gap-2">
              <span className="text-sm">📦</span>
              <span>{t('banner.fixture_active', 'OFFLINE DEMO MODE (Fixtures active — all views populated without backend)')}</span>
            </div>
            <button
              onClick={disableFixtureMode}
              className="px-2.5 py-0.5 rounded bg-[#6B4FBB] hover:bg-[#583ea3] text-white text-[11px] font-bold transition shadow-sm"
            >
              {t('banner.switch_live', 'Switch to Live Server')}
            </button>
          </div>
        )}

        {/* Disconnected Fallback Banner */}
        {isDisconnected && (
          <div className="bg-[#FFF9F9] border-b border-[#C62828]/40 px-6 py-2 flex items-center justify-between text-xs font-semibold text-[#C62828]">
            <div className="flex items-center gap-2">
              <span className="text-sm">⚠️</span>
              <span>
                {t('banner.disconnected', 'Disconnected: showing data as of')} {formatTime(asOf)} {t('banner.reconnecting', '(backend offline or reconnecting...)')}
              </span>
            </div>
            <button
              onClick={enableFixtureMode}
              className="px-2.5 py-0.5 rounded bg-[#C62828] hover:bg-[#a31f1f] text-white text-[11px] font-bold transition shadow-sm"
            >
              {t('banner.load_fixtures', 'Load Offline Demo Fixtures')}
            </button>
          </div>
        )}

        {/* Main Content Render */}
        <main className="flex-1 p-5 md:p-6">
          {screen === 'Overview' && (
            <Overview
              camps={camps}
              depots={depots}
              roadsState={roads}
              tasks={tasks}
              events={events}
              asOf={asOf}
              selectedCamp={selectedCamp}
              onSelectCamp={(c) => setSelectedCampId(c ? c.camp_id : null)}
              lastEventTime={lastEventTime}
              onNavigateToScreen={(s) => setScreen(s)}
            />
          )}

          {screen === 'Plan' && (
            <Plan
              camps={camps}
              depots={depots}
              events={events}
              cursor={cursor}
              session={session}
              isDisconnected={isDisconnected}
              onMergeEvents={handleMergeEvents}
              refreshSignal={planUpdateSignal}
            />
          )}

          {screen === 'Tasks' && (
            <Tasks
              tasks={tasks}
              refreshSignal={taskUpdateSignal}
              onSelectCamp={(campId) => {
                setSelectedCampId(campId);
                setScreen('Overview');
              }}
            />
          )}

          {screen === 'Insights' && <Insights />}

          {screen === 'WhatIf' && (
            <WhatIf
              camps={camps}
              depots={depots}
              roads={roads}
            />
          )}
        </main>
      </div>
    </div>
  );
}
