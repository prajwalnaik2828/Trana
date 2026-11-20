// src/App.jsx
// Purpose: Mobile-first field app shell, secure context guard, and state-based screen switching
// Owner: Person B

import React, { useState } from 'react';
import Join from './screens/Join.jsx';
import Home from './screens/Home.jsx';
import { getSession, isStorageAvailable } from './lib/session.js';
import { t } from './i18n/index.js';

export default function App() {
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const initialSession = getSession();
  const [screen, setScreen] = useState(initialSession ? 'home' : 'join');
  const [session, setSession] = useState(initialSession);
  const storageOk = isStorageAvailable();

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

      {/* Warning if localStorage is unavailable */}
      {!storageOk && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 px-4 py-2 text-xs text-center font-medium">
          {t('app.storageWarning')}
        </div>
      )}

      {/* Main Screen Content */}
      <main className="flex-1 flex flex-col justify-center py-6">
        {screen === 'home' && session ? (
          <Home session={session} onChangeCode={handleChangeCode} />
        ) : (
          <Join onJoined={handleJoined} />
        )}
      </main>
    </div>
  );
}
