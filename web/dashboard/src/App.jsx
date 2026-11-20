/**
 * TRANA Dashboard Main Application Component.
 * Manages screen state, SSE live stream, event deduplication, and connection status banners.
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
    <div className="flex flex-col min-h-screen bg-slate-900 text-slate-100 font-sans">
      {/* Top Application Bar */}
      <header className="bg-slate-950 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">🛡️</span>
            <h1 className="text-base font-extrabold tracking-tight text-white uppercase">
              TRANA Dashboard
            </h1>
          </div>
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
            SIMULATED DATA (demo scenario)
          </span>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 text-xs font-semibold">
          {['Overview', 'Plan', 'Tasks', 'Insights', 'WhatIf'].map((tab) => {
            const active = screen === tab;
            return (
              <button
                key={tab}
                onClick={() => setScreen(tab)}
                className={`px-3 py-1 rounded transition ${
                  active
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </nav>

        {/* Connection & Timestamp Status */}
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                USE_FIXTURES
                  ? 'bg-purple-400'
                  : streamStatus === 'open'
                  ? 'bg-emerald-400 animate-pulse'
                  : streamStatus === 'connecting'
                  ? 'bg-amber-400'
                  : 'bg-rose-500'
              }`}
            />
            <span className="capitalize text-slate-300">
              {USE_FIXTURES ? 'fixture' : streamStatus}
            </span>
          </div>

          <div className="text-slate-400 pl-3 border-l border-slate-800">
            As of: <span className="font-mono text-slate-200">{formatTime(asOf)}</span>
          </div>

          {session?.user_id && (
            <div className="text-[11px] text-slate-500 font-mono">
              {session.user_id}
            </div>
          )}
        </div>
      </header>

      {/* Fixture Mode Banner */}
      {USE_FIXTURES && (
        <div className="bg-purple-950/80 border-b border-purple-800/80 px-4 py-1.5 flex items-center justify-between text-xs font-semibold text-purple-200">
          <span>📦 OFFLINE DEMO MODE (Fixtures active — all views populated without backend)</span>
          <button
            onClick={disableFixtureMode}
            className="ml-3 px-2 py-0.5 rounded bg-purple-800/80 hover:bg-purple-700 text-purple-100 text-[11px] font-bold border border-purple-600 transition"
          >
            Switch to Live Server
          </button>
        </div>
      )}

      {/* Disconnected Fallback Banner */}
      {isDisconnected && (
        <div className="bg-rose-950/90 border-b border-rose-800 px-4 py-1.5 flex items-center justify-between text-xs font-semibold text-rose-200">
          <span>
            ⚠️ Disconnected: showing data as of {formatTime(asOf)} (backend offline or reconnecting...)
          </span>
          <button
            onClick={enableFixtureMode}
            className="ml-3 px-2.5 py-0.5 rounded bg-rose-800 hover:bg-rose-700 text-rose-100 text-[11px] font-bold border border-rose-600 transition shadow"
          >
            Load Offline Demo Fixtures
          </button>
        </div>
      )}

      {/* Main View Area */}
      <main className="flex-1 p-3">
        {screen === 'Overview' && (
          <Overview
            camps={camps}
            depots={depots}
            roadsState={roads}
            tasks={tasks}
            events={events}
            selectedCamp={selectedCamp}
            onSelectCamp={(c) => setSelectedCampId(c ? c.camp_id : null)}
            lastEventTime={lastEventTime}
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
          />
        )}
        {screen === 'Insights' && <Insights />}
        {screen === 'WhatIf' && <WhatIf />}
      </main>
    </div>
  );
}
