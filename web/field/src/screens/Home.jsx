// src/screens/Home.jsx
// Purpose: Authenticated field worker Home screen with camp report entry tile
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { clearSession } from '../lib/session.js';
import { t, getLang, setLang, subscribeLang } from '../i18n/index.js';
import { db } from '../db/db.js';
import { effectiveTaskState } from '../lib/tasks.js';

export default function Home({
  session,
  onChangeCode,
  onOpenCampReport,
  onOpenObservation,
  onOpenMap,
  onOpenTasks,
  onOpenOutbox,
}) {
  const [guardError, setGuardError] = useState(null);
  const [openTaskCount, setOpenTaskCount] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);
  const [currentLang, setCurrentLang] = useState(getLang());

  useEffect(() => subscribeLang(setCurrentLang), []);

  // Live count of assigned or accepted tasks for volunteer and queued outbox count
  useEffect(() => {
    let cancelled = false;
    async function loadCounts() {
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
          setOpenTaskCount(active.length);
        }
        setQueuedCount((pending || 0) + (photos || 0));
      } catch {
        // Ignore errors
      }
    }
    loadCounts();
    return () => {
      cancelled = true;
    };
  }, [session]);

  const getRoleLabel = (role) => {
    if (role === 'camp_lead') return t('home.roleCampLead');
    if (role === 'volunteer') return t('home.roleVolunteer');
    if (role === 'coordinator') return t('home.roleCoordinator');
    return role;
  };

  const handleChangeCode = async () => {
    setGuardError(null);

    // Guard against clearing session while unsent outbox rows or photos exist
    try {
      const outboxCount = await db.outbox.count();
      const photoCount = await db.photos.count();

      if (outboxCount > 0 || photoCount > 0) {
        setGuardError(t('home.unsentBlock'));
        return;
      }
    } catch {
      // In case db is unavailable, proceed with standard confirm
    }

    const confirmed = window.confirm(t('home.confirmChangeCode'));
    if (!confirmed) return;

    clearSession();
    if (onChangeCode) {
      onChangeCode();
    }
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-6">
      {/* Worker Identity Card */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900 truncate" title={session?.display_name}>
            {t('home.hello', { name: session?.display_name || '' })}
          </h2>
          <p className="text-sm font-medium text-sky-800 mt-1">
            {t('home.role', { role: getRoleLabel(session?.role) })}
          </p>
        </div>

        {session?.role === 'camp_lead' && session?.camp_id && (
          <div className="p-3 bg-sky-50 border border-sky-100 rounded-lg text-sm text-sky-950 font-mono">
            {t('home.campId', { campId: session.camp_id })}
          </div>
        )}

        {/* Action Tiles */}
        <div className="pt-2 space-y-3">
          {session?.role === 'volunteer' && (
            <button
              type="button"
              onClick={onOpenTasks}
              className="w-full text-left p-4 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 text-white shadow-md hover:from-amber-700 hover:to-amber-800 active:scale-[0.99] transition cursor-pointer flex items-center justify-between min-h-[56px]"
            >
              <div>
                <div className="text-base font-bold flex items-center gap-2">
                  <span aria-hidden="true">📋</span>
                  <span>{t('home.tasksTile')}</span>
                  {openTaskCount > 0 && (
                    <span className="px-2 py-0.5 text-xs font-bold bg-white text-amber-900 rounded-full shadow-xs">
                      {openTaskCount}
                    </span>
                  )}
                </div>
                <div className="text-xs text-amber-100 mt-0.5">
                  {t('home.tasksTileDesc')}
                </div>
              </div>
              <span className="text-xl font-bold">→</span>
            </button>
          )}

          {session?.role === 'camp_lead' && (
            <button
              type="button"
              onClick={onOpenCampReport}
              className="w-full text-left p-4 rounded-xl bg-gradient-to-r from-sky-700 to-sky-800 text-white shadow-md hover:from-sky-800 hover:to-sky-900 active:scale-[0.99] transition cursor-pointer flex items-center justify-between min-h-[56px]"
            >
              <div>
                <div className="text-base font-bold flex items-center gap-2">
                  <span aria-hidden="true">📋</span>
                  <span>{t('home.campReportTile')}</span>
                </div>
                <div className="text-xs text-sky-100 mt-0.5">
                  {t('home.campReportTileDesc')}
                </div>
              </div>
              <span className="text-xl font-bold">→</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenObservation}
            className="w-full text-left p-4 rounded-xl bg-gradient-to-r from-teal-700 to-teal-800 text-white shadow-md hover:from-teal-800 hover:to-teal-900 active:scale-[0.99] transition cursor-pointer flex items-center justify-between min-h-[56px]"
          >
            <div>
              <div className="text-base font-bold flex items-center gap-2">
                <span aria-hidden="true">🔍</span>
                <span>{t('home.observationTile')}</span>
              </div>
              <div className="text-xs text-teal-100 mt-0.5">
                {t('home.observationTileDesc')}
              </div>
            </div>
            <span className="text-xl font-bold">→</span>
          </button>

          <button
            type="button"
            onClick={onOpenMap}
            className="w-full text-left p-4 rounded-xl bg-gradient-to-r from-indigo-700 to-indigo-800 text-white shadow-md hover:from-indigo-800 hover:to-indigo-900 active:scale-[0.99] transition cursor-pointer flex items-center justify-between min-h-[56px]"
          >
            <div>
              <div className="text-base font-bold flex items-center gap-2">
                <span aria-hidden="true">🗺️</span>
                <span>{t('home.mapTile')}</span>
              </div>
              <div className="text-xs text-indigo-100 mt-0.5">
                {t('home.mapTileDesc')}
              </div>
            </div>
            <span className="text-xl font-bold">→</span>
          </button>

          <button
            type="button"
            onClick={onOpenOutbox}
            className="w-full text-left p-4 rounded-xl bg-gradient-to-r from-slate-700 to-slate-800 text-white shadow-md hover:from-slate-800 hover:to-slate-900 active:scale-[0.99] transition cursor-pointer flex items-center justify-between min-h-[56px]"
          >
            <div>
              <div className="text-base font-bold flex items-center gap-2">
                <span aria-hidden="true">📤</span>
                <span>{t('home.outboxTile')}</span>
                {queuedCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-amber-400 text-amber-950 rounded-full shadow-xs">
                    {queuedCount}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-200 mt-0.5">
                {t('home.outboxTileDesc')}
              </div>
            </div>
            <span className="text-xl font-bold">→</span>
          </button>
        </div>

        {guardError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg">
            {guardError}
          </div>
        )}

        {/* Language Selector */}
        <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-gray-600">Language:</span>
          <div className="flex gap-1.5" role="group" aria-label="Language selector">
            {[
              { code: 'en', label: 'English' },
              { code: 'kn', label: 'ಕನ್ನಡ' },
              { code: 'hi', label: 'हिन्दी' },
            ].map(({ code, label }) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                aria-pressed={currentLang === code}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  currentLang === code
                    ? 'bg-sky-800 text-white shadow-xs'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={handleChangeCode}
            className="min-h-[48px] px-4 py-2 text-sm text-rose-700 hover:text-rose-900 font-semibold underline flex items-center cursor-pointer"
          >
            {t('home.changeCode')}
          </button>
        </div>
      </div>
    </div>
  );
}
