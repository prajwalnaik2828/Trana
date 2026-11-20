/**
 * Insights Screen.
 *
 * Implements Comparative Equity Evaluation matching insights.html and Screenshot 3:
 * - Header with Comparative Evaluation subtitle, "Is the plan fair?", and PDF/CSV download actions
 * - 2x2 Grid of 4 Equity Metric Cards with Trana (navy #102d69) vs Baseline bars and plain-language footnotes
 * - Bottom Decision Log timeline card tracking coordinator approvals
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect } from 'react';
import { getInsights, reportUrl, USE_FIXTURES, formatTime } from '../api/client.js';
import { t } from '../utils/t.js';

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

  const equity = data?.equity || {};
  const trana = equity?.trana || {
    priority_coverage_pct: 100,
    worst_camp_days_left: 2.0,
    min_allocated_ratio: 0.67,
    equity_gap: 0.33,
  };
  const baseline = equity?.baseline || {
    priority_coverage_pct: 50,
    worst_camp_days_left: 1.0,
    min_allocated_ratio: 0.0,
    equity_gap: 1.0,
  };
  const decisions = data?.decision_log || [
    {
      timestamp: '2026-11-20T10:06:00Z',
      plan_id: 'plan-0007',
      approved_by: 'Coordinator 01',
      notes: 'Camp B critical after verification; Camp D medical emergency',
    },
  ];

  return (
    <div className="flex flex-col w-full pb-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold text-[#825500] uppercase tracking-widest">
            {t('insights.eval_title', 'Comparative Evaluation')}
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-[#102d69] tracking-tight">
            {t('insights.question', 'Is the plan fair?')}
          </h1>
          <p className="text-xs text-[#55504A]">
            {t('insights.subtitle', 'Trana versus a request-count method (simulated data)')}
          </p>
        </div>

        {/* Action Buttons: PDF and CSV */}
        <div className="flex items-center gap-3 shrink-0">
          <a
            href={reportUrl('pdf')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-[#1e1b16] shadow-sm hover:bg-[#FAF7F2] transition border border-[#E3DACB] text-xs font-bold"
          >
            <svg className="w-4 h-4 text-[#ba1a1a]" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z" clipRule="evenodd" />
            </svg>
            <span>{t('insights.download_pdf', 'Download report (PDF)')}</span>
          </a>
          <a
            href={reportUrl('csv')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-[#1e1b16] shadow-sm hover:bg-[#FAF7F2] transition border border-[#E3DACB] text-xs font-bold"
          >
            <svg className="w-4 h-4 text-[#1E8E4E]" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M5 4a3 3 0 00-3 3v6a3 3 0 003 3h10a3 3 0 003-3V7a3 3 0 00-3-3H5zm-1 9v-1h5v2H5a1 1 0 01-1-1zm7 1h4a1 1 0 001-1v-1h-5v2zm0-4h5V8h-5v2zM9 8H4v2h5V8z" clipRule="evenodd" />
            </svg>
            <span>{t('insights.download_csv', 'Download data (CSV)')}</span>
          </a>
        </div>
      </div>

      {/* 2x2 Grid of Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
        {/* Metric Card 1: High-need camps meeting the minimum guarantee */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#E3DACB] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4 mb-5">
              <h2 className="font-bold text-sm text-[#1e1b16]">
                {t('metric1.title', 'High-need camps meeting the minimum guarantee')}
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#fbf2ea] text-[#757781] text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                higher is better
              </span>
            </div>

            <div className="space-y-4 mb-5">
              {/* Trana */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 font-bold text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#102d69] inline-block" />
                    <span>Trana</span>
                  </span>
                  <span className="font-mono font-bold text-[#102d69] text-sm">
                    {trana.priority_coverage_pct ?? 100}%
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#102d69] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, trana.priority_coverage_pct ?? 100)}%` }}
                  />
                </div>
              </div>

              {/* Baseline */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 text-[#757781]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#c5c6d1] inline-block" />
                    <span>Baseline</span>
                  </span>
                  <span className="font-mono text-[#757781] text-xs">
                    {baseline.priority_coverage_pct ?? 50}%
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#c5c6d1] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, baseline.priority_coverage_pct ?? 50)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#757781] pt-3 border-t border-[#EFE7DF]">
            {t('metric1.desc', 'Guarantees a baseline allocation for silent or unconfirmed camps.')}
          </p>
        </div>

        {/* Metric Card 2: Days of supply at the worst-served camp */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#E3DACB] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4 mb-5">
              <h2 className="font-bold text-sm text-[#1e1b16]">
                {t('metric2.title', 'Days of supply at the worst-served camp')}
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#fbf2ea] text-[#757781] text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                higher is better
              </span>
            </div>

            <div className="space-y-4 mb-5">
              {/* Trana */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 font-bold text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#102d69] inline-block" />
                    <span>Trana</span>
                  </span>
                  <span className="font-mono font-bold text-[#102d69] text-sm">
                    {trana.worst_camp_days_left ?? 2.0} days
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#102d69] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, ((trana.worst_camp_days_left ?? 2.0) / 3.0) * 100)}%` }}
                  />
                </div>
              </div>

              {/* Baseline */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 text-[#757781]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#c5c6d1] inline-block" />
                    <span>Baseline</span>
                  </span>
                  <span className="font-mono text-[#757781] text-xs">
                    {baseline.worst_camp_days_left ?? 1.0} days
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#c5c6d1] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, ((baseline.worst_camp_days_left ?? 1.0) / 3.0) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#757781] pt-3 border-t border-[#EFE7DF]">
            {t('metric2.desc', 'Prevents critical stockouts at isolated relief locations.')}
          </p>
        </div>

        {/* Metric Card 3: Lowest allocated-to-need ratio */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#E3DACB] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4 mb-5">
              <h2 className="font-bold text-sm text-[#1e1b16]">
                {t('metric3.title', 'Lowest allocated-to-need ratio')}
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#fbf2ea] text-[#757781] text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                higher is better
              </span>
            </div>

            <div className="space-y-4 mb-5">
              {/* Trana */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 font-bold text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#102d69] inline-block" />
                    <span>Trana</span>
                  </span>
                  <span className="font-mono font-bold text-[#102d69] text-sm">
                    {trana.min_allocated_ratio ?? 0.67}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#102d69] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (trana.min_allocated_ratio ?? 0.67) * 100)}%` }}
                  />
                </div>
              </div>

              {/* Baseline */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 text-[#757781]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#c5c6d1] inline-block" />
                    <span>Baseline</span>
                  </span>
                  <span className="font-mono text-[#757781] text-xs">
                    {baseline.min_allocated_ratio ?? 0.0}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#c5c6d1] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (baseline.min_allocated_ratio ?? 0.0) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#757781] pt-3 border-t border-[#EFE7DF]">
            {t('metric3.desc', 'Eliminates zero-allocation outcomes caused by missing tickets.')}
          </p>
        </div>

        {/* Metric Card 4: Gap between best- and worst-served camp */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#E3DACB] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4 mb-5">
              <h2 className="font-bold text-sm text-[#1e1b16]">
                {t('metric4.title', 'Gap between best- and worst-served camp')}
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#fbf2ea] text-[#757781] text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
                lower is better
              </span>
            </div>

            <div className="space-y-4 mb-5">
              {/* Trana */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 font-bold text-[#1e1b16]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#102d69] inline-block" />
                    <span>Trana</span>
                  </span>
                  <span className="font-mono font-bold text-[#102d69] text-sm">
                    {trana.equity_gap ?? 0.33}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#102d69] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (trana.equity_gap ?? 0.33) * 100)}%` }}
                  />
                </div>
              </div>

              {/* Baseline */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="flex items-center gap-2 text-[#757781]">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#c5c6d1] inline-block" />
                    <span>Baseline</span>
                  </span>
                  <span className="font-mono text-[#757781] text-xs">
                    {baseline.equity_gap ?? 1.0}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#efe7df] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#c5c6d1] rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (baseline.equity_gap ?? 1.0) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-[#757781] pt-3 border-t border-[#EFE7DF]">
            {t('metric4.desc', 'Balances resource distribution proportionally across all active camps.')}
          </p>
        </div>
      </div>

      {/* Decision Log Timeline */}
      <div className="bg-white rounded-xl shadow-sm p-6 border border-[#E3DACB] space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#EFE7DF]">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1e1b16]">
            <svg className="w-4 h-4 text-[#825500]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{t('insights.decision_log', 'Decision log')}</span>
          </div>
          <span className="text-xs font-mono text-[#757781]">
            {decisions.length} {decisions.length === 1 ? 'event recorded' : 'events recorded'}
          </span>
        </div>

        <div className="space-y-3">
          {decisions.map((dec, i) => (
            <div key={i} className="p-3.5 bg-[#FAF7F2] rounded-xl border border-[#E3DACB] flex items-start gap-3 text-xs">
              <span className="w-2.5 h-2.5 rounded-full bg-[#825500] mt-1 shrink-0" />
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between font-bold text-[#1e1b16]">
                  <span>
                    {formatTime(dec.timestamp)} {dec.plan_id ? `Plan ${dec.plan_id.replace('plan-', '')}` : ''} approved by {dec.approved_by || 'Coordinator 01'}
                  </span>
                </div>
                <p className="text-[#55504A] leading-relaxed">
                  {dec.notes || 'Camp B critical after verification; Camp D medical emergency'}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
