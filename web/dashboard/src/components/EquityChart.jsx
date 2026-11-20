/**
 * EquityChart Component.
 * Visualizes equity metrics comparing TRANA allocation engine against naive request baseline.
 * Uses Recharts bar charts with plain-language labels and text legends.
 * Owner: Person C (Command).
 */

import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

export default function EquityChart({ equity = {} }) {
  const trana = equity?.trana || {};
  const baseline = equity?.baseline || {};

  const cards = [
    {
      title: 'Priority Camps Guarantee Coverage',
      desc: 'Share of high/override priority camps receiving at least 1-day minimum supply guarantee.',
      betterLabel: 'Higher is fairer (TRANA guarantees 100%)',
      unit: '%',
      formatter: (v) => `${Math.round(v * 100)}%`,
      data: [
        {
          name: 'Guarantee Coverage',
          TRANA: typeof trana.min_guarantee_coverage === 'number' ? Math.round(trana.min_guarantee_coverage * 100) : 0,
          Baseline: typeof baseline.min_guarantee_coverage === 'number' ? Math.round(baseline.min_guarantee_coverage * 100) : 0,
        },
      ],
      yDomain: [0, 100],
    },
    {
      title: 'Worst Days of Supply Remaining',
      desc: 'Water supply remaining at the single most vulnerable or underserved camp.',
      betterLabel: 'Higher is safer (prevents camps hitting 0 days)',
      unit: ' days',
      formatter: (v) => `${Number(v).toFixed(1)} d`,
      data: [
        {
          name: 'Worst Days Supply',
          TRANA: typeof trana.worst_days_of_supply === 'number' ? Number(trana.worst_days_of_supply.toFixed(1)) : 0,
          Baseline: typeof baseline.worst_days_of_supply === 'number' ? Number(baseline.worst_days_of_supply.toFixed(1)) : 0,
        },
      ],
      yDomain: [0, 'auto'],
    },
    {
      title: 'Lowest Need Coverage Ratio',
      desc: 'Minimum ratio of allocated supplies to actual assessed need across all camps.',
      betterLabel: 'Higher is fairer (ensures no camp is neglected)',
      unit: '',
      formatter: (v) => Number(v).toFixed(2),
      data: [
        {
          name: 'Lowest Need Ratio',
          TRANA: typeof trana.need_ratio_min === 'number' ? Number(trana.need_ratio_min.toFixed(2)) : 0,
          Baseline: typeof baseline.need_ratio_min === 'number' ? Number(baseline.need_ratio_min.toFixed(2)) : 0,
        },
      ],
      yDomain: [0, 1],
    },
    {
      title: 'Need Ratio Disparity Spread',
      desc: 'Spread between the most served and least served camp (Max ratio minus Min ratio).',
      betterLabel: 'Lower is fairer (smaller gap between camps)',
      unit: '',
      formatter: (v) => Number(v).toFixed(2),
      data: [
        {
          name: 'Need Ratio Spread',
          TRANA: typeof trana.need_ratio_spread === 'number' ? Number(trana.need_ratio_spread.toFixed(2)) : 0,
          Baseline: typeof baseline.need_ratio_spread === 'number' ? Number(baseline.need_ratio_spread.toFixed(2)) : 0,
        },
      ],
      yDomain: [0, 1],
    },
  ];

  return (
    <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-5 text-slate-100 flex flex-col gap-4 max-w-4xl mx-auto shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 pb-3">
        <div>
          <h3 className="text-base font-bold text-white">Equity Visual Comparison</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Side-by-side comparison across the four core humanitarian equity metrics.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-sky-500 inline-block"></span>
            <span className="font-semibold text-sky-300">TRANA Engine (Blue)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-slate-500 inline-block"></span>
            <span className="font-semibold text-slate-300">Request Baseline (Gray)</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map((card, idx) => (
          <div
            key={idx}
            className="bg-slate-900/60 border border-slate-700/60 rounded-lg p-3.5 flex flex-col gap-2"
          >
            <div className="flex flex-col">
              <span className="font-bold text-sm text-slate-200">{card.title}</span>
              <span className="text-[11px] text-slate-400 leading-tight mt-0.5">{card.desc}</span>
              <span className="text-[10px] text-sky-400 font-medium mt-1">{card.betterLabel}</span>
            </div>

            <div className="h-44 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={card.data} margin={{ top: 10, right: 10, left: -15, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                  <XAxis dataKey="name" tick={false} stroke="#64748b" />
                  <YAxis
                    domain={card.yDomain}
                    stroke="#94a3b8"
                    fontSize={10}
                    tickFormatter={(v) => (card.unit === '%' ? `${v}%` : v)}
                  />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.375rem', fontSize: '11px' }}
                    itemStyle={{ color: '#f8fafc' }}
                    formatter={(val, name) => [card.formatter(val), `${name}`]}
                  />
                  <Bar dataKey="TRANA" fill="#0284c7" radius={[4, 4, 0, 0]} name="TRANA Engine" />
                  <Bar dataKey="Baseline" fill="#64748b" radius={[4, 4, 0, 0]} name="Request Baseline" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800">
              <span className="text-slate-400">TRANA: <strong className="text-sky-300">{card.formatter(card.data[0].TRANA)}</strong></span>
              <span className="text-slate-400">Baseline: <strong className="text-slate-300">{card.formatter(card.data[0].Baseline)}</strong></span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
