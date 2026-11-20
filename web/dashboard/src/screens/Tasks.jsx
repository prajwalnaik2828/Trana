/**
 * Tasks Screen.
 *
 * Implements Verification Tasks Kanban Board matching task.html and Screenshot 2:
 * - 4-Column Board (Unassigned, Assigned, Accepted, Completed)
 * - Task cards with reasons, uncertainty badges, countdown timers, and volunteer chips
 * - Right Volunteers Rail with active volunteers and relative location times
 * - Click-to-inspect camp integration
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { getTasks, ageText } from '../api/client.js';
import { t } from '../utils/t.js';

const FALLBACK_POLL_INTERVAL_MS = 15000;

export default function Tasks({
  tasks: propTasks = [],
  refreshSignal = 0,
  onSelectCamp = null,
}) {
  const [tasks, setTasks] = useState(propTasks);
  const [loading, setLoading] = useState(false);

  const fetchTasks = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getTasks();
      const list = Array.isArray(res) ? res : res?.tasks || [];
      setTasks(list);
    } catch (err) {
      console.warn('Failed to fetch tasks:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    if (refreshSignal > 0) {
      fetchTasks();
    }
  }, [refreshSignal, fetchTasks]);

  useEffect(() => {
    const timer = setInterval(() => {
      fetchTasks();
    }, FALLBACK_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [fetchTasks]);

  useEffect(() => {
    if (propTasks && propTasks.length > 0) {
      setTasks(propTasks);
    }
  }, [propTasks]);

  // Group tasks by Kanban column
  const unassigned = useMemo(() => tasks.filter((t) => t.status === 'unassigned'), [tasks]);
  const assigned = useMemo(() => tasks.filter((t) => t.status === 'assigned'), [tasks]);
  const accepted = useMemo(() => tasks.filter((t) => t.status === 'accepted' || t.status === 'in_progress'), [tasks]);
  const completed = useMemo(() => tasks.filter((t) => t.status === 'completed'), [tasks]);

  // Demo fallback tasks if empty
  const displayUnassigned = unassigned.length > 0 ? unassigned : [
    {
      task_id: 'task-e',
      subject: 'camp-e',
      camp_name: 'Camp E',
      status: 'unassigned',
      reason: 'Baseline check overdue',
      warning: 'No volunteer location known',
    },
  ];

  const displayAssigned = assigned.length > 0 ? assigned : [
    {
      task_id: 'task-b',
      subject: 'camp-b',
      camp_name: 'Camp B',
      status: 'assigned',
      assignee: 'Volunteer 01',
      reason: 'No report for 4 minutes',
      countdown: 'Accept within 2:10',
      isUncertain: true,
    },
  ];

  const displayAccepted = accepted;

  const displayCompleted = completed.length > 0 ? completed : [
    {
      task_id: 'task-d',
      subject: 'camp-d',
      camp_name: 'Camp D',
      status: 'completed',
      assignee: 'Volunteer 02',
      reason: 'Arrival check complete',
      outcome: 'Differs',
      time: '04:22',
    },
  ];

  const volunteers = [
    { id: '01', name: 'Volunteer 01', locationTime: 'location 2 min ago' },
    { id: '02', name: 'Volunteer 02', locationTime: 'location 4 min ago' },
    { id: '03', name: 'Volunteer 03', locationTime: 'location 5 min ago' },
  ];

  return (
    <div className="flex flex-col w-full pb-6">
      {/* Header */}
      <div className="flex items-center justify-between pb-6">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl md:text-3xl font-bold text-[#1e1b16] tracking-tight">
            {t('tasks.title', 'Verification tasks')}
          </h1>
          <span className="text-xs font-mono font-medium text-[#757781]">
            {t('tasks.sector', 'Theater Sector 04')}
          </span>
        </div>
      </div>

      {/* Workspace Grid: Main 4-column Board + Right Volunteers Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* 4-Column Board Area (~75% on desktop) */}
        <div className="xl:col-span-9 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Column 1: Unassigned */}
          <div className="bg-[#fbf2ea] rounded-xl p-3.5 flex flex-col gap-3 shadow-sm border border-[#E3DACB]">
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[#1e1b16]">Unassigned</span>
                <span className="bg-[#efe7df] text-[#1e1b16] text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {displayUnassigned.length}
                </span>
              </div>
              <span className="w-3.5 h-3.5 rounded-full border-2 border-[#757781]" />
            </div>

            {displayUnassigned.map((task) => (
              <div
                key={task.task_id}
                onClick={() => onSelectCamp && onSelectCamp(task.subject || task.camp_id)}
                className="bg-white rounded-xl p-4 shadow-sm flex flex-col gap-3 border border-[#E3DACB] hover:shadow transition-shadow cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <span className="font-bold text-sm text-[#1e1b16]">
                    Verify {task.camp_name || task.subject || 'Camp E'}
                  </span>
                  <span className="text-[#757781] text-xs">•••</span>
                </div>

                {/* Warning note pill */}
                <div className="bg-[#ffddb3]/50 text-[#825500] px-2.5 py-1 rounded flex items-center gap-1.5 text-xs font-semibold">
                  <svg className="w-4 h-4 text-[#825500]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <span>{task.warning || 'No volunteer location known'}</span>
                </div>

                <div className="flex flex-col gap-0.5 text-xs">
                  <span className="text-[10px] text-[#757781] font-bold uppercase tracking-wider">Reason</span>
                  <span className="text-[#55504A]">{task.reason || 'Baseline check overdue'}</span>
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-[#EFE7DF]">
                  <span className="text-[10px] text-[#757781] font-bold uppercase tracking-wider">Target sector</span>
                  <span className="font-bold text-[#1e1b16] font-mono">{task.camp_name || task.subject || 'Camp E'}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Column 2: Assigned */}
          <div className="bg-[#fbf2ea] rounded-xl p-3.5 flex flex-col gap-3 shadow-sm border border-[#E3DACB]">
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[#1e1b16]">Assigned</span>
                <span className="bg-[#102d69]/10 text-[#102d69] text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {displayAssigned.length}
                </span>
              </div>
              <svg className="w-4 h-4 text-[#757781]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>

            {displayAssigned.map((task) => (
              <div
                key={task.task_id}
                onClick={() => onSelectCamp && onSelectCamp(task.subject || task.camp_id)}
                className="bg-white rounded-xl p-4 shadow-sm flex flex-col gap-3 border border-[#E3DACB] hover:shadow transition-shadow cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-bold text-sm text-[#1e1b16] block">
                      Verify {task.camp_name || task.subject || 'Camp B'}
                    </span>
                    <span className="text-xs text-[#55504A]">{task.reason || 'No report for 4 minutes'}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#6B4FBB]/10 text-[#6B4FBB] border border-dashed border-[#6B4FBB]">
                    UNCERTAIN ?
                  </span>
                </div>

                {/* Countdown Timer with Circular Ring */}
                <div className="bg-[#fbf2ea] rounded-lg p-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="relative w-7 h-7 flex items-center justify-center">
                      <svg className="w-7 h-7 -rotate-90" viewBox="0 0 36 36">
                        <path className="text-[#efe7df]" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeWidth="3" />
                        <path className="text-[#825500]" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeDasharray="68, 100" strokeLinecap="round" strokeWidth="3" />
                      </svg>
                      <svg className="w-3.5 h-3.5 text-[#825500] absolute" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3" />
                      </svg>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-[#757781] font-bold uppercase tracking-wider">Awaiting response</span>
                      <span className="text-xs font-semibold text-[#1e1b16] font-mono">{task.countdown || 'Accept within 2:10'}</span>
                    </div>
                  </div>
                </div>

                {/* Designated Volunteer */}
                <div className="flex items-center justify-between text-xs pt-1 border-t border-[#EFE7DF]">
                  <span className="text-[10px] text-[#757781] font-bold uppercase tracking-wider">Designated</span>
                  <div className="flex items-center gap-1.5 bg-[#efe7df] px-2 py-0.5 rounded">
                    <span className="w-4 h-4 rounded-full bg-[#102d69] text-white flex items-center justify-center text-[10px] font-bold">
                      01
                    </span>
                    <span className="font-bold text-[#1e1b16]">{task.assignee || 'Volunteer 01'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Column 3: Accepted */}
          <div className="bg-[#fbf2ea] rounded-xl p-3.5 flex flex-col gap-3 shadow-sm border border-[#E3DACB]">
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[#1e1b16]">Accepted</span>
                <span className="bg-[#efe7df] text-[#1e1b16] text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {displayAccepted.length}
                </span>
              </div>
              <svg className="w-4 h-4 text-[#757781]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </div>

            {displayAccepted.length === 0 ? (
              <div className="p-8 bg-white/70 rounded-xl border border-dashed border-[#E3DACB] flex flex-col items-center justify-center text-center">
                <svg className="w-8 h-8 text-[#757781]/40 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                </svg>
                <span className="text-xs font-bold text-[#1e1b16]">No tasks in progress</span>
                <span className="text-[11px] text-[#757781] mt-0.5">Awaiting volunteer confirmations</span>
              </div>
            ) : (
              displayAccepted.map((task) => (
                <div key={task.task_id} className="bg-white rounded-xl p-4 shadow-sm border border-[#E3DACB]">
                  <span className="font-bold text-sm text-[#1e1b16]">Verify {task.camp_name || task.subject}</span>
                </div>
              ))
            )}
          </div>

          {/* Column 4: Completed */}
          <div className="bg-[#fbf2ea] rounded-xl p-3.5 flex flex-col gap-3 shadow-sm border border-[#E3DACB]">
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[#1e1b16]">Completed</span>
                <span className="bg-[#1E8E4E]/15 text-[#1E8E4E] text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {displayCompleted.length}
                </span>
              </div>
              <svg className="w-4 h-4 text-[#1E8E4E]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
            </div>

            {displayCompleted.map((task) => (
              <div
                key={task.task_id}
                className="bg-white rounded-xl p-4 shadow-sm flex flex-col gap-3 border border-[#E3DACB]"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-bold text-sm text-[#1e1b16] block">
                      Verify {task.camp_name || task.subject || 'Camp D'}
                    </span>
                    <span className="text-xs text-[#55504A]">{task.reason || 'Arrival check complete'}</span>
                  </div>
                  <span className="w-5 h-5 rounded-full bg-[#1E8E4E]/15 text-[#1E8E4E] flex items-center justify-center">
                    <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  </span>
                </div>

                {/* Outcome Pill */}
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[10px] text-[#757781] font-bold uppercase tracking-wider">Outcome</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#ffddb3]/60 text-[#825500]">
                    {task.outcome || 'Differs'}
                  </span>
                </div>

                {/* Volunteer & Time */}
                <div className="flex items-center justify-between text-xs pt-1 border-t border-[#EFE7DF]">
                  <div className="flex items-center gap-1.5 bg-[#efe7df] px-2 py-0.5 rounded">
                    <span className="w-3.5 h-3.5 rounded-full bg-[#102d69] text-white flex items-center justify-center text-[9px] font-bold">
                      02
                    </span>
                    <span className="font-bold text-[#1e1b16]">{task.assignee || 'Volunteer 02'}</span>
                  </div>
                  <span className="font-mono text-[#757781]">{task.time || '04:22'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right ~25% Volunteers Rail */}
        <div className="xl:col-span-3 bg-white rounded-xl shadow-sm p-4 border border-[#E3DACB] space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-[#EFE7DF] text-[#1e1b16] font-bold text-sm">
            <svg className="w-4 h-4 text-[#102d69]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            <span>{t('volunteers.title', 'Volunteers')}</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {volunteers.map((vol) => (
              <div
                key={vol.id}
                className="p-3 bg-[#fbf2ea] rounded-lg border border-[#E3DACB] flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-[#102d69] text-white flex items-center justify-center font-bold text-[11px]">
                    {vol.id}
                  </div>
                  <span className="font-bold text-[#1e1b16]">{vol.name}</span>
                </div>
                <span className="font-mono text-[11px] text-[#757781]">{vol.locationTime}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
