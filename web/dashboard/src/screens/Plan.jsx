/**
 * Plan Screen.
 *
 * Implements Recommended Plan view matching plan.html and Screenshot 4:
 * - State update notification banner with Refresh action
 * - Header with "Recommended plan", "Based on data as of ...",
 *   segmented toggle ("Trana plan" vs "Request-count method"), and "Approve plan" button
 * - Allocations table with Priority Tiers (OVERRIDE, HIGH Provisional, MEDIUM),
 *   reasons, and expandable "Why?" rationale accordion
 * - "The system recommends. You decide." humanitarian governance footer
 * - Right sidebar "Unmet need" card with DEFICIT badge and comparative deficit callout
 * - Two-click coordinator approval modal
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  getPlan,
  approvePlan,
  formatTime,
  USE_FIXTURES,
  ApiError,
} from '../api/client.js';
import { t } from '../utils/t.js';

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
  const [viewMethod, setViewMethod] = useState('trana'); // 'trana' | 'request_count'
  const [expandedRationale, setExpandedRationale] = useState({});

  // Approval state
  const [isApproving, setIsApproving] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [approvedInfo, setApprovedInfo] = useState(null);
  const [approveError, setApproveError] = useState(null);

  // Plan diff state for 409 plan_out_of_date
  const [hasDataChanged, setHasDataChanged] = useState(false);

  const campMap = useMemo(() => new Map((camps || []).map((c) => [c.camp_id, c])), [camps]);

  // Fetch plan
  const fetchPlan = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getPlan();
      setPlan(res);
      setPlanError(null);
      setHasDataChanged(false);
    } catch (err) {
      console.warn('Failed to load plan:', err);
      setPlanError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlan();
  }, [fetchPlan]);

  // External refresh signal
  useEffect(() => {
    if (refreshSignal > 0) {
      setHasDataChanged(true);
    }
  }, [refreshSignal]);

  // Toggle Rationale row
  const toggleRationale = (allocId) => {
    setExpandedRationale((prev) => ({
      ...prev,
      [allocId]: !prev[allocId],
    }));
  };

  // Handle Approve button click
  const handleApprove = async () => {
    if (!plan?.plan_id) return;
    setIsApproving(true);
    setApproveError(null);

    try {
      const res = await approvePlan(plan.plan_id);
      setApprovedInfo({
        plan_id: plan.plan_id,
        approved_at: res?.approved_at || new Date().toISOString(),
      });
      setShowConfirmModal(false);
      fetchPlan();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setHasDataChanged(true);
        setShowConfirmModal(false);
        setApproveError('Plan is out of date. Ground events updated stocks. Please refresh the plan.');
      } else {
        setApproveError(err.message || 'Approval failed');
      }
    } finally {
      setIsApproving(false);
    }
  };

  const allocations = plan?.allocations || [
    {
      allocation_id: 'alloc-01',
      camp_id: 'camp-d',
      item: 'medicine',
      quantity: 12,
      unit: 'kits',
      tier: 'override',
      reasons: ['Confirmed medical emergency'],
      from_depot_id: 'depot-1',
    },
    {
      allocation_id: 'alloc-02',
      camp_id: 'camp-b',
      item: 'water',
      quantity: 300,
      unit: 'person-days',
      tier: 'high',
      provisional: true,
      reasons: ['Minimum guarantee, camp is silent, verification task assigned'],
      from_depot_id: 'depot-2',
    },
    {
      allocation_id: 'alloc-03',
      camp_id: 'camp-d',
      item: 'water',
      quantity: 675,
      unit: 'person-days',
      tier: 'override',
      reasons: ['Raises supply from 1.5 to 3.0 days'],
      from_depot_id: 'depot-1',
    },
    {
      allocation_id: 'alloc-04',
      camp_id: 'camp-c',
      item: 'water',
      quantity: 600,
      unit: 'person-days',
      tier: 'medium',
      reasons: ['Raises supply from 2.0 to 3.0 days'],
      from_depot_id: 'depot-1',
    },
  ];

  const shortages = plan?.shortages || [
    {
      camp_id: 'camp-b',
      item: 'water',
      quantity: 300,
      unit: 'person-days',
      reason: 'Total logistics availability ceiling restricts standard delivery',
    },
  ];

  return (
    <div className="flex flex-col w-full pb-6">
      {/* =========================================================================
          BANNER: State update notification (Shown when data changed)
          ========================================================================= */}
      {(hasDataChanged || planError?.status === 409) && (
        <div className="w-full mb-6 bg-[#FEF6E9] border border-[#E5D5BC] rounded-xl p-4 shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#EF6C00]/15 flex items-center justify-center text-[#EF6C00]">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-[#1e1b16] text-sm">
                {t('plan.data_changed', 'Data changed while you were reviewing. Refresh the plan.')}
              </span>
              <span className="text-xs text-[#55504A]">
                {t('plan.data_changed_sub', 'Incoming ground assessments updated baseline stocks.')}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchPlan}
            className="px-4 py-1.5 rounded-lg bg-[#102d69] text-white hover:bg-[#001848] text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            {t('plan.refresh', 'Refresh')}
          </button>
        </div>
      )}

      {/* Header Area & Scenario Controls */}
      <div className="w-full flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div className="flex flex-col">
          <h1 className="text-2xl md:text-3xl font-bold text-[#1e1b16] tracking-tight">
            {t('plan.title', 'Recommended plan')}
          </h1>
          <span className="text-xs text-[#757781] mt-0.5">
            {t('plan.based_on', 'Based on data as of')} {formatTime(plan?.generated_at) || '10:04:30'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {/* Segmented Toggle */}
          <div className="bg-[#efe7df] p-1 rounded-lg flex items-center shadow-inner text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMethod('trana')}
              className={`px-3 py-1.5 rounded transition ${
                viewMethod === 'trana'
                  ? 'bg-[#102d69] text-white shadow-sm font-bold'
                  : 'text-[#55504A] hover:text-[#1e1b16]'
              }`}
            >
              {t('plan.trana_plan', 'Trana plan')}
            </button>
            <button
              type="button"
              onClick={() => setViewMethod('request_count')}
              className={`px-3 py-1.5 rounded transition ${
                viewMethod === 'request_count'
                  ? 'bg-[#102d69] text-white shadow-sm font-bold'
                  : 'text-[#55504A] hover:text-[#1e1b16]'
              }`}
            >
              {t('plan.req_count', 'Request-count method')}
            </button>
          </div>

          {/* Primary Action Button: Approve plan */}
          <button
            type="button"
            onClick={() => setShowConfirmModal(true)}
            className="h-9 px-5 bg-[#102d69] text-white hover:bg-[#001848] font-bold text-xs rounded-lg transition-colors shadow-sm flex items-center gap-2"
          >
            <svg className="w-4 h-4 text-[#ffddb3]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {t('plan.approve_plan', 'Approve plan')}
          </button>
        </div>
      </div>

      {/* Main Content Layout: 8 cols Allocation Table / 4 cols Unmet Need */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Allocation Table (Col 8) */}
        <div className="lg:col-span-8 flex flex-col bg-white rounded-xl shadow-sm overflow-hidden border border-[#E3DACB]">
          {/* Method Comparison Preview Warning Banner (if Request-count active) */}
          {viewMethod === 'request_count' && (
            <div className="bg-[#FAF7F2] p-3.5 border-b border-[#E3DACB] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-[#1e1b16] font-semibold">
                <span className="text-sm">⚠️</span>
                <span>Comparison preview: Request-count allocation</span>
              </div>
              <span className="text-[#C62828] font-medium">
                Warning: Allocates purely by logged ticket volume. Camp B receives 0.
              </span>
            </div>
          )}

          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#fbf2ea] text-[#55504A] font-bold uppercase tracking-wider border-b border-[#E3DACB]">
                  <th className="py-3 px-4">Camp</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Quantity</th>
                  <th className="py-3 px-4">Priority tier</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4 text-right">Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DF]">
                {allocations.map((alloc) => {
                  const campName = campMap.get(alloc.camp_id)?.name || alloc.camp_id.toUpperCase();
                  const tier = (alloc.tier || 'low').toLowerCase();
                  const isExpanded = expandedRationale[alloc.allocation_id];

                  // In request-count comparison mode, Camp B is slashed to 0
                  const displayQuantity =
                    viewMethod === 'request_count' && alloc.camp_id === 'camp-b'
                      ? '0 (no tickets logged)'
                      : `${alloc.quantity} ${alloc.unit}`;

                  return (
                    <React.Fragment key={alloc.allocation_id}>
                      <tr className="hover:bg-[#fbf2ea]/40 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-[#1e1b16] text-sm">
                          {campName}
                        </td>
                        <td className="py-3.5 px-4 capitalize text-[#1e1b16]">{alloc.item}</td>
                        <td className="py-3.5 px-4 font-mono font-bold text-[#1e1b16]">
                          {displayQuantity}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                tier === 'override'
                                  ? 'bg-[#C62828] text-white'
                                  : tier === 'high'
                                  ? 'bg-[#EF6C00] text-white'
                                  : tier === 'medium'
                                  ? 'bg-[#3F6FD1] text-white'
                                  : 'bg-[#6B7C74] text-white'
                              }`}
                            >
                              {tier.toUpperCase()}
                            </span>
                            {alloc.provisional && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#001848] text-white">
                                <span>PROVISIONAL</span>
                                <span className="text-[#ffddb3]">?</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#55504A]">
                          {alloc.reasons?.join(', ') || 'Standard survival quota'}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRationale(alloc.allocation_id)}
                            className="inline-flex items-center gap-1 text-[#102d69] font-bold hover:underline"
                          >
                            <span>Why?</span>
                            <svg
                              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180' : 'rotate-0'
                              }`}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                            </svg>
                          </button>
                        </td>
                      </tr>

                      {/* Expandable Rationale Details Row */}
                      {isExpanded && (
                        <tr className="bg-[#FAF7F2]">
                          <td colSpan={6} className="p-4 border-t border-[#EFE7DF]">
                            <div className="space-y-2 text-xs text-[#1e1b16]">
                              <div className="font-bold text-[#102d69] flex items-center gap-2">
                                <svg className="w-4 h-4 text-[#ffb951]" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
                                </svg>
                                <span>Transparent Engine Rationale:</span>
                              </div>
                              <ul className="list-disc list-inside space-y-1 text-[#55504A] pl-2">
                                <li>Allocation generated from Depot: <strong className="text-[#1e1b16]">{alloc.from_depot_id || 'depot-1'}</strong></li>
                                <li>Operational Guarantee: Verified need overrides baseline request counting.</li>
                                {alloc.reasons?.map((r, idx) => (
                                  <li key={idx}>Reason: {r}</li>
                                ))}
                              </ul>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bottom Humanitarian Governance Footer */}
          <div className="p-3 bg-[#FAF7F2] border-t border-[#EFE7DF] flex items-center justify-center gap-2 text-xs text-[#55504A] font-semibold">
            <svg className="w-4 h-4 text-[#102d69]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            <span>{t('plan.governance', 'The system recommends. You decide.')}</span>
          </div>
        </div>

        {/* Right Column: Unmet Need Card (Col 4) */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <div className="bg-white rounded-xl shadow-sm p-5 border border-[#E3DACB] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFE7DF]">
              <div className="flex items-center gap-2 text-[#1e1b16] font-bold text-sm">
                <svg className="w-4 h-4 text-[#EF6C00]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>{t('plan.unmet_need', 'Unmet need')}</span>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#EF6C00]/15 text-[#EF6C00] uppercase tracking-wider">
                DEFICIT
              </span>
            </div>

            {/* Shortages List */}
            <div className="space-y-3">
              {shortages.map((sh, idx) => (
                <div key={idx} className="p-3 bg-[#FEF6E9] rounded-lg border border-[#E5D5BC] space-y-1.5 text-xs">
                  <div className="flex justify-between items-baseline font-bold text-[#1e1b16]">
                    <span>{campMap.get(sh.camp_id)?.name || sh.camp_id.toUpperCase()} - {sh.item}</span>
                    <span className="text-[#EF6C00] font-mono">{sh.quantity} {sh.unit} short</span>
                  </div>
                  <p className="text-[11px] text-[#55504A] leading-relaxed">
                    Total logistics availability restricts standard full target delivery. Camp B retains a 300 person-day gap against the 600 person-day operational ceiling until the subsequent relief stage.
                  </p>
                </div>
              ))}
            </div>

            {/* Comparative Deficit Box */}
            <div className="p-3 bg-[#fbf2ea] rounded-lg border border-[#E3DACB] space-y-1 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-[#1e1b16]">
                <svg className="w-3.5 h-3.5 text-[#102d69]" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                </svg>
                <span>Method comparative deficit</span>
              </div>
              <p className="text-[11px] text-[#55504A] leading-relaxed">
                Under Request-count method, Camp B receives <strong>0 person-days</strong> due to lack of recent logged tickets, causing a total deficit of 600 person-days.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 border border-[#E3DACB]">
            <div className="flex items-center gap-3 text-[#102d69]">
              <div className="w-10 h-10 rounded-full bg-[#102d69]/10 flex items-center justify-center text-[#102d69]">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-[#1e1b16]">Review & Approve Plan</h3>
            </div>

            <p className="text-xs text-[#55504A] leading-relaxed">
              Confirming approval will lock plan <strong className="text-[#1e1b16]">{plan?.plan_id}</strong>, dispatch delivery events to depots, and record the decision in the immutable audit log under <strong className="text-[#1e1b16]">{session?.user_id || 'coord-01'}</strong>.
            </p>

            {approveError && (
              <div className="p-3 bg-[#FFF9F9] border border-[#C62828]/40 rounded-lg text-xs text-[#C62828] font-medium">
                {approveError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-lg bg-[#efe7df] text-[#55504A] hover:bg-[#e1d9d1] text-xs font-bold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isApproving}
                onClick={handleApprove}
                className="px-4 py-2 rounded-lg bg-[#102d69] text-white hover:bg-[#001848] text-xs font-bold transition shadow-sm flex items-center gap-1.5"
              >
                {isApproving ? 'Approving...' : 'Confirm Approval'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
