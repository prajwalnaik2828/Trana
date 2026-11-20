// src/screens/DevPanel.jsx
// Purpose: Developer inspection and event testing panel
// Owner: Person B

import React, { useState } from 'react';
import { makeEvent } from '../lib/events.js';
import { newId } from '../lib/uuid.js';
import { enqueue } from '../sync/outbox.js';
import { syncOnce } from '../sync/syncClient.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { getSession } from '../lib/session.js';

// TODO(decision) N2: Placeholder test road ID until Person C publishes /scenario/ids.json
export const TEST_ROAD_ID = 'road-test';

export default function DevPanel() {
  const session = getSession() || {
    user_id: 'dev-user',
    role: 'camp_lead',
    camp_id: 'camp-dev',
    device_id: 'dev-device',
  };

  const status = useOnlineStatus();
  const { gpsState, fix } = useGeolocation();
  const [photoFile, setPhotoFile] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);

  const handleEnqueueCampStatus = async () => {
    try {
      const event = makeEvent({
        session,
        fix,
        type: 'camp_status',
        subject: session.camp_id || 'camp-test',
        payload: {
          headcount: 100,
          capacity: 150,
          vulnerable_counts: {
            elderly: 10,
            children: 20,
            medical: 5,
          },
        },
        severity: 'info',
      });
      await enqueue(event);
      setActionMessage(`Enqueued camp_status: ${event.id.slice(0, 8)}`);
    } catch (err) {
      setActionMessage(`Error: ${err.message}`);
    }
  };

  const handleEnqueueShortageRequest = async () => {
    try {
      const event = makeEvent({
        session,
        fix,
        type: 'shortage_request',
        subject: session.camp_id || 'camp-test',
        payload: {
          item: 'water',
          quantity_needed: 100,
          urgency: 'critical',
          medical_flag: false,
        },
        severity: 'critical',
      });
      await enqueue(event);
      setActionMessage(`Enqueued urgent shortage_request: ${event.id.slice(0, 8)}`);
    } catch (err) {
      setActionMessage(`Error: ${err.message}`);
    }
  };

  const handleEnqueueRoadStatusWithPhoto = async () => {
    if (!photoFile) {
      setActionMessage('Please select a photo file first');
      return;
    }

    try {
      const photoId = newId();
      const event = makeEvent({
        session,
        fix,
        type: 'road_status',
        subject: TEST_ROAD_ID,
        payload: {
          road_id: TEST_ROAD_ID,
          status: 'blocked',
          photo_ref: photoId,
        },
        severity: 'warning',
      });

      await enqueue(event, { photo: photoFile });
      setActionMessage(`Enqueued road_status + photo: ${photoId.slice(0, 8)}`);
      setPhotoFile(null);
    } catch (err) {
      setActionMessage(`Error: ${err.message}`);
    }
  };

  const handleSyncNow = async () => {
    setActionMessage('Syncing now...');
    const res = await syncOnce({ reason: 'manual_dev_button', ignoreBackoff: true });
    if (res?.ok) {
      setActionMessage('Sync completed successfully');
    } else {
      setActionMessage(`Sync failed: ${res?.reason || res?.error?.message || 'error'}`);
    }
  };

  return (
    <div className="my-6 p-4 bg-slate-900 text-slate-100 rounded-xl border border-slate-700 space-y-4 font-mono text-xs shadow-lg">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <h3 className="font-bold text-amber-400 tracking-wider">DEV ONLY — test events</h3>
        <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded">#dev mode</span>
      </div>

      {/* Live State View */}
      <div className="grid grid-cols-2 gap-2 bg-slate-950 p-3 rounded border border-slate-800">
        <div>Pending Events: <span className="text-emerald-400 font-bold">{status.pendingCount}</span></div>
        <div>Failed Events: <span className="text-rose-400 font-bold">{status.failedCount}</span></div>
        <div>Pending Photos: <span className="text-sky-400 font-bold">{status.pendingPhotoCount}</span></div>
        <div>GPS State: <span className="text-amber-400 font-bold">{gpsState}</span></div>
        <div>Online: <span className="text-emerald-400 font-bold">{status.browserOnline ? 'YES' : 'NO'}</span></div>
        <div>Syncing: <span className="text-amber-400 font-bold">{status.syncing ? 'YES' : 'NO'}</span></div>
        <div className="col-span-2 truncate">
          Last Sync: <span className="text-slate-300">{status.lastSyncAt ? new Date(status.lastSyncAt).toLocaleTimeString() : 'Never'}</span>
        </div>
        {status.retryNextAt > Date.now() && (
          <div className="col-span-2 text-rose-300">
            Backoff Active: Retry in {Math.round((status.retryNextAt - Date.now()) / 1000)}s
          </div>
        )}
      </div>

      {actionMessage && (
        <div className="p-2 bg-slate-800 text-amber-300 rounded border border-slate-700">
          {actionMessage}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={handleEnqueueCampStatus}
          className="min-h-[44px] px-3 py-2 bg-slate-800 hover:bg-slate-700 text-left rounded text-sky-300 transition"
        >
          1. Enqueue test camp_status (headcount 100)
        </button>

        <button
          type="button"
          onClick={handleEnqueueShortageRequest}
          className="min-h-[44px] px-3 py-2 bg-rose-950 hover:bg-rose-900 border border-rose-800 text-left rounded text-rose-200 transition font-bold"
        >
          2. Enqueue test shortage_request (urgent: water 100)
        </button>

        <div className="p-2.5 bg-slate-800 rounded border border-slate-700 space-y-2">
          <label className="block text-[11px] text-slate-300">
            3. Enqueue test road_status with photo:
          </label>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setPhotoFile(e.target.files[0] || null)}
            className="block w-full text-[11px] text-slate-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:bg-slate-700 file:text-slate-200"
          />
          <button
            type="button"
            onClick={handleEnqueueRoadStatusWithPhoto}
            className="w-full min-h-[38px] px-3 py-1.5 bg-sky-900 hover:bg-sky-800 text-white rounded transition"
          >
            Enqueue Road Status Event + Photo
          </button>
        </div>

        <button
          type="button"
          onClick={handleSyncNow}
          disabled={status.syncing}
          className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-slate-950 font-bold rounded transition text-center mt-1"
        >
          {status.syncing ? 'Syncing...' : 'Sync now'}
        </button>
      </div>
    </div>
  );
}
