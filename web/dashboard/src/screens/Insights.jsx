/**
 * Insights Screen.
 *
 * Displays equity metrics comparison between TRANA allocation and naive request-count baseline,
 * visual Recharts charts, situation report download buttons (PDF/CSV), and the coordinator decision log.
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect } from 'react';
import {
  getInsights,
  reportUrl,
  USE_FIXTURES,
  formatTime,
  ageText,
} from '../api/client.js';
import BaselineCompare from '../components/BaselineCompare.jsx';
import EquityChart from '../components/EquityChart.jsx';

export default function Insights() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setErrorMsg(null);

    getInsights()
      .then((res) => {
        if (mounted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          if (!USE_FIXTURES) {
            setErrorMsg('Insights endpoint not available yet or backend error.');
          } else {
            setErrorMsg(err.message || 'Failed loading insights');
          }
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-8 text-center text-slate-400">
        <p className="text-sm">Loading insights, equity comparisons, and decision log...</p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-slate-800 border border-slate-700 rounded-lg p-8 text-center text-slate-400 max-w-2xl mx-auto shadow-lg">
        <h2 className="text-lg font-bold text-white mb-2">Equity & Decision Insights</h2>
        <p className="text-sm text-rose-300">{errorMsg}</p>
        <p className="text-xs text-slate-500 mt-2">
          Note: To view sample comparison metrics without a running backend, enable fixture mode (VITE_USE_FIXTURES=true).
        </p>
      </div>
    );
  }

  const asOf = data?.as_of;
  const equity = data?.equity || {};
  const trana = equity?.trana || {};
  const baseline = equity?.baseline || {};
  const decisions = data?.decision_log || [];

  // Coverage comparison helper
  const tranaCoveragePct = typeof trana.min_guarantee_coverage === 'number'
    ? Math.round(trana.min_guarantee_coverage * 100)
    : null;
  const baseCoveragePct = typeof baseline.min_guarantee_coverage === 'number'
    ? Math.round(baseline.min_guarantee_coverage * 100)
    : null;
  const coverageDiff = tranaCoveragePct !== null && baseCoveragePct !== null
    ? tranaCoveragePct - baseCoveragePct
    : null;

  return (
    <div className="py-4 px-2 space-y-6 max-w-5xl mx-auto">
      {/* Header Bar: Title, As-Of Time, and Download Buttons */}
      <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 shadow">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-white">Equity & Decision Insights</h1>
            {USE_FIXTURES && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-950 text-purple-300 border border-purple-700">
                Sample data
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400 mt-1 flex items-center gap-2 font-mono">
            <span>As of:</span>
            <span className="text-slate-200">{asOf ? formatTime(asOf) : 'Live'}</span>
            {asOf && <span>({ageText(asOf)})</span>}
          </div>
        </div>

        {/* Download Buttons (Phase 7) */}
        <div className="flex items-center gap-2">
          {USE_FIXTURES ? (
            <>
              <button
                disabled
                title="not available in fixture mode"
                className="px-3 py-2 text-xs font-semibold rounded bg-slate-700/50 text-slate-500 border border-slate-700 cursor-not-allowed flex items-center gap-1.5"
              >
                <span>Download PDF</span>
                <span className="text-[10px] text-slate-500">(Disabled)</span>
              </button>
              <button
                disabled
                title="not available in fixture mode"
                className="px-3 py-2 text-xs font-semibold rounded bg-slate-700/50 text-slate-500 border border-slate-700 cursor-not-allowed flex items-center gap-1.5"
              >
                <span>Download CSV</span>
                <span className="text-[10px] text-slate-500">(Disabled)</span>
              </button>
            </>
          ) : (
            <>
              <a
                href={reportUrl('pdf')}
                download
                className="px-3 py-2 text-xs font-semibold rounded bg-sky-600 hover:bg-sky-500 text-white transition flex items-center gap-1.5 shadow"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Download PDF Report</span>
              </a>
              <a
                href={reportUrl('csv')}
                download
                className="px-3 py-2 text-xs font-semibold rounded bg-slate-700 hover:bg-slate-600 text-slate-200 transition flex items-center gap-1.5 border border-slate-600 shadow"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                <span>Download CSV</span>
              </a>
            </>
          )}
        </div>
      </div>

      {USE_FIXTURES && (
        <div className="text-[11px] text-slate-400 bg-slate-900/50 border border-slate-800 rounded px-3 py-1.5 text-right italic">
          * Report downloads are not available in fixture mode. Connect to backend to export live reports.
        </div>
      )}

      {/* Baseline Comparison Callout Card */}
      <div className="bg-gradient-to-r from-sky-950/60 to-slate-900/80 border border-sky-800/60 rounded-lg p-5 shadow">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400"></span>
              <h3 className="font-bold text-sm text-sky-200 uppercase tracking-wider">
                Humanitarian Baseline Advantage
              </h3>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              {coverageDiff !== null && coverageDiff > 0 ? (
                <>
                  TRANA successfully covered <strong className="text-white">{tranaCoveragePct}%</strong> of priority camps with a guaranteed 1-day survival supply, compared to only <strong className="text-white">{baseCoveragePct}%</strong> covered under the naive request baseline (<span className="text-emerald-400 font-semibold">+{coverageDiff}% advantage</span>).
                </>
              ) : (
                <>
                  TRANA delivers guaranteed minimum survival supplies to priority camps, preventing silent or severed camps from being starved of aid.
                </>
              )}
            </p>
          </div>
          <div className="shrink-0 bg-sky-900/40 border border-sky-700/50 rounded-lg px-4 py-2 text-center">
            <div className="text-2xl font-black text-sky-300 font-mono">
              {coverageDiff !== null ? `+${coverageDiff}%` : '100%'}
            </div>
            <div className="text-[10px] text-sky-200/80 uppercase font-semibold">
              Priority Coverage Edge
            </div>
          </div>
        </div>
      </div>

      {/* Tabular Metric Comparison */}
      <BaselineCompare equity={equity} asOf={asOf} isFixture={USE_FIXTURES} />

      {/* Visual Recharts Charts */}
      <EquityChart equity={equity} />

      {/* Equity Explanatory Narrative: Which system is fairer and why */}
      <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 text-slate-200 space-y-3 shadow">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider border-b border-slate-700 pb-2">
          Why TRANA's Allocation is Fairer than Request-Count Baselines
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-300">
          <div className="bg-slate-900/60 border border-slate-700/60 rounded p-3 space-y-1">
            <strong className="text-sky-300 block">1. Protects Silent Camps</strong>
            <p className="text-slate-400">
              Request-count baselines reward camps that submit frequent requests, starving cut-off camps whose communications failed. TRANA tracks confidence decay and guarantees supplies to silent camps.
            </p>
          </div>
          <div className="bg-slate-900/60 border border-slate-700/60 rounded p-3 space-y-1">
            <strong className="text-sky-300 block">2. Prevents Starvation Cliff</strong>
            <p className="text-slate-400">
              By monitoring worst days of supply ({trana.worst_days_of_supply ?? '—'}d vs {baseline.worst_days_of_supply ?? '—'}d), TRANA ensures no isolated community drops to zero days of drinking water.
            </p>
          </div>
          <div className="bg-slate-900/60 border border-slate-700/60 rounded p-3 space-y-1">
            <strong className="text-sky-300 block">3. Minimizes Inequity Spread</strong>
            <p className="text-slate-400">
              TRANA reduces the need ratio spread across camps, providing uniform relief based on assessed vulnerability rather than proximity or squeakiest wheel bias.
            </p>
          </div>
        </div>
      </div>

      {/* Decision Log Table (Phase 7) */}
      <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 text-slate-100 flex flex-col gap-4 shadow">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 pb-3">
          <div>
            <h3 className="text-base font-bold text-white">Coordinator Decision Log</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Append-only audit trail of plan approvals and coordinator decisions (newest first).
            </p>
          </div>
          <div className="text-xs text-slate-400">
            Total entries: <span className="font-mono text-slate-200">{decisions.length}</span>
          </div>
        </div>

        {decisions.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500 bg-slate-900/40 rounded border border-slate-800">
            No coordinator decisions recorded in event stream yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-700 text-slate-400 uppercase text-[11px] tracking-wider">
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Plan ID</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Approved By</th>
                  <th className="py-2.5 px-3">Rationale & Reasons</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/50">
                {decisions.map((entry, idx) => {
                  const reasons = Array.isArray(entry.reasons) ? entry.reasons : [];
                  const rationaleText = entry.rationale || entry.override_reason || null;

                  return (
                    <tr key={entry.decision_id || idx} className="hover:bg-slate-700/30 transition">
                      <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                        {entry.timestamp ? formatTime(entry.timestamp) : '—'}
                      </td>
                      <td className="py-3 px-3 font-mono text-sky-400 font-semibold whitespace-nowrap">
                        {entry.plan_id || '—'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-600">
                          {entry.action || 'approved'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-200 whitespace-nowrap">
                        {entry.approved_by || '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-300">
                        {rationaleText && (
                          <div className="font-medium text-slate-200 mb-1">{rationaleText}</div>
                        )}
                        {reasons.length > 0 ? (
                          <ul className="list-disc list-inside space-y-0.5 text-slate-400 text-[11px]">
                            {reasons.map((r, rIdx) => (
                              <li key={rIdx}>{r}</li>
                            ))}
                          </ul>
                        ) : !rationaleText ? (
                          <span className="text-slate-500">—</span>
                        ) : null}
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
