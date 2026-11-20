/**
 * Insights Screen.
 *
 * Displays equity metrics comparison between TRANA allocation and naive request-count baseline.
 * DECISION NEEDED/NEEDS TEAM DECISION:
 * Per-camp baseline allocation lines are not in the API contract, so only the four metrics are compared.
 *
 * Owner: Person C (Command).
 */

import React, { useState, useEffect } from 'react';
import { getInsights, USE_FIXTURES, ApiError } from '../api/client.js';
import BaselineCompare from '../components/BaselineCompare.jsx';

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
          // If in live mode and endpoint not ready (e.g. before Phase 7)
          if (!USE_FIXTURES) {
            setErrorMsg('Insights endpoint not available yet (scheduled for backend Phase 7).');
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
      <div className="bg-slate-800 border border-slate-700 rounded-lg p-8 text-center text-slate-400">
        <p className="text-sm">Loading insights and equity metrics...</p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-slate-800 border border-slate-700 rounded-lg p-8 text-center text-slate-400 max-w-2xl mx-auto">
        <h2 className="text-lg font-bold text-white mb-2">Equity & Decision Insights</h2>
        <p className="text-sm text-amber-300">{errorMsg}</p>
        <p className="text-xs text-slate-500 mt-2">
          Note: To view sample comparison metrics without a running backend, enable fixture mode (VITE_USE_FIXTURES=true).
        </p>
      </div>
    );
  }

  return (
    <div className="py-4 px-2 space-y-6">
      <BaselineCompare
        equity={data?.equity}
        asOf={data?.as_of}
        isFixture={USE_FIXTURES}
      />
    </div>
  );
}
