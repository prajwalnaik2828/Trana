// src/screens/Outbox.jsx
// Purpose: Outbox inspection screen matching mobile design target
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { db } from '../db/db.js';
import { syncOnce } from '../sync/syncClient.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { t } from '../i18n/index.js';
import { URGENT_TYPES } from '../lib/events.js';

export default function Outbox({ session, onBack }) {
  const status = useOnlineStatus();
  const [outboxRows, setOutboxRows] = useState([]);
  const [photoRows, setPhotoRows] = useState([]);
  const [sentRows, setSentRows] = useState([]);
  const [clockSkewMs, setClockSkewMs] = useState(0);
  const [retryingId, setRetryingId] = useState(null);
  const [isRetryingAll, setIsRetryingAll] = useState(false);

  const loadQueue = async () => {
    try {
      const [events, photos, metaRow, recentEvents] = await Promise.all([
        db.outbox.orderBy('createdAt').reverse().toArray(),
        db.photos.toArray(),
        db.meta.get('clockSkewMs'),
        db.eventLog.orderBy('createdAt').reverse().limit(5).toArray(),
      ]);
      setOutboxRows(events || []);
      setPhotoRows(photos || []);
      setSentRows(recentEvents || []);
      if (typeof metaRow?.value === 'number') {
        setClockSkewMs(metaRow.value);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadQueue();
    const interval = setInterval(loadQueue, 3000);
    return () => clearInterval(interval);
  }, [status.syncing]);

  const handleRetryEvent = async (id) => {
    setRetryingId(id);
    try {
      await db.outbox.update(id, {
        status: 'pending',
        attempts: 0,
        lastError: null,
        rejectedReason: null,
      });
      await loadQueue();
      syncOnce({ ignoreBackoff: true });
    } catch {
      // ignore
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryPhoto = async (photoId) => {
    setRetryingId(photoId);
    try {
      await db.photos.update(photoId, {
        status: 'pending',
        attempts: 0,
        lastError: null,
      });
      await loadQueue();
      syncOnce({ ignoreBackoff: true });
    } catch {
      // ignore
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAll = async () => {
    setIsRetryingAll(true);
    try {
      await db.transaction('rw', [db.outbox, db.photos], async () => {
        const failedEvents = await db.outbox.where('status').equals('failed').toArray();
        for (const ev of failedEvents) {
          await db.outbox.update(ev.id, {
            status: 'pending',
            attempts: 0,
            lastError: null,
            rejectedReason: null,
          });
        }

        const failedPhotos = await db.photos.where('status').equals('failed').toArray();
        for (const ph of failedPhotos) {
          if (ph.lastError !== 'too_large') {
            await db.photos.update(ph.photo_id, {
              status: 'pending',
              attempts: 0,
              lastError: null,
            });
          }
        }
      });

      await loadQueue();
      syncOnce({ ignoreBackoff: true });
    } catch {
      // ignore
    } finally {
      setIsRetryingAll(false);
    }
  };

  const getFriendlyTypeName = (type, payload) => {
    if (type === 'camp_status') return 'Camp report';
    if (type === 'stock_report') return 'Stock update';
    if (type === 'shortage_request') return 'Supply request';
    if (type === 'road_status') return `Road ${payload?.road_id || ''} ${payload?.status || 'status'}`;
    if (type === 'water_level') return `Water level (${payload?.level || ''})`;
    if (type === 'task_accepted') return 'Task accepted';
    if (type === 'verification_report') return `Verification (${payload?.outcome || ''})`;
    return type;
  };

  const getItemSubtitle = (type, subject, payload) => {
    if (type === 'camp_status' || type === 'stock_report') return subject ? `Camp ${subject}` : 'Camp lead';
    if (type === 'road_status') return 'Road observation';
    if (type === 'water_level') return `Sector ${payload?.sector_id || subject || ''}`;
    if (type === 'verification_report') return subject ? `Camp ${subject}` : 'Field task';
    return subject || 'Field';
  };

  const getItemIcon = (type) => {
    if (type === 'camp_status' || type === 'stock_report') {
      return (
        <svg className="w-5 h-5 text-primary-container" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      );
    }
    if (type === 'road_status' || type === 'water_level') {
      return (
        <svg className="w-5 h-5 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      );
    }
    return (
      <svg className="w-5 h-5 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    );
  };

  const failedCount = outboxRows.filter((r) => r.status === 'failed').length;
  const pendingCount = outboxRows.filter((r) => r.status === 'pending' || r.status === 'sending').length + photoRows.length;
  const totalCount = outboxRows.length + photoRows.length;

  const lastSyncTimeStr = status.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Not synced';

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 py-4">
      {/* 1. DISPATCH SUMMARY CARD */}
      <div className="bg-white rounded-2xl p-5 border border-surface-container-high shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
            Field Dispatch Queue
          </span>
          <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary-container">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          </div>
        </div>

        <div>
          <h2 className="text-2xl font-black text-on-surface tracking-tight">
            {pendingCount > 0 ? `${pendingCount} waiting to send` : 'All dispatches sent'}
          </h2>
          <div className="flex items-center gap-1.5 text-xs text-on-surface-variant font-medium mt-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>Last sync {lastSyncTimeStr}</span>
          </div>
        </div>

        <div className="p-3 bg-surface-container/60 rounded-xl text-xs text-on-surface-variant">
          Auto-sync pauses while connection is unavailable
        </div>

        <button
          type="button"
          disabled={status.syncing || !status.browserOnline}
          onClick={() => syncOnce({ reason: 'outbox_manual', ignoreBackoff: true })}
          className="w-full min-h-[46px] rounded-xl bg-primary-container text-white font-bold text-sm shadow hover:opacity-95 active:scale-[0.99] disabled:opacity-40 transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <svg className={`w-4 h-4 ${status.syncing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          <span>{status.syncing ? 'Syncing now...' : 'Sync now'}</span>
        </button>
      </div>

      {/* 2. QUEUE RECORDS */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
            Queue Records ({totalCount})
          </span>
          {failedCount > 0 && (
            <span className="text-[11px] font-bold text-error flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-error"></span>
              {failedCount} action required
            </span>
          )}
        </div>

        {totalCount === 0 && sentRows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-surface-container-high p-8 text-center text-xs text-on-surface-variant shadow-xs">
            Queue is clean. All reports have been sent.
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Outbox Event Rows */}
            {outboxRows.map((row) => {
              const isFailed = row.status === 'failed';
              const isSending = row.status === 'sending';
              const friendlyType = getFriendlyTypeName(row.event?.type, row.event?.payload);
              const subtitle = getItemSubtitle(row.event?.type, row.event?.subject, row.event?.payload);
              const timeStr = row.createdAt
                ? new Date(row.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '';

              return (
                <div
                  key={row.id}
                  className={`bg-white rounded-2xl p-4 border transition shadow-xs space-y-2.5 ${
                    isFailed
                      ? 'border-l-4 border-l-error border-surface-container-high bg-error-container/10'
                      : 'border-surface-container-high'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center shrink-0">
                        {getItemIcon(row.event?.type)}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-bold text-sm text-on-surface truncate">
                          {friendlyType}
                        </span>
                        <span className="text-xs text-on-surface-variant truncate">
                          {subtitle}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0 gap-1">
                      <span className="text-[11px] text-on-surface-variant font-mono">
                        {timeStr}
                      </span>
                      {isFailed ? (
                        <span className="px-2 py-0.5 rounded-full bg-error-container text-error font-bold text-[10px]">
                          Failed
                        </span>
                      ) : isSending ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px] animate-pulse">
                          Sending
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100/70 text-amber-900 border border-amber-200 font-bold text-[10px]">
                          Waiting
                        </span>
                      )}
                    </div>
                  </div>

                  {isFailed && (
                    <button
                      type="button"
                      onClick={() => handleRetryEvent(row.id)}
                      disabled={retryingId === row.id}
                      className="w-full py-2 px-3 bg-white border border-error text-error font-bold text-xs rounded-xl hover:bg-error-container/20 active:scale-95 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>Failed - tap to retry</span>
                    </button>
                  )}
                </div>
              );
            })}

            {/* Photo Rows */}
            {photoRows.map((ph) => {
              const isFailed = ph.status === 'failed';
              return (
                <div
                  key={ph.photo_id}
                  className={`bg-white rounded-2xl p-4 border transition shadow-xs flex items-center justify-between ${
                    isFailed ? 'border-l-4 border-l-error border-surface-container-high' : 'border-surface-container-high'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary-container shrink-0">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                        <circle cx="12" cy="13" r="4" strokeWidth="2" />
                      </svg>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-bold text-sm text-on-surface">Photo (evidence)</span>
                      <span className="text-xs text-on-surface-variant font-mono">
                        {Math.round((ph.blob?.size || 0) / 1024)} KB
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isFailed ? (
                      <button
                        type="button"
                        onClick={() => handleRetryPhoto(ph.photo_id)}
                        className="px-2.5 py-1 bg-error-container text-error font-bold text-[10px] rounded-full hover:underline cursor-pointer"
                      >
                        Retry
                      </button>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 font-bold text-[10px]">
                        Waiting
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Sent Recent Rows */}
            {sentRows.map((sent) => {
              const friendlyType = getFriendlyTypeName(sent.type, sent.payload);
              const subtitle = getItemSubtitle(sent.type, sent.subject, sent.payload);
              const timeStr = sent.createdAt
                ? new Date(sent.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '';

              return (
                <div
                  key={sent.id}
                  className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-center justify-between"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#90f8ad]/20 text-[#005228] flex items-center justify-center shrink-0 font-bold">
                      ✓
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-bold text-sm text-on-surface truncate">
                        {friendlyType}
                      </span>
                      <span className="text-xs text-on-surface-variant truncate">
                        {subtitle}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end shrink-0 gap-1">
                    <span className="text-[11px] text-on-surface-variant font-mono">
                      {timeStr}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#90f8ad]/40 text-[#005228] font-bold text-[10px]">
                      Sent
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* FOOTER NOTICE */}
      <div className="flex items-center justify-center gap-2 text-xs text-on-surface-variant text-center px-4 pt-2">
        <svg className="w-4 h-4 text-on-surface-variant shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
        </svg>
        <span>Everything is stored safely on this phone until it is sent.</span>
      </div>
    </div>
  );
}
