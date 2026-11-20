/**
 * Plan Screen.
 *
 * Displays:
 * 1. As-of plan metadata (plan_id, generated_at, state_version).
 * 2. Client-side diff panel on 409 plan_out_of_date or SSE plan_updated.
 * 3. ApproveBar with two-click approval, reason indicators, and delivery event merging.
 * 4. PlanTable showing sorted allocations with reasons, shortages, and notes.
 * 5. Deliveries section tracking allocation delivery status with idempotent "Mark delivered" actions.
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  getPlan,
  approvePlan,
  syncEvents,
  formatTime,
  USE_FIXTURES,
  ApiError,
} from '../api/client.js';
import PlanTable from '../components/PlanTable.jsx';
import ApproveBar from '../components/ApproveBar.jsx';
import PlanDiffPanel from '../components/PlanDiffPanel.jsx';

export default function Plan({
  camps = [],
  depots = [],
  events = [],
  cursor = null,
  session = null,
  isDisconnected = false,
  onMergeEvents = null,
  refreshSignal = 0,
}) {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planError, setPlanError] = useState(null);

  // Approval state
  const [isApproving, setIsApproving] = useState(false);
  const [approvedInfo, setApprovedInfo] = useState(null);
  const [approveError, setApproveError] = useState(null);

  // Plan diff state for 409 plan_out_of_date or live plan_updated
  const [planDiff, setPlanDiff] = useState(null);
  const planRef = useRef(null);

  // Delivery action states: allocation_id -> { event, status: 'sending'|'error'|'success', errorMsg }
  const [deliveryActions, setDeliveryActions] = useState({});

  const campMap = useMemo(() => new Map((camps || []).map((c) => [c.camp_id, c])), [camps]);

  /**
   * Client-side diff calculation between old and new plan.
   */
  const computeDiff = useCallback((oldP, newP) => {
    if (!oldP || !newP) return null;

    const oldVersion = oldP.state_version;
    const newVersion = newP.state_version;

    const oldMap = new Map();
    (oldP.allocations || []).forEach((a) => {
      oldMap.set(`${a.camp_id}:${a.item}`, a);
    });

    const newMap = new Map();
    (newP.allocations || []).forEach((a) => {
      newMap.set(`${a.camp_id}:${a.item}`, a);
    });

    const quantityChanges = [];
    const linesAdded = [];
    const linesRemoved = [];

    newMap.forEach((newA, key) => {
      const oldA = oldMap.get(key);
      const campName = campMap.get(newA.camp_id)?.name || newA.camp_id;
      if (!oldA) {
        linesAdded.push({
          camp_id: newA.camp_id,
          camp_name: campName,
          item: newA.item,
          quantity: newA.quantity,
          unit: newA.unit,
        });
      } else if (oldA.quantity !== newA.quantity) {
        quantityChanges.push({
          camp_id: newA.camp_id,
          camp_name: campName,
          item: newA.item,
          before: oldA.quantity,
          after: newA.quantity,
          unit: newA.unit,
        });
      }
    });

    oldMap.forEach((oldA, key) => {
      if (!newMap.has(key)) {
        const campName = campMap.get(oldA.camp_id)?.name || oldA.camp_id;
        linesRemoved.push({
          camp_id: oldA.camp_id,
          camp_name: campName,
          item: oldA.item,
          quantity: oldA.quantity,
          unit: oldA.unit,
        });
      }
    });

    const oldNotesSet = new Set(oldP.notes || []);
    const newNotes = (newP.notes || []).filter((n) => !oldNotesSet.has(n));

    const changed =
      oldVersion !== newVersion ||
      quantityChanges.length > 0 ||
      linesAdded.length > 0 ||
      linesRemoved.length > 0 ||
      newNotes.length > 0;

    if (!changed) return null;

    return {
      oldVersion,
      newVersion,
      quantityChanges,
      linesAdded,
      linesRemoved,
      newNotes,
    };
  }, [campMap]);

  /**
   * Fetch current recommended plan.
   * If showDiff is true and we already have a plan loaded, computes client-side diff.
   */
  const loadPlan = useCallback(async (showDiff = false) => {
    try {
      const newPlan = await getPlan();
      if (showDiff && planRef.current) {
        const diff = computeDiff(planRef.current, newPlan);
        if (diff) {
          setPlanDiff(diff);
        }
      }
      setPlan(newPlan);
      planRef.current = newPlan;
      setPlanError(null);
    } catch (err) {
      console.warn('Failed to fetch plan:', err);
      setPlanError(err.message || 'Failed to load plan');
    } finally {
      setLoading(false);
    }
  }, [computeDiff]);

  // Initial load
  useEffect(() => {
    loadPlan(false);
  }, [loadPlan]);

  // Refresh plan on external signal (e.g. SSE plan_updated or state_changed)
  useEffect(() => {
    if (refreshSignal > 0) {
      loadPlan(true);
    }
  }, [refreshSignal, loadPlan]);

  // Determine if this plan is already approved in events list
  const isAlreadyApproved = useMemo(() => {
    if (!plan?.plan_id || !events) return false;
    return events.some(
      (e) =>
        e.type === 'decision' &&
        (e.subject === plan.plan_id || e.payload?.plan_id === plan.plan_id) &&
        e.payload?.action === 'approved'
    );
  }, [plan?.plan_id, events]);

  // Disabled condition and reason for ApproveBar
  const disabledReason = useMemo(() => {
    if (USE_FIXTURES) return 'Disabled in fixture mode';
    if (isDisconnected) return 'Backend unreachable';
    if (!plan?.allocations || plan.allocations.length === 0) return 'No allocations to approve';
    if (isAlreadyApproved) return 'Plan already approved';
    return null;
  }, [isDisconnected, plan?.allocations, isAlreadyApproved]);

  /**
   * Handle Approval Flow.
   */
  const handleApprove = async () => {
    if (!plan?.plan_id || disabledReason) return;
    setIsApproving(true);
    setApproveError(null);

    try {
      const res = await approvePlan(plan.plan_id);

      // On HTTP 200: show "Approved" with number of delivery lines
      const deliveryEvents = res.delivery_events || [];
      setApprovedInfo({
        deliveryCount: deliveryEvents.length,
      });

      // Merge decision_event and delivery_events into events list
      if (onMergeEvents) {
        const toMerge = [];
        if (res.decision_event) toMerge.push(res.decision_event);
        toMerge.push(...deliveryEvents);
        onMergeEvents(toMerge);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.error === 'plan_out_of_date')) {
        // Plan out of date: refetch plan and show diff panel
        await loadPlan(true);
        setApproveError('Plan was out of date. Updated plan loaded; please review and confirm again.');
      } else {
        setApproveError(err.message || 'Failed to approve plan');
      }
    } finally {
      setIsApproving(false);
    }
  };

  /**
   * Extract latest delivery_update per allocation_id from events list.
   */
  const deliveries = useMemo(() => {
    const deliveryEvents = (events || []).filter((e) => e.type === 'delivery_update');
    const latestByAlloc = new Map();

    deliveryEvents.forEach((ev) => {
      const allocId = ev.payload?.allocation_id || ev.subject;
      if (!allocId) return;

      const existing = latestByAlloc.get(allocId);
      if (!existing) {
        latestByAlloc.set(allocId, ev);
      } else {
        const seqExisting = existing.seq ?? 0;
        const seqCurrent = ev.seq ?? 0;
        if (seqCurrent > seqExisting) {
          latestByAlloc.set(allocId, ev);
        } else if (seqCurrent === seqExisting) {
          const tA = new Date(existing.server_time || existing.device_time || 0).getTime();
          const tB = new Date(ev.server_time || ev.device_time || 0).getTime();
          if (tB >= tA) {
            latestByAlloc.set(allocId, ev);
          }
        }
      }
    });

    return Array.from(latestByAlloc.values()).map((ev) => ({
      allocation_id: ev.payload?.allocation_id || ev.subject,
      camp_id: ev.payload?.camp_id,
      camp_name: campMap.get(ev.payload?.camp_id)?.name || ev.payload?.camp_id || 'Unknown Camp',
      item: ev.payload?.item,
      quantity: ev.payload?.quantity,
      status: ev.payload?.status || 'assigned',
      rawEvent: ev,
    }));
  }, [events, campMap]);

  /**
   * Handle "Mark delivered" action.
   * Generates crypto.randomUUID() once per click and reuses on retry.
   */
  const handleMarkDelivered = async (item) => {
    const allocId = item.allocation_id;
    const existing = deliveryActions[allocId]?.event;

    const eventToSend = existing || {
      id: crypto.randomUUID(),
      type: 'delivery_update',
      subject: allocId,
      payload: {
        allocation_id: allocId,
        camp_id: item.camp_id,
        item: item.item,
        quantity: item.quantity,
        status: 'delivered',
      },
      severity: 'info',
      source: 'coordinator',
      author_id: session?.user_id || 'coord-01',
      device_time: new Date().toISOString(),
      schema_version: '1',
    };

    setDeliveryActions((prev) => ({
      ...prev,
      [allocId]: {
        event: eventToSend,
        status: 'sending',
        errorMsg: null,
      },
    }));

    try {
      await syncEvents([eventToSend], cursor);
      setDeliveryActions((prev) => ({
        ...prev,
        [allocId]: {
          event: eventToSend,
          status: 'success',
          errorMsg: null,
        },
      }));

      // Optimistically or server-confirmed merge into event list
      if (onMergeEvents) {
        onMergeEvents([
          {
            ...eventToSend,
            server_time: new Date().toISOString(),
            seq: (item.rawEvent?.seq || 0) + 1,
          },
        ]);
      }
    } catch (err) {
      console.warn('syncEvents mark delivered failed:', err);
      // Offline / network failure -> show "Not sent: network unavailable" and Retry button
      setDeliveryActions((prev) => ({
        ...prev,
        [allocId]: {
          event: eventToSend,
          status: 'error',
          errorMsg: 'Not sent: network unavailable',
        },
      }));
    }
  };

  if (loading && !plan) {
    return (
      <div className="p-8 text-center text-slate-400">
        <div className="inline-block animate-spin text-2xl mb-2">↻</div>
        <p className="text-xs font-semibold">Loading recommended plan...</p>
      </div>
    );
  }

  if (planError && !plan) {
    return (
      <div className="p-6 bg-rose-950/60 border border-rose-800 rounded-lg text-center text-rose-300">
        <h3 className="font-bold text-sm mb-1">Failed to load plan</h3>
        <p className="text-xs mb-3">{planError}</p>
        <button
          onClick={() => loadPlan(false)}
          className="px-3 py-1.5 rounded text-xs bg-rose-800 hover:bg-rose-700 text-white font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-8">
      {/* Plan Header Metadata ("as of" information) */}
      <div className="bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-lg">📋</span>
          <div>
            <h2 className="text-sm font-extrabold text-white uppercase tracking-wider">
              Relief Allocation Plan
            </h2>
            <div className="flex items-center gap-3 text-slate-400 mt-0.5 font-mono text-[11px]">
              <span>
                Plan ID: <strong className="text-slate-200">{plan?.plan_id}</strong>
              </span>
              <span>•</span>
              <span>
                Generated at: <strong className="text-slate-200">{formatTime(plan?.generated_at)}</strong>
              </span>
              <span>•</span>
              <span>
                State version: <strong className="text-slate-200">{plan?.state_version}</strong>
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={() => loadPlan(true)}
          className="text-xs px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition"
        >
          ↻ Refresh
        </button>
      </div>

      {/* Plan Changed Diff Panel (on 409 plan_out_of_date or SSE plan_updated) */}
      {planDiff && (
        <PlanDiffPanel
          diff={planDiff}
          onDismiss={() => setPlanDiff(null)}
        />
      )}

      {/* Approve Bar */}
      <ApproveBar
        planId={plan?.plan_id}
        disabled={Boolean(disabledReason)}
        disabledReason={disabledReason}
        onApprove={handleApprove}
        isSubmitting={isApproving}
        approvedInfo={approvedInfo}
        errorMessage={approveError}
      />

      {/* Plan Table with Allocations, Shortages, Notes & Disclaimer */}
      <PlanTable plan={plan} camps={camps} depots={depots} />

      {/* Deliveries Section */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-lg overflow-hidden shadow">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">
            Active Deliveries ({deliveries.length})
          </h3>
          <span className="text-xs text-slate-400">
            Latest delivery updates per allocation
          </span>
        </div>

        {deliveries.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 italic">
            No active deliveries recorded. Once a plan is approved, assigned deliveries will appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-semibold uppercase text-[11px] tracking-wider">
                  <th className="py-2.5 px-3">Allocation ID</th>
                  <th className="py-2.5 px-3">Camp</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3 text-right">Quantity</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {deliveries.map((del) => {
                  const action = deliveryActions[del.allocation_id];
                  const currentStatus = action?.status === 'success' ? 'delivered' : del.status;
                  const canDeliver = currentStatus === 'assigned' || currentStatus === 'in_transit';

                  return (
                    <tr key={del.allocation_id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-3 font-mono text-slate-300">
                        {del.allocation_id}
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-100">
                        {del.camp_name}
                      </td>
                      <td className="py-3 px-3 capitalize text-slate-300">
                        {del.item}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-200">
                        {del.quantity ? del.quantity.toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            currentStatus === 'delivered'
                              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60'
                              : currentStatus === 'in_transit'
                              ? 'bg-amber-950/80 text-amber-300 border-amber-700/60'
                              : 'bg-blue-950/80 text-blue-300 border-blue-700/60'
                          }`}
                        >
                          {currentStatus.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {currentStatus === 'delivered' ? (
                          <span className="text-emerald-400 font-semibold text-xs">
                            ✓ Delivered
                          </span>
                        ) : action?.status === 'sending' ? (
                          <span className="text-slate-400 text-xs animate-pulse">
                            Sending...
                          </span>
                        ) : action?.status === 'error' ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-rose-400 text-[11px] font-medium">
                              Not sent: network unavailable
                            </span>
                            <button
                              onClick={() => handleMarkDelivered(del)}
                              className="px-2.5 py-1 rounded text-xs font-bold bg-rose-700 hover:bg-rose-600 text-white shadow transition"
                            >
                              Retry
                            </button>
                          </div>
                        ) : canDeliver ? (
                          <button
                            onClick={() => handleMarkDelivered(del)}
                            className="px-3 py-1 rounded text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white shadow transition"
                          >
                            Mark delivered
                          </button>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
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
