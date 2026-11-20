/**
 * ApproveBar Component.
 *
 * Provides two-click deliberate approval for the current recommended plan.
 * Validates disabled conditions with human-readable reasons:
 * - Fixture mode
 * - Disconnected backend
 * - Empty allocations
 * - Already approved in events log
 *
 * Owner: Person C (Command).
 */

import React, { useState } from 'react';

export default function ApproveBar({
  planId,
  disabled,
  disabledReason,
  onApprove,
  isSubmitting,
  approvedInfo,
  errorMessage,
}) {
  const [confirming, setConfirming] = useState(false);

  const handleInitialClick = () => {
    if (disabled || isSubmitting) return;
    setConfirming(true);
  };

  const handleCancel = () => {
    setConfirming(false);
  };

  const handleConfirm = async () => {
    if (disabled || isSubmitting) return;
    try {
      await onApprove();
      setConfirming(false);
    } catch {
      // Error handling is handled in parent; keep cancel/confirm intact
      setConfirming(false);
    }
  };

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-4 shadow">
      {/* Plan Identification */}
      <div className="flex items-center gap-3">
        <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
          Plan ID:
        </span>
        <span className="font-mono font-bold text-sm text-slate-100 bg-slate-900 border border-slate-800 px-2.5 py-1 rounded">
          {planId || 'None'}
        </span>
      </div>

      {/* Action and Status Area */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Error message if any */}
        {errorMessage && (
          <span className="text-xs text-rose-400 font-semibold bg-rose-950/50 border border-rose-800 px-2.5 py-1 rounded">
            {errorMessage}
          </span>
        )}

        {/* Successful approval badge */}
        {approvedInfo ? (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-emerald-950/80 border border-emerald-700/80 text-emerald-300 text-xs font-bold shadow">
            <span>✓</span>
            <span>
              Approved ({approvedInfo.deliveryCount} {approvedInfo.deliveryCount === 1 ? 'delivery' : 'deliveries'})
            </span>
          </div>
        ) : disabled ? (
          /* Disabled Approval Button with Explicit Reason */
          <div className="flex items-center gap-2.5">
            <button
              disabled
              className="px-4 py-2 rounded text-xs font-semibold bg-slate-800 text-slate-500 border border-slate-700/50 cursor-not-allowed opacity-60"
            >
              Approve plan
            </button>
            {disabledReason && (
              <span className="text-xs text-amber-400 font-medium">
                ({disabledReason})
              </span>
            )}
          </div>
        ) : confirming ? (
          /* Two-Click Confirmation Step */
          <div className="flex items-center gap-2">
            <span className="text-xs text-amber-300 font-medium mr-1">
              Confirm plan approval?
            </span>
            <button
              onClick={handleConfirm}
              disabled={isSubmitting}
              className="px-4 py-2 rounded text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white shadow transition flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <span className="animate-spin text-sm">↻</span> Approving...
                </>
              ) : (
                'Confirm approval'
              )}
            </button>
            <button
              onClick={handleCancel}
              disabled={isSubmitting}
              className="px-3 py-2 rounded text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
            >
              Cancel
            </button>
          </div>
        ) : (
          /* Default Approval Button (First Click) */
          <button
            onClick={handleInitialClick}
            disabled={isSubmitting}
            className="px-4 py-2 rounded text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow transition hover:shadow-emerald-900/30"
          >
            Approve plan
          </button>
        )}
      </div>
    </div>
  );
}
