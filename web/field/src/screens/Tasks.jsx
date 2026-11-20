// src/screens/Tasks.jsx
// Purpose: Volunteer verification tasks screen with offline accept and report workflow
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { db } from '../db/db.js';
import { enqueue } from '../sync/outbox.js';
import { syncOnce } from '../sync/syncClient.js';
import { subscribeStatus, getStatusSnapshot } from '../sync/status.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { t } from '../i18n/index.js';
import AsOfBadge from '../components/AsOfBadge.jsx';
import {
  effectiveTaskState,
  buildAcceptEvent,
  formatDeadlineText,
} from '../lib/tasks.js';

export default function Tasks({ session, onBack, onOpenVerifyReport }) {
  const { fix } = useGeolocation();
  const [tasks, setTasks] = useState([]);
  const [localEvents, setLocalEvents] = useState([]);
  const [outboxRows, setOutboxRows] = useState([]);
  const [clockSkewMs, setClockSkewMs] = useState(0);
  const [syncStatus, setSyncStatus] = useState(getStatusSnapshot());
  const [acceptingTaskId, setAcceptingTaskId] = useState(null);

  // Volunteer guard
  if (!session || session.role !== 'volunteer') {
    return (
      <div className="w-full max-w-md mx-auto p-4 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('tasks.backToHome')}</span>
        </button>
        <div className="p-6 bg-white border border-gray-200 rounded-xl text-center space-y-3">
          <p className="text-gray-700 text-sm">{t('tasks.volunteerOnly')}</p>
        </div>
      </div>
    );
  }

  // Subscribe to sync status
  useEffect(() => {
    return subscribeStatus((s) => setSyncStatus({ ...s }));
  }, []);

  // Load tasks, event log, outbox, and clock skew from Dexie
  const loadData = async () => {
    try {
      const [allTasks, events, outbox, metaRow] = await Promise.all([
        db.tasks.toArray(),
        db.eventLog.toArray(),
        db.outbox.toArray(),
        db.meta.get('clockSkewMs'),
      ]);

      setTasks(allTasks || []);
      setLocalEvents(events || []);
      setOutboxRows(outbox || []);
      if (typeof metaRow?.value === 'number') {
        setClockSkewMs(metaRow.value);
      }
    } catch {
      // Ignore read errors
    }
  };

  useEffect(() => {
    loadData();
  }, [syncStatus.lastSyncAt]);

  // Handle Manual Sync
  const handleSyncNow = async () => {
    try {
      await syncOnce({ reason: 'manual', ignoreBackoff: true });
      await loadData();
    } catch {
      // Handled in sync client
    }
  };

  // Handle Accept Task
  const handleAcceptTask = async (task) => {
    if (acceptingTaskId) return;
    setAcceptingTaskId(task.task_id);

    try {
      const acceptEv = buildAcceptEvent({
        session,
        fix,
        task,
      });
      await enqueue(acceptEv);
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to accept task');
    } finally {
      setAcceptingTaskId(null);
    }
  };

  // Sort tasks: accept_by asc, then created_at asc
  const sortedTasks = [...tasks].sort((a, b) => {
    const aAccept = a.accept_by ? new Date(a.accept_by).getTime() : Infinity;
    const bAccept = b.accept_by ? new Date(b.accept_by).getTime() : Infinity;
    if (aAccept !== bAccept) return aAccept - bAccept;
    const aCreated = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bCreated = b.created_at ? new Date(b.created_at).getTime() : 0;
    return aCreated - bCreated;
  });

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-4 pb-16">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('tasks.backToHome')}</span>
        </button>
        <span className="text-xs font-mono text-gray-500">
          {session?.display_name || t('home.roleVolunteer')}
        </span>
      </div>

      <div className="space-y-1">
        <h2 className="text-2xl font-bold text-gray-900">{t('tasks.title')}</h2>
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>{t('tasks.subtitle')}</span>
          <AsOfBadge iso={syncStatus.lastSyncAt} label="Sync" skewMs={clockSkewMs} />
        </div>
      </div>

      {/* Sync trigger card */}
      <div className="p-3 bg-sky-50 border border-sky-100 rounded-xl flex items-center justify-between">
        <div className="text-xs text-sky-900">
          <span>{t('tasks.newTasksNotice')}</span>
        </div>
        <button
          type="button"
          disabled={syncStatus.syncing}
          onClick={handleSyncNow}
          className="min-h-[40px] px-3 py-1.5 bg-sky-700 text-white rounded-lg text-xs font-semibold hover:bg-sky-800 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
        >
          {syncStatus.syncing ? (
            <>
              <span className="animate-spin">⏳</span>
              <span>{t('tasks.syncing')}</span>
            </>
          ) : (
            <>
              <span>🔄</span>
              <span>{t('tasks.syncNow')}</span>
            </>
          )}
        </button>
      </div>

      {/* Task List */}
      <div className="space-y-3">
        {sortedTasks.length === 0 ? (
          <div className="p-8 bg-white border border-gray-200 rounded-xl text-center space-y-2">
            <span className="text-3xl block">📋</span>
            <p className="font-semibold text-gray-700">{t('tasks.noTasks')}</p>
            {syncStatus.lastSyncAt && (
              <p className="text-xs text-gray-400">
                Last checked: {new Date(syncStatus.lastSyncAt).toLocaleTimeString()}
              </p>
            )}
          </div>
        ) : (
          sortedTasks.map((task) => {
            const effectiveState = effectiveTaskState(task, localEvents);

            const isReportQueued = outboxRows.some(
              (r) =>
                r.event?.type === 'verification_report' &&
                r.event?.payload?.task_id === task.task_id
            );

            const getStateBadgeClass = (st) => {
              if (st === 'assigned') return 'bg-amber-100 text-amber-900 border-amber-300';
              if (st === 'accepted') return 'bg-sky-100 text-sky-900 border-sky-300';
              if (st === 'reported') return 'bg-emerald-100 text-emerald-900 border-emerald-300';
              if (st === 'unreachable') return 'bg-rose-100 text-rose-900 border-rose-300';
              return 'bg-gray-100 text-gray-700 border-gray-300';
            };

            const getStateLabel = (st) => {
              if (st === 'assigned') return t('tasks.statusAssigned');
              if (st === 'accepted') return t('tasks.statusAccepted');
              if (st === 'reported') return t('tasks.statusReported');
              if (st === 'completed') return t('tasks.statusCompleted');
              if (st === 'unreachable') return t('tasks.statusUnreachable');
              if (st === 'expired') return t('tasks.statusExpired');
              return t('tasks.statusUnassigned');
            };

            return (
              <div
                key={task.task_id}
                className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3"
              >
                {/* Task Header & State Badge */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-base text-gray-900">
                      {task.camp_name || task.camp_id}
                    </h3>
                    <div className="text-xs text-gray-500 font-mono mt-0.5">
                      {task.task_id}
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 text-xs font-bold uppercase rounded border ${getStateBadgeClass(
                      effectiveState
                    )}`}
                  >
                    {getStateLabel(effectiveState)}
                  </span>
                </div>

                {/* Assignment reason */}
                {task.reason && (
                  <p className="text-xs text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-100">
                    <span className="font-semibold block text-gray-800 mb-0.5">
                      {t('verify.reasonHeading')}:
                    </span>
                    {task.reason}
                  </p>
                )}

                {/* Deadlines */}
                <div className="grid grid-cols-1 gap-1 text-xs text-gray-600 bg-sky-50/40 p-2.5 rounded-lg border border-sky-100">
                  {task.accept_by && (
                    <div>
                      <span className="font-medium text-gray-500">{t('tasks.acceptDeadline')}:</span>{' '}
                      <span className="font-mono font-semibold">
                        {formatDeadlineText(task.accept_by, { skewMs: clockSkewMs })}
                      </span>
                    </div>
                  )}
                  {task.complete_by && (
                    <div>
                      <span className="font-medium text-gray-500">{t('tasks.completeDeadline')}:</span>{' '}
                      <span className="font-mono font-semibold">
                        {formatDeadlineText(task.complete_by, { skewMs: clockSkewMs })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Coordinates & Map Link */}
                {task.camp_location &&
                  typeof task.camp_location.lat === 'number' &&
                  typeof task.camp_location.lng === 'number' && (
                    <div className="text-xs text-gray-600 flex items-center justify-between pt-1">
                      <span className="font-mono">
                        📍 {task.camp_location.lat.toFixed(4)}, {task.camp_location.lng.toFixed(4)}
                      </span>
                      <a
                        href={`geo:${task.camp_location.lat},${task.camp_location.lng}?q=${
                          task.camp_location.lat
                        },${task.camp_location.lng}(${encodeURIComponent(task.camp_name || '')})`}
                        className="text-sky-700 hover:text-sky-900 font-semibold underline"
                      >
                        {t('tasks.openMaps')}
                      </a>
                    </div>
                  )}

                {/* Actions per effective state */}
                <div className="pt-2 border-t border-gray-100">
                  {effectiveState === 'assigned' && (
                    <button
                      type="button"
                      disabled={acceptingTaskId === task.task_id}
                      onClick={() => handleAcceptTask(task)}
                      className="w-full min-h-[48px] py-2.5 px-4 bg-sky-700 hover:bg-sky-800 text-white font-bold text-sm rounded-xl transition active:scale-[0.99] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 shadow-sm"
                    >
                      {acceptingTaskId === task.task_id ? (
                        <>
                          <span className="animate-spin">⏳</span>
                          <span>{t('tasks.accepting')}</span>
                        </>
                      ) : (
                        <span>{t('tasks.acceptBtn')}</span>
                      )}
                    </button>
                  )}

                  {effectiveState === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => onOpenVerifyReport(task)}
                      className="w-full min-h-[48px] py-2.5 px-4 bg-gradient-to-r from-emerald-700 to-emerald-800 hover:from-emerald-800 hover:to-emerald-900 text-white font-bold text-sm rounded-xl transition active:scale-[0.99] cursor-pointer flex items-center justify-center gap-2 shadow-sm"
                    >
                      <span>📝</span>
                      <span>{t('tasks.reportBtn')}</span>
                    </button>
                  )}

                  {effectiveState === 'reported' && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between font-medium">
                      <span>✓ {t('tasks.reportSaved')}</span>
                      <span className="text-[11px] font-mono">
                        {isReportQueued ? t('tasks.queuedForSync') : t('tasks.synced')}
                      </span>
                    </div>
                  )}

                  {['completed', 'unreachable', 'expired'].includes(effectiveState) && (
                    <div className="text-xs text-gray-500 italic text-center py-1">
                      Task {effectiveState}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
