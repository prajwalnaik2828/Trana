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
    refreshState(); // Refresh immediately on opening Map screen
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
        <div className="max-w-md bg-white p-6 rounded-xl border border-rose-200 shadow-md space-y-4">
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

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col text-gray-900 pb-[env(safe-area-inset-bottom,16px)]">
      {/* Header */}
      <header className="bg-sky-800 text-white px-4 py-3 shadow">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold tracking-tight">{t('app.title')}</h1>
            <p className="text-xs text-sky-200">{t('app.tagline')}</p>
          </div>
          {/* Persistent simulated data indicator */}
          <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-400 text-amber-950 rounded uppercase tracking-wide">
            {t('app.simulated')}
          </span>
        </div>
      </header>

      {/* PWA Update Banner */}
      {needRefresh && (
        <div className="bg-sky-900 text-white px-4 py-2.5 text-xs flex items-center justify-between">
          <span>{t('app.updateAvailable')}</span>
          <button
            type="button"
            onClick={() => updateFunction && updateFunction(true)}
            className="px-2.5 py-1 bg-white text-sky-900 font-bold rounded shadow hover:bg-sky-50 transition"
          >
            {t('app.reload')}
          </button>
        </div>
      )}

      {/* Warning if localStorage is unavailable */}
      {!storageOk && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 px-4 py-2 text-xs text-center font-medium">
          {t('app.storageWarning')}
        </div>
      )}

      {/* Persistent Status Banner for all post-join screens */}
      {session && <StatusBanner onOpenOutbox={() => setScreen('outbox')} />}

      {/* Main Screen Content */}
      <main className="flex-1 flex flex-col justify-center py-6 px-4 max-w-md w-full mx-auto">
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

        {/* Dev Panel (Only accessible with #dev hash in stub or dev mode) */}
        {showDevPanel && <DevPanel />}
      </main>
    </div>
  );
}
