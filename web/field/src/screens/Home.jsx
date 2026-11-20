// src/screens/Home.jsx
// Purpose: Authenticated field worker Home screen with 2x2 grid action tiles matching mobile design
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { clearSession } from '../lib/session.js';
import { t, getLang, setLang, subscribeLang, LANGS } from '../i18n/index.js';
import { db } from '../db/db.js';
import { effectiveTaskState } from '../lib/tasks.js';
import { syncOnce } from '../sync/syncClient.js';
import { formatAsOf } from '../lib/asOf.js';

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
  const [lastReportTime, setLastReportTime] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [currentLang, setCurrentLang] = useState(getLang());

  useEffect(() => subscribeLang(setCurrentLang), []);

  // Live count of tasks, queued outbox count, and newest camp report
  useEffect(() => {
    let cancelled = false;
    async function loadData() {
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
        } else {
          setOpenTaskCount(0);
        }

        setQueuedCount((pending || 0) + (photos || 0));

        // Find last camp report timestamp
        const campReports = (events || []).filter((e) => e.type === 'camp_status' || e.type === 'stock_report');
        if (campReports.length > 0) {
          const sorted = campReports.sort((a, b) => new Date(b.device_time) - new Date(a.device_time));
          setLastReportTime(sorted[0].device_time);
        }
      } catch {
        // Ignore read errors
      }
    }

    loadData();
    const interval = setInterval(loadData, 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [session]);

  const getRoleLabel = (role) => {
    if (role === 'camp_lead') return t('home.roleCampLead');
    if (role === 'volunteer') return t('home.roleVolunteer');
    if (role === 'coordinator') return t('home.roleCoordinator');
    return role;
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await syncOnce({ reason: 'home_card', ignoreBackoff: true });
    } catch {
      // handled
    } finally {
      setIsSyncing(false);
    }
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
      // proceed
    }

    const confirmed = window.confirm(t('home.confirmChangeCode'));
    if (!confirmed) return;

    clearSession();
    if (onChangeCode) {
      onChangeCode();
    }
  };

  const lastReportFormatted = lastReportTime
    ? formatAsOf(lastReportTime, { now: Date.now() }).ageText
    : 'No reports yet';

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5">
      {/* 1. GREETING & ROLE HEADER */}
      <div className="flex flex-col">
        <h1 className="text-2xl font-black text-primary-container tracking-tight">
          {t('home.hello', { name: session?.display_name || '' })}
        </h1>
        <span className="text-sm font-semibold text-on-surface-variant">
          {session?.camp_id ? `Camp ${session.camp_id.toUpperCase()} - ` : ''}
          {getRoleLabel(session?.role)}
        </span>
      </div>

      {/* 2. FOUR LARGE ACTION TILES (2 x 2 grid) */}
      <div className="grid grid-cols-2 gap-3.5">
        {/* Tile 1: Camp report */}
        <button
          type="button"
          onClick={onOpenCampReport}
          className="flex flex-col text-left p-4 bg-white rounded-2xl border border-surface-container-high shadow-xs hover:border-surface-container-highest active:bg-surface-container transition justify-between min-h-[148px] cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-primary-container">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
            </svg>
          </div>
          <div className="flex flex-col mt-2">
            <span className="font-bold text-on-surface text-base">
              {t('home.campReportTile')}
            </span>
            <span className="text-xs text-on-surface-variant truncate">
              headcount, stock, ...
            </span>
          </div>
        </button>

        {/* Tile 2: Road and water */}
        <button
          type="button"
          onClick={onOpenObservation}
          className="flex flex-col text-left p-4 bg-white rounded-2xl border border-surface-container-high shadow-xs hover:border-surface-container-highest active:bg-surface-container transition justify-between min-h-[148px] cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-primary-container">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          </div>
          <div className="flex flex-col mt-2">
            <span className="font-bold text-on-surface text-base">
              {t('home.observationTile')}
            </span>
            <span className="text-xs text-on-surface-variant truncate">
              what you see outside
            </span>
          </div>
        </button>

        {/* Tile 3: My tasks */}
        <button
          type="button"
          onClick={onOpenTasks}
          className="flex flex-col text-left p-4 bg-white rounded-2xl border border-surface-container-high shadow-xs hover:border-surface-container-highest active:bg-surface-container transition justify-between min-h-[148px] relative cursor-pointer"
        >
          <div className="flex items-center justify-between w-full">
            <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-primary-container">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            {openTaskCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-error text-white font-bold text-xs shadow-xs">
                {openTaskCount}
              </span>
            )}
          </div>
          <div className="flex flex-col mt-2">
            <span className="font-bold text-on-surface text-base">
              {t('home.tasksTile')}
            </span>
            <span className="text-xs text-on-surface-variant truncate">
              {openTaskCount > 0 ? `${openTaskCount} waiting` : 'Check assignments'}
            </span>
          </div>
        </button>

        {/* Tile 4: Map */}
        <button
          type="button"
          onClick={onOpenMap}
          className="flex flex-col text-left p-4 bg-white rounded-2xl border border-surface-container-high shadow-xs hover:border-surface-container-highest active:bg-surface-container transition justify-between min-h-[148px] cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-surface-container flex items-center justify-center text-primary-container">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <div className="flex flex-col mt-2">
            <span className="font-bold text-on-surface text-base">
              {t('home.mapTile')}
            </span>
            <span className="text-xs text-on-surface-variant truncate">
              camps and roads
            </span>
          </div>
        </button>
      </div>

      {/* 3. OUTBOX SUMMARY WIDGET */}
      <div className="w-full bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-center justify-between gap-3">
        <div
          className="flex items-center gap-3 min-w-0 cursor-pointer flex-1"
          onClick={onOpenOutbox}
        >
          <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-on-surface text-sm">
              {t('home.outboxTile')}
            </span>
            <span className="text-xs text-on-surface-variant truncate">
              {queuedCount > 0 ? `${queuedCount} waiting to send` : 'All synced'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualSync}
          disabled={isSyncing}
          className="h-9 px-3.5 rounded-xl bg-surface-container-high text-primary-container font-semibold text-xs active:bg-surface-container-highest transition cursor-pointer shrink-0 disabled:opacity-40"
        >
          {isSyncing ? 'Syncing...' : 'Sync now'}
        </button>
      </div>

      {/* 4. LAST CAMP REPORT TIMESTAMP */}
      <div className="w-full bg-surface-container/60 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs text-on-surface-variant font-medium">
        <span>Last camp report: {lastReportFormatted}</span>
        <div className="flex items-center gap-1 text-[11px] bg-white/70 px-2 py-0.5 rounded-md border border-surface-container-high">
          <svg className="w-3 h-3 text-on-surface-variant" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>as of {lastReportFormatted}</span>
        </div>
      </div>

      {/* 5. ERROR ALERT IF GUARD BLOCKS SIGN OUT */}
      {guardError && (
        <div role="alert" className="p-3 bg-error-container/40 border border-error text-error text-xs rounded-xl font-medium">
          {guardError}
        </div>
      )}

      {/* 6. BOTTOM ACTIONS: CHANGE CODE & LANGUAGE PICKER */}
      <div className="flex items-center justify-between pt-2 border-t border-surface-container-high text-xs">
        <button
          type="button"
          onClick={handleChangeCode}
          className="text-on-surface-variant hover:text-error font-medium underline cursor-pointer"
        >
          {t('home.changeCode')}
        </button>

        <div className="inline-flex rounded-lg bg-surface-container p-0.5 border border-surface-container-high">
          {[
            { code: 'en', label: 'EN' },
            { code: 'kn', label: 'KN' },
            { code: 'hi', label: 'HI' },
          ].map(({ code, label }) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                currentLang === code
                  ? 'bg-primary-container text-white shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
