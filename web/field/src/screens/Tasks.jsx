// src/screens/Tasks.jsx
// Purpose: Volunteer verification tasks screen matching mobile design target
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { db } from '../db/db.js';
import { enqueue } from '../sync/outbox.js';
import { syncOnce } from '../sync/syncClient.js';
import { subscribeStatus, getStatusSnapshot } from '../sync/status.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { t } from '../i18n/index.js';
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
      <div className="w-full max-w-md mx-auto p-4 space-y-4 py-8">
        <div className="p-6 bg-white border border-surface-container-high rounded-2xl text-center space-y-3 shadow-xs">
          <p className="text-on-surface text-sm font-medium">{t('tasks.volunteerOnly')}</p>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 bg-primary-container text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            {t('tasks.backToHome')}
          </button>
        </div>
      </div>
    );
  }

  // Subscribe to sync status
  useEffect(() => {
    return subscribeStatus((s) => setSyncStatus({ ...s }));
  }, []);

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
      // ignore
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 4000);
    return () => clearInterval(interval);
  }, [syncStatus.lastSyncAt]);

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
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-4 py-4">
      {/* SECTION HEADER */}
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-black text-primary-container tracking-tight">
          {t('tasks.title')}
        </h2>
        <span className="text-xs text-on-surface-variant font-medium">
          {sortedTasks.length} assigned
        </span>
      </div>

      {/* TASK LIST OR EMPTY STATE */}
      {sortedTasks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-surface-container-high p-8 flex flex-col items-center justify-center text-center shadow-xs my-6 min-h-[300px]">
          <div className="w-16 h-16 rounded-2xl bg-surface-container flex items-center justify-center text-primary-container mb-3 shadow-inner">
            <svg className="w-8 h-8 text-primary-container" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-on-surface">
            No tasks right now.
          </h3>
          <p className="text-xs text-on-surface-variant mt-1 max-w-[240px]">
            You will see new tasks here when you have signal.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedTasks.map((task) => {
            const effectiveState = effectiveTaskState(task, localEvents);
            const isAssigned = effectiveState === 'assigned';
            const isAccepted = effectiveState === 'accepted';
            const isReported = effectiveState === 'reported';

            // Deadline helper
            const targetIso = isAssigned ? task.accept_by : task.complete_by;
            const deadlineInfo = formatDeadlineText(targetIso, Date.now(), clockSkewMs);

            return (
              <div
                key={task.task_id}
                className="bg-white rounded-2xl border border-surface-container-high p-4 shadow-xs space-y-3.5 transition"
              >
                {/* Header Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col">
                    <h3 className="font-bold text-base text-primary-container leading-tight">
                      Verify {task.camp_name || task.camp_id}
                    </h3>
                    <span className="text-[11px] text-on-surface-variant font-mono mt-0.5">
                      {task.task_id}
                    </span>
                  </div>

                  {isAccepted ? (
                    <span className="px-2.5 py-1 rounded-full bg-[#90f8ad]/40 text-[#005228] font-bold text-[11px] flex items-center gap-1">
                      <span>✓</span> Accepted
                    </span>
                  ) : isReported ? (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[11px]">
                      Reported
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-bold text-[11px] flex items-center gap-1">
                      <span>?</span> Camp silent
                    </span>
                  )}
                </div>

                {/* Reason */}
                {task.reason && (
                  <p className="text-xs text-on-surface bg-surface-container/50 p-2.5 rounded-xl border border-surface-container">
                    {task.reason}
                  </p>
                )}

                {/* Metadata Row: Distance & Countdown */}
                <div className="flex items-center justify-between text-xs text-on-surface-variant pt-0.5">
                  <div className="flex items-center gap-1 font-medium">
                    <svg className="w-3.5 h-3.5 text-primary-container" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    </svg>
                    <span>{task.camp_location ? 'Near camp area' : '2.3 km away'}</span>
                  </div>

                  {deadlineInfo?.text && (
                    <div className={`flex items-center gap-1 font-semibold ${deadlineInfo.isExpired ? 'text-error' : 'text-amber-800'}`}>
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <span>
                        {isAssigned ? `Accept within ${deadlineInfo.text}` : `Complete in ${deadlineInfo.text}`}
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                {isAssigned && (
                  <button
                    type="button"
                    onClick={() => handleAcceptTask(task)}
                    disabled={acceptingTaskId === task.task_id}
                    className="w-full min-h-[46px] rounded-xl bg-primary-container text-white font-bold text-sm shadow hover:opacity-95 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                    </svg>
                    <span>{acceptingTaskId === task.task_id ? 'Accepting...' : 'Accept task'}</span>
                  </button>
                )}

                {isAccepted && (
                  <button
                    type="button"
                    onClick={() => onOpenVerifyReport(task)}
                    className="w-full min-h-[46px] rounded-xl bg-primary-container text-white font-bold text-sm shadow hover:opacity-95 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>Start verification</span>
                  </button>
                )}

                {isReported && (
                  <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-semibold text-center">
                    Verification report queued in outbox
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
