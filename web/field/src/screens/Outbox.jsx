// src/screens/Outbox.jsx
// Purpose: Outbox inspection screen showing queued events and photos with safe retry actions
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { db } from '../db/db.js';
import { syncOnce } from '../sync/syncClient.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { t } from '../i18n/index.js';
import { URGENT_TYPES } from '../lib/events.js';
import AsOfBadge from '../components/AsOfBadge.jsx';

export default function Outbox({ session, onBack }) {
  const status = useOnlineStatus();
  const [outboxRows, setOutboxRows] = useState([]);
  const [photoRows, setPhotoRows] = useState([]);
  const [clockSkewMs, setClockSkewMs] = useState(0);
  const [retryingId, setRetryingId] = useState(null);
  const [isRetryingAll, setIsRetryingAll] = useState(false);

  // Load outbox and photos
  const loadQueue = async () => {
    try {
      const [events, photos, metaRow] = await Promise.all([
        db.outbox.orderBy('createdAt').reverse().toArray(),
        db.photos.toArray(),
        db.meta.get('clockSkewMs'),
      ]);
      setOutboxRows(events || []);
      setPhotoRows(photos || []);
      if (typeof metaRow?.value === 'number') {
        setClockSkewMs(metaRow.value);
      }
    } catch {
      // Ignore read errors
    }
  };

  useEffect(() => {
    loadQueue();
    const interval = setInterval(loadQueue, 3000);
    return () => clearInterval(interval);
  }, [status.syncing]);

  // Retry a single outbox event row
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
      // Ignore
    } finally {
      setRetryingId(null);
    }
  };

  // Retry a single photo row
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
      // Ignore
    } finally {
      setRetryingId(null);
    }
  };

  // Retry all failed events and photos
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
      // Ignore
    } finally {
      setIsRetryingAll(false);
    }
  };

  const getFriendlyTypeName = (type) => {
    if (type === 'camp_status') return 'Camp Status Report';
    if (type === 'stock_report') return 'Camp Stock Report';
    if (type === 'shortage_request') return 'Shortage Supply Request';
    if (type === 'road_status') return 'Road Observation';
    if (type === 'water_level') return 'Flood Water Level';
    if (type === 'task_accepted') return 'Task Accepted';
    if (type === 'verification_report') return 'Camp Verification Report';
    if (type === 'volunteer_location') return 'Volunteer Location Update';
    return type;
  };

  const getRejectionExplanation = (reason) => {
    if (reason === 'invalid_schema') return t('outbox.rejectionInvalidSchema');
    if (reason === 'unknown_subject') return t('outbox.rejectionUnknownSubject');
    if (reason === 'unknown_type') return t('outbox.rejectionUnknownType');
    return reason;
  };

  const failedCount = outboxRows.filter((r) => r.status === 'failed').length;

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 pb-20">
      {/* Top Navigation */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('outbox.backToHome')}</span>
        </button>
        <span className="text-xs font-mono text-gray-500">
          {session?.display_name || session?.role}
        </span>
      </div>

      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t('outbox.title')}</h2>
        <p className="text-xs text-gray-600 mt-0.5">{t('outbox.subtitle')}</p>
      </div>

      {/* Summary Card */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-gray-100 pb-2">
          <div className="text-xs font-bold text-gray-800 uppercase tracking-wide">
            {t('outbox.statusSummary')}
          </div>
          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-gray-100">
            {status.browserOnline ? '🟢 Online' : '⚪ Offline'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="p-2 bg-sky-50 rounded-lg border border-sky-100">
            <span className="text-gray-500 block">{t('outbox.pendingEvents')}</span>
            <span className="text-lg font-bold text-sky-950 font-mono">
              {outboxRows.filter((r) => r.status === 'pending' || r.status === 'sending').length}
            </span>
          </div>

          <div className="p-2 bg-rose-50 rounded-lg border border-rose-100">
            <span className="text-gray-500 block">{t('outbox.failedEvents')}</span>
            <span className="text-lg font-bold text-rose-950 font-mono">{failedCount}</span>
          </div>

          <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-100">
            <span className="text-gray-500 block">{t('outbox.pendingPhotos')}</span>
            <span className="text-lg font-bold text-emerald-950 font-mono">{photoRows.length}</span>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="grid grid-cols-2 gap-2 pt-2">
          <button
            type="button"
            disabled={status.syncing || !status.browserOnline}
            onClick={() => syncOnce({ reason: 'outbox_manual', ignoreBackoff: true })}
            className="min-h-[44px] px-3 py-2 bg-sky-700 text-white rounded-xl text-xs font-bold hover:bg-sky-800 disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
          >
            {status.syncing ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>{t('banner.syncing')}</span>
              </>
            ) : (
              <span>{t('outbox.syncNowBtn')}</span>
            )}
          </button>

          <button
            type="button"
            disabled={failedCount === 0 || isRetryingAll}
            onClick={handleRetryAll}
            className="min-h-[44px] px-3 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
          >
            <span>{t('outbox.retryAllBtn')}</span>
          </button>
        </div>
      </div>

      {/* QUEUED EVENTS LIST */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
          <span>📨</span>
          <span>{t('outbox.eventsSection')}</span>
          <span className="text-xs font-normal text-gray-500">({outboxRows.length})</span>
        </h3>

        {outboxRows.length === 0 ? (
          <div className="p-6 bg-white border border-gray-200 rounded-xl text-center text-xs text-gray-500">
            {t('outbox.noEvents')}
          </div>
        ) : (
          outboxRows.map((row) => {
            const isUrgent = URGENT_TYPES.includes(row.event?.type);
            const isFailed = row.status === 'failed';
            const isSending = row.status === 'sending';

            let statusBadge = 'bg-sky-100 text-sky-900 border-sky-300';
            let statusText = t('outbox.statusWaiting');
            if (isSending) {
              statusBadge = 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse';
              statusText = t('outbox.statusSending');
            } else if (isFailed) {
              statusBadge = 'bg-rose-100 text-rose-900 border-rose-300';
              statusText = t('outbox.statusFailed');
            }

            return (
              <div
                key={row.id}
                className={`bg-white border rounded-xl p-3.5 shadow-sm space-y-2.5 ${
                  isFailed ? 'border-rose-300 ring-1 ring-rose-200' : 'border-gray-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-sm text-gray-900">
                        {getFriendlyTypeName(row.event?.type)}
                      </span>
                      {isUrgent && (
                        <span className="px-1.5 py-0.2 bg-rose-600 text-white text-[10px] font-bold rounded uppercase">
                          {t('outbox.urgentTag')}
                        </span>
                      )}
                    </div>
                    {row.event?.subject && (
                      <div className="text-xs font-mono text-gray-600 mt-0.5">
                        Subject: <strong>{row.event.subject}</strong>
                      </div>
                    )}
                  </div>

                  <span className={`px-2 py-0.5 text-xs font-bold uppercase rounded border ${statusBadge}`}>
                    {statusText}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1 border-t border-gray-100 font-sans">
                  <span>
                    {t('outbox.createdTime', {
                      time: new Date(row.createdAt).toLocaleTimeString(),
                    })}
                  </span>
                  <span>{t('outbox.attempts', { count: row.attempts || 0 })}</span>
                </div>

                {/* Error & Rejection Details for Failed Rows */}
                {isFailed && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs space-y-2">
                    {row.rejectedReason && (
                      <div className="text-rose-950 font-medium">
                        ⚠️ {getRejectionExplanation(row.rejectedReason)}
                      </div>
                    )}
                    {row.lastError && (
                      <div className="text-[11px] font-mono text-rose-800">
                        Error: {row.lastError}
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={retryingId === row.id}
                        onClick={() => handleRetryEvent(row.id)}
                        className="min-h-[40px] px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg font-bold text-xs cursor-pointer flex items-center gap-1"
                      >
                        {retryingId === row.id ? (
                          <>
                            <span className="animate-spin">⏳</span>
                            <span>{t('banner.syncing')}</span>
                          </>
                        ) : (
                          <span>🔄 {t('outbox.retryBtn')}</span>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* QUEUED PHOTOS LIST */}
      <div className="space-y-3 pt-2">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
          <span>📷</span>
          <span>{t('outbox.photosSection')}</span>
          <span className="text-xs font-normal text-gray-500">({photoRows.length})</span>
        </h3>

        {photoRows.length === 0 ? (
          <div className="p-6 bg-white border border-gray-200 rounded-xl text-center text-xs text-gray-500">
            {t('outbox.noPhotos')}
          </div>
        ) : (
          photoRows.map((photo) => {
            const isTooLarge = photo.lastError === 'too_large';
            const isFailed = photo.status === 'failed';
            const sizeKb = Math.round((photo.bytes || 0) / 1024);

            return (
              <div
                key={photo.photo_id}
                className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="font-mono text-gray-700 truncate max-w-[200px]" title={photo.photo_id}>
                    Photo: {photo.photo_id.substring(0, 8)}...
                  </div>
                  <span className="font-bold text-gray-900">{t('outbox.photoBytes', { size: sizeKb })}</span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-gray-500">
                  <span className="capitalize">{t('outbox.statusLabel')}: <strong>{photo.status}</strong></span>
                  <span>{t('outbox.attempts', { count: photo.attempts || 0 })}</span>
                </div>

                {isTooLarge && (
                  <div className="p-2 bg-amber-50 text-amber-900 rounded font-medium">
                    ⚠️ {t('outbox.photoTooLarge')}
                  </div>
                )}

                {isFailed && !isTooLarge && (
                  <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                    <span className="text-rose-800 text-[11px]">{photo.lastError || 'Upload failed'}</span>
                    <button
                      type="button"
                      disabled={retryingId === photo.photo_id}
                      onClick={() => handleRetryPhoto(photo.photo_id)}
                      className="min-h-[36px] px-2.5 py-1 bg-sky-700 text-white rounded text-xs font-bold cursor-pointer"
                    >
                      {t('outbox.retryBtn')}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
