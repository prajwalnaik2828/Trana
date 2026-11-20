/**
 * EventFeed Component.
 * Live append-only feed of events, newest first.
 * Explains each event with a plain-language summary derived strictly from its payload.
 * Owner: Person C (Command).
 */

import React from 'react';
import { formatTime, ageText } from '../api/client.js';

function getEventSummary(event) {
  const { type, subject, payload = {} } = event;
  switch (type) {
    case 'site_registered':
      return `${payload.name || subject} registered as ${payload.kind || 'site'}`;
    case 'camp_status':
      return `Headcount ${payload.headcount ?? '—'}${payload.capacity ? ' (cap ' + payload.capacity + ')' : ''} reported at ${subject}`;
    case 'stock_report':
      return `${subject} reported ${payload.quantity} ${payload.unit || ''} of ${payload.item}`;
    case 'shortage_request': {
      const med = payload.medical_flag ? ', medical' : '';
      const note = payload.note ? `: "${payload.note}"` : '';
      return `${subject} requested ${payload.quantity_needed} of ${payload.item} (${payload.urgency || 'standard'}${med})${note}`;
    }
    case 'road_status': {
      const tags = payload.photo_tags?.length ? ` [${payload.photo_tags.join(', ')}]` : '';
      return `Road ${payload.road_id || subject} is ${payload.status}${tags}`;
    }
    case 'water_level':
      return `Water level in ${payload.sector_id || subject} reported at ${payload.level}`;
    case 'landslide_risk':
      return `Landslide risk in ${payload.sector_id || subject} evaluated as ${payload.risk}`;
    case 'team_dispatch':
      return `Team ${payload.team_id} ${payload.status || 'dispatched'} to ${payload.sector_id || subject}`;
    case 'task_accepted':
      return `Verification task ${payload.task_id || subject} accepted`;
    case 'verification_report': {
      const note = payload.note ? ` ("${payload.note}")` : '';
      return `Verification report for ${payload.camp_id || subject}: outcome ${payload.outcome}${note}`;
    }
    case 'delivery_update':
      return `Delivery ${subject} status updated to ${payload.status}`;
    case 'decision':
      return `Plan ${subject} approved by coordinator`;
    case 'volunteer_location':
      return `Location ping from ${subject}`;
    default:
      return `${type} for ${subject}`;
  }
}

export default function EventFeed({ events = [] }) {
  const sorted = [...events].sort((a, b) => {
    const seqA = a.seq ?? 0;
    const seqB = b.seq ?? 0;
    if (seqA !== seqB) return seqB - seqA;
    const timeA = new Date(a.server_time || a.device_time || 0).getTime();
    const timeB = new Date(b.server_time || b.device_time || 0).getTime();
    return timeB - timeA;
  });

  const severityBadges = {
    critical: 'bg-rose-950 text-rose-300 border-rose-700',
    warning: 'bg-amber-950 text-amber-300 border-amber-700',
    info: 'bg-slate-800 text-slate-300 border-slate-700',
  };

  return (
    <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-3 text-slate-100 flex flex-col h-[380px]">
      <div className="flex items-center justify-between border-b border-slate-700/60 pb-2 mb-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Live Event Feed ({events.length})
        </h2>
        <span className="text-[10px] text-slate-400">Append-only audit trail</span>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {sorted.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8">No events received yet.</p>
        ) : (
          sorted.map((ev, idx) => {
            const sev = (ev.severity || 'info').toLowerCase();
            const badgeClass = severityBadges[sev] || severityBadges.info;
            const timeStr = formatTime(ev.server_time || ev.device_time);
            const timeAgo = ageText(ev.server_time || ev.device_time);

            return (
              <div
                key={ev.id || idx}
                className="bg-slate-900/60 border border-slate-700/40 rounded p-2 text-xs flex flex-col gap-1 hover:border-slate-600 transition"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold uppercase border ${badgeClass}`}>
                      {sev}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      seq:{ev.seq ?? '—'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400" title={ev.server_time || ev.device_time}>
                    {timeStr} ({timeAgo})
                  </span>
                </div>

                <p className="text-slate-200 text-xs font-medium">
                  {getEventSummary(ev)}
                </p>

                <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5 border-t border-slate-800">
                  <span>source: <b className="text-slate-400">{ev.source || 'system'}</b></span>
                  <span>author: <b className="text-slate-400 font-mono">{ev.author_id || '—'}</b></span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
