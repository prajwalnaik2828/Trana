/**
 * ReplayControl Component.
 * Informational footer component providing the command to run the simulated scenario replay runner.
 * Owner: Person C (Command).
 */

import React, { useState } from 'react';
import { formatTime, ageText } from '../api/client.js';

export default function ReplayControl({ eventCount = 0, lastEventTime = null }) {
  const [copied, setCopied] = useState(false);
  const command = 'py scenario\\replay.py --base-url http://localhost:8000';

  const handleCopy = () => {
    navigator.clipboard?.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg p-2.5 px-3 flex flex-wrap items-center justify-between text-xs text-slate-300 gap-3">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-slate-400 uppercase text-[11px] tracking-wide">
          Replay Runner:
        </span>
        <code className="bg-slate-950 px-2 py-1 rounded text-sky-400 font-mono text-[11px] border border-slate-800">
          {command}
        </code>
        <button
          onClick={handleCopy}
          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[10px] font-medium transition"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>

      <div className="flex items-center gap-4 text-[11px] text-slate-400">
        <span>Events Received: <b className="text-white">{eventCount}</b></span>
        <span>
          Last Event: <b className="text-white">{lastEventTime ? `${formatTime(lastEventTime)} (${ageText(lastEventTime)})` : 'None'}</b>
        </span>
      </div>
    </div>
  );
}
