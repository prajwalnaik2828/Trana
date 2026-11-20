/**
 * Tasks Screen.
 *
 * Displays active volunteer verification tasks and escalation alerts.
 * Features:
 * - Lists tasks from getTasks().
 * - Refreshed via SSE task_updated and fallback poll (15 seconds).
 * - Displays kind, camp_name, status, assignee, created_at, reason.
 * - Prominent alert banners for unassigned, unreachable, and expired tasks.
 * - Preserves "as of" metadata for offline readiness.
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { getTasks, formatTime } from '../api/client.js';

const FALLBACK_POLL_INTERVAL_MS = 15000;

const STATUS_STYLES = {
  unassigned: 'bg-amber-950/80 text-amber-300 border-amber-600/70',
  assigned: 'bg-blue-950/80 text-blue-300 border-blue-600/70',
  accepted: 'bg-indigo-950/80 text-indigo-300 border-indigo-600/70',
  completed: 'bg-emerald-950/80 text-emerald-300 border-emerald-600/70',
  unreachable: 'bg-rose-950/80 text-rose-300 border-rose-600/70',
  expired: 'bg-red-950/90 text-red-300 border-red-500 font-bold',
};

export default function Tasks({ tasks: initialTasks = [], refreshSignal = 0 }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [loading, setLoading] = useState(false);
  const [asOf, setAsOf] = useState(new Date().toISOString());
  const [error, setError] = useState(null);

  const fetchTasks = useCallback(async () => {
    try {
      const res = await getTasks();
      const list = Array.isArray(res) ? res : res?.tasks || [];
      setTasks(list);
      setAsOf(new Date().toISOString());
      setError(null);
    } catch (err) {
      console.warn('Failed to load tasks:', err);
      setError(err.message || 'Failed to fetch tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // Refresh on external SSE signal (task_updated)
  useEffect(() => {
    if (refreshSignal > 0) {
      fetchTasks();
    }
  }, [refreshSignal, fetchTasks]);

  // Fallback poll
  useEffect(() => {
    const timer = setInterval(() => {
      fetchTasks();
    }, FALLBACK_POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [fetchTasks]);

  // Update if parent passes updated tasks
  useEffect(() => {
    if (initialTasks && initialTasks.length > 0) {
      setTasks(initialTasks);
    }
  }, [initialTasks]);

  // Detect specific alert conditions
  const unassignedTasks = useMemo(() => tasks.filter((t) => t.status === 'unassigned'), [tasks]);
  const unreachableTasks = useMemo(() => tasks.filter((t) => t.status === 'unreachable'), [tasks]);
  const expiredTasks = useMemo(() => tasks.filter((t) => t.status === 'expired'), [tasks]);

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-8">
      {/* Header and As-of metadata */}
      <div className="bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow">
        <div className="flex items-center gap-2.5">
          <span className="text-lg">📋</span>
          <div>
            <h2 className="text-sm font-extrabold text-white uppercase tracking-wider">
              Field Verification Tasks ({tasks.length})
            </h2>
            <div className="text-slate-400 mt-0.5 font-mono text-[11px]">
              Tasks as of: <strong className="text-slate-200">{formatTime(asOf)}</strong>
            </div>
          </div>
        </div>

        <button
          onClick={fetchTasks}
          disabled={loading}
          className="text-xs px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition"
        >
          {loading ? 'Refreshing...' : '↻ Refresh'}
        </button>
      </div>

      {/* Alert Banners */}
      <div className="space-y-2.5">
        {/* Unassigned Warning (DECISION #3) */}
        {unassignedTasks.length > 0 && (
          <div className="bg-amber-950/80 border border-amber-600/80 text-amber-200 px-4 py-3 rounded-lg text-xs font-semibold flex items-center justify-between gap-3 shadow">
            <div className="flex items-center gap-2.5">
              <span className="text-base">⚠️</span>
              <span>
                No volunteer with a usable location yet: task unassigned ({unassignedTasks.length} {unassignedTasks.length === 1 ? 'task' : 'tasks'})
              </span>
            </div>
            <span className="text-[11px] font-mono text-amber-300/80">
              {unassignedTasks.map((t) => t.camp_name || t.camp_id).join(', ')}
            </span>
          </div>
        )}

        {/* Unreachable Alert (DECISION #5) */}
        {unreachableTasks.length > 0 && (
          <div className="bg-rose-950/80 border border-rose-600/80 text-rose-200 px-4 py-3 rounded-lg text-xs font-semibold flex items-center justify-between gap-3 shadow">
            <div className="flex items-center gap-2.5">
              <span className="text-base">⚠️</span>
              <span>
                Volunteer could not reach the camp: it stays uncertain ({unreachableTasks.length} {unreachableTasks.length === 1 ? 'task' : 'tasks'})
              </span>
            </div>
            <span className="text-[11px] font-mono text-rose-300/80">
              {unreachableTasks.map((t) => t.camp_name || t.camp_id).join(', ')}
            </span>
          </div>
        )}

        {/* Expired Critical Alert */}
        {expiredTasks.length > 0 && (
          <div className="bg-red-950/90 border border-red-500 text-red-100 px-4 py-3 rounded-lg text-xs font-bold flex items-center justify-between gap-3 shadow animate-pulse">
            <div className="flex items-center gap-2.5">
              <span className="text-base">🚨</span>
              <span>
                Task expired: escalate ({expiredTasks.length} {expiredTasks.length === 1 ? 'task' : 'tasks'})
              </span>
            </div>
            <span className="text-[11px] font-mono text-red-200">
              {expiredTasks.map((t) => t.camp_name || t.camp_id).join(', ')}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="bg-rose-950/60 border border-rose-800 text-rose-300 px-3 py-2 rounded text-xs">
          {error}
        </div>
      )}

      {/* Tasks Table */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-lg overflow-hidden shadow">
        <div className="px-4 py-3 border-b border-slate-800">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">
            Verification Queue
          </h3>
        </div>

        {tasks.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 italic">
            No verification tasks currently active.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-semibold uppercase text-[11px] tracking-wider">
                  <th className="py-2.5 px-3">Task ID</th>
                  <th className="py-2.5 px-3">Kind</th>
                  <th className="py-2.5 px-3">Camp</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Assignee</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {tasks.map((task) => {
                  const style = STATUS_STYLES[task.status] || STATUS_STYLES.assigned;

                  return (
                    <tr key={task.task_id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-3 font-mono font-bold text-slate-200">
                        {task.task_id}
                      </td>
                      <td className="py-3 px-3 text-slate-300 capitalize">
                        {task.kind?.replace('_', ' ') || 'Verify Camp'}
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-100">
                        {task.camp_name || task.camp_id}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${style}`}>
                          {task.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-300">
                        {task.assigned_to || (
                          <span className="text-slate-500 italic">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-400 font-mono">
                        {formatTime(task.created_at)}
                      </td>
                      <td className="py-3 px-3 text-slate-300 max-w-sm">
                        {task.reason}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
