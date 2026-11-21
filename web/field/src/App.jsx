// src/App.jsx
// Purpose: Mobile-first field app shell, secure context guard, PWA reload banner, and screen switcher
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { registerSW } from 'virtual:pwa-register';
import Join from './screens/Join.jsx';
import Home from './screens/Home.jsx';
import CampReport from './screens/CampReport.jsx';
import Observation from './screens/Observation.jsx';
import MapScreen from './screens/MapScreen.jsx';
import Tasks from './screens/Tasks.jsx';
import VerifyReport from './screens/VerifyReport.jsx';
import Outbox from './screens/Outbox.jsx';
import StatusBanner from './components/StatusBanner.jsx';
import DevPanel from './screens/DevPanel.jsx';
import { getSession, isStorageAvailable } from './lib/session.js';
import { startScheduler, stopScheduler } from './sync/scheduler.js';
import { startGps, stopGps } from './lib/gps.js';
import { refreshState, STATE_REFRESH_MS } from './sync/stateRefresh.js';
import { subscribeStatus } from './sync/status.js';
import { t, getLang, subscribeLang } from './i18n/index.js';
import { db } from './db/db.js';
import { effectiveTaskState } from './lib/tasks.js';

export default function App() {
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const initialSession = getSession();
  const [screen, setScreen] = useState(initialSession ? 'home' : 'join');
  const [session, setSession] = useState(initialSession);
  const [selectedTask, setSelectedTask] = useState(null);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateFunction, setUpdateFunction] = useState(null);
  const [hash, setHash] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''));
  const storageOk = isStorageAvailable();
  const [, setCurrentLang] = useState(getLang());

  // Badges for bottom nav
  const [taskBadgeCount, setTaskBadgeCount] = useState(0);
  const [outboxBadgeCount, setOutboxBadgeCount] = useState(0);

  // Listen to language changes
  useEffect(() => subscribeLang(setCurrentLang), []);

  // PWA Service Worker Registration with prompt
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const update = registerSW({
        onNeedRefresh() {
          setNeedRefresh(true);
        },
      });
      setUpdateFunction(() => update);
    }
  }, []);

  // Listen to hash changes for #dev panel
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Lifecycle: start scheduler and GPS when session exists
  useEffect(() => {
    if (session) {
      startScheduler();
      startGps();
    } else {
      stopScheduler();
      stopGps();
    }
    return () => {
      stopScheduler();
      stopGps();
    };
  }, [session]);

  // Periodic count update for bottom navigation badges
  useEffect(() => {
    if (!session) return;
    let cancelled = false;

    async function updateBadges() {
      try {
        const [tasks, events, pending, photos] = await Promise.all([
          db.tasks.toArray(),
          db.eventLog.toArray(),
          db.outbox.count(),
          db.photos.count(),
        ]);
        if (cancelled) return;

        if (session?.role === 'volunteer') {
          const active = (tasks || []).filter((task) => {
            const st = effectiveTaskState(task, events);
            return st === 'assigned' || st === 'accepted';
          });
          setTaskBadgeCount(active.length);
        } else {
          setTaskBadgeCount(0);
        }

        setOutboxBadgeCount((pending || 0) + (photos || 0));
      } catch {
        // ignore
      }
    }

    updateBadges();
    const interval = setInterval(updateBadges, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [session, screen]);

  // Subscription: refresh state whenever sync status shows a new successful sync
  useEffect(() => {
    let lastKnownSync = null;
    const unsubscribe = subscribeStatus((status) => {
      if (status.lastSyncAt && status.lastSyncAt !== lastKnownSync && status.lastSyncOk) {
        lastKnownSync = status.lastSyncAt;
        refreshState();
      }
    });
    return unsubscribe;
  }, []);

  // Periodic state refresh while visible and Map screen is open
  useEffect(() => {
    if (screen !== 'map') return;
    refreshState();
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        refreshState();
      }
    }, STATE_REFRESH_MS);
    return () => clearInterval(interval);
  }, [screen]);

  // If not a secure context (HTTPS / localhost), show blocking message
  if (!isSecure) {
    return (
      <div className="min-h-screen bg-rose-50 text-rose-900 p-6 flex flex-col items-center justify-center text-center">
        <div className="max-w-md bg-white p-6 rounded-2xl border border-rose-200 shadow-md space-y-4">
          <div className="text-4xl" aria-hidden="true">🔒</div>
          <h1 className="text-xl font-bold">{t('app.title')}</h1>
          <p className="text-base text-gray-700">{t('app.needsHttps')}</p>
        </div>
      </div>
    );
  }

  const handleJoined = (newSession) => {
    setSession(newSession);
    setScreen('home');
  };

  const handleChangeCode = () => {
    setSession(null);
    setScreen('join');
  };

  const isDevAllowed = import.meta.env.MODE === 'stub' || import.meta.env.DEV;
  const showDevPanel = isDevAllowed && hash === '#dev';

  // Navigation title & state helpers
  const isSubScreen = ['camp_report', 'observation', 'verify_report'].includes(screen);

  const getSubScreenTitle = () => {
    if (screen === 'camp_report') return t('home.campReportTitle');
    if (screen === 'observation') return t('obs.title');
    if (screen === 'verify_report') return selectedTask ? `Verify ${selectedTask.camp_name || selectedTask.camp_id}` : t('verify.title');
    return '';
  };

  const getSubScreenSubtitle = () => {
    if (screen === 'camp_report') return session?.camp_id || 'Camp';
    if (screen === 'observation') return 'Field observation';
    if (screen === 'verify_report') return selectedTask?.reason || 'Status verification';
    return '';
  };

  const getMainScreenTitle = () => {
    if (screen === 'home') return 'HOME';
    if (screen === 'map') return 'MAP';
    if (screen === 'tasks') return 'MY TASKS';
    if (screen === 'outbox') return 'OUTBOX';
    return 'TRANA FIELD';
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col text-on-surface font-sans selection:bg-primary-container selection:text-white">
      {/* 1. TOP SIMULATED DATA BAR */}
      <div className="w-full bg-[#ede8dc] h-7 flex items-center justify-center z-50 border-b border-[#e8e2d6]/70">
        <span className="text-[11px] font-bold text-[#5c5f6a] tracking-wider uppercase">
          {t('app.simulated')}
        </span>
      </div>

      {/* 2. APP HEADER BAR (when session active) */}
      {session && (
        <header className="w-full bg-surface/90 backdrop-blur-md border-b border-surface-container-high px-4 py-2.5 z-40">
          <div className="max-w-md mx-auto flex items-center justify-between">
            {isSubScreen ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setScreen(screen === 'verify_report' ? 'tasks' : 'home')}
                  className="w-10 h-10 rounded-xl bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-primary-container active:scale-95 transition cursor-pointer"
                  aria-label="Back"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div className="flex flex-col">
                  <h1 className="text-base font-bold text-primary-container leading-tight">
                    {getSubScreenTitle()}
                  </h1>
                  <span className="text-xs text-on-surface-variant font-medium">
                    {getSubScreenSubtitle()}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary-container flex items-center justify-center text-white shadow-sm">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <h1 className="text-sm font-extrabold text-primary-container tracking-wider uppercase">
                    {getMainScreenTitle()}
                  </h1>
                  <span className="text-[11px] text-on-surface-variant font-medium">
                    TRANA Field Unit
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#43ab68]/15 text-[#005228] text-[11px] font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#43ab68]"></span>
                Ready
              </span>
              <div
                className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center font-bold text-xs uppercase shadow-sm"
                title={session.display_name}
              >
                {session.display_name?.charAt(0) || 'U'}
              </div>
            </div>
          </div>
        </header>
      )}

      {/* 3. PWA RELOAD BANNER */}
      {needRefresh && (
        <div className="bg-primary-container text-white px-4 py-2 text-xs flex items-center justify-between z-50">
          <span>{t('app.updateAvailable')}</span>
          <button
            type="button"
            onClick={() => updateFunction && updateFunction(true)}
            className="px-2.5 py-1 bg-white text-primary font-bold rounded shadow hover:bg-slate-50 transition"
          >
            {t('app.reload')}
          </button>
        </div>
      )}

      {/* 4. PERSISTENT STATUS BANNER */}
      {session && <StatusBanner onOpenOutbox={() => setScreen('outbox')} />}

      {/* 5. MAIN CONTENT */}
      <main className="flex-1 flex flex-col w-full max-w-md mx-auto pb-24">
        {screen === 'home' && session && (
          <Home
            session={session}
            onChangeCode={handleChangeCode}
            onOpenCampReport={() => setScreen('camp_report')}
            onOpenObservation={() => setScreen('observation')}
            onOpenMap={() => setScreen('map')}
            onOpenTasks={() => setScreen('tasks')}
            onOpenOutbox={() => setScreen('outbox')}
          />
        )}

        {screen === 'camp_report' && session && (
          <CampReport
            session={session}
            onBack={() => setScreen('home')}
          />
        )}

        {screen === 'observation' && session && (
          <Observation
            session={session}
            onBack={() => setScreen('home')}
          />
        )}

        {screen === 'map' && session && (
          <MapScreen
            session={session}
            onBack={() => setScreen('home')}
            onOpenVerifyReport={(task) => {
              setSelectedTask(task);
              setScreen('verify_report');
            }}
            onOpenCampReport={() => setScreen('camp_report')}
            onOpenTasks={() => setScreen('tasks')}
          />
        )}

        {screen === 'tasks' && session && (
          <Tasks
            session={session}
            onBack={() => setScreen('home')}
            onOpenVerifyReport={(task) => {
              setSelectedTask(task);
              setScreen('verify_report');
            }}
          />
        )}

        {screen === 'verify_report' && session && selectedTask && (
          <VerifyReport
            session={session}
            task={selectedTask}
            onBack={() => setScreen('tasks')}
            onComplete={() => setScreen('tasks')}
          />
        )}

        {screen === 'outbox' && session && (
          <Outbox
            session={session}
            onBack={() => setScreen('home')}
          />
        )}

        {screen === 'join' && <Join onJoined={handleJoined} />}

        {/* Dev Panel */}
        {showDevPanel && <DevPanel />}
      </main>

      {/* 6. FIXED BOTTOM NAVIGATION BAR (when session active) */}
      {session && (
        <nav
          aria-label="Bottom Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-surface-container-high h-16 max-w-md mx-auto shadow-lg"
        >
          <div className="grid grid-cols-4 h-full">
            {/* Tab 1: Home */}
            <button
              type="button"
              onClick={() => setScreen('home')}
              className={`flex flex-col items-center justify-center h-full transition relative cursor-pointer ${
                screen === 'home' ? 'text-primary-container font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <svg className="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={screen === 'home' ? '2.5' : '2'} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
              <span className="text-[11px] leading-none">Home</span>
            </button>

            {/* Tab 2: Map */}
            <button
              type="button"
              onClick={() => setScreen('map')}
              className={`flex flex-col items-center justify-center h-full transition relative cursor-pointer ${
                screen === 'map' ? 'text-primary-container font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <svg className="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={screen === 'map' ? '2.5' : '2'} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
              </svg>
              <span className="text-[11px] leading-none">Map</span>
            </button>

            {/* Tab 3: Tasks */}
            <button
              type="button"
              onClick={() => setScreen('tasks')}
              className={`flex flex-col items-center justify-center h-full transition relative cursor-pointer ${
                screen === 'tasks' || screen === 'verify_report' ? 'text-primary-container font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <div className="relative">
                <svg className="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={screen === 'tasks' ? '2.5' : '2'} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                {taskBadgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 py-0.2 bg-error text-white font-bold text-[10px] rounded-full shadow-sm min-w-[16px] text-center">
                    {taskBadgeCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] leading-none">Tasks</span>
            </button>

            {/* Tab 4: Outbox */}
            <button
              type="button"
              onClick={() => setScreen('outbox')}
              className={`flex flex-col items-center justify-center h-full transition relative cursor-pointer ${
                screen === 'outbox' ? 'text-primary-container font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <div className="relative">
                <svg className="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={screen === 'outbox' ? '2.5' : '2'} d="M8 4H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-2m-4-1v8m0 0l3-3m-3 3L9 8m-5 5h2.586a1 1 0 01.707.293l2.414 2.414a1 1 0 00.707.293h3.172a1 1 0 00.707-.293l2.414-2.414a1 1 0 01.707-.293H20" />
                </svg>
                {outboxBadgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 py-0.2 bg-error text-white font-bold text-[10px] rounded-full shadow-sm min-w-[16px] text-center">
                    {outboxBadgeCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] leading-none">Outbox</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
