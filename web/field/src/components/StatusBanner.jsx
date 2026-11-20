// src/components/StatusBanner.jsx
// Purpose: Persistent live status banner showing connection, last sync, queue count, and outbox link
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { syncOnce } from '../sync/syncClient.js';
import { db } from '../db/db.js';
import { t } from '../i18n/index.js';
import AsOfBadge from './AsOfBadge.jsx';
import { bannerState } from '../lib/bannerState.js';

export default function StatusBanner({ onOpenOutbox }) {
  const status = useOnlineStatus();
  const [clockSkewMs, setClockSkewMs] = useState(0);

  // Load clockSkewMs from Dexie meta
  useEffect(() => {
    let mounted = true;
    async function loadSkew() {
      try {
        const row = await db.meta.get('clockSkewMs');
        if (mounted && typeof row?.value === 'number') {
          setClockSkewMs(row.value);
        }
      } catch {
        // ignore
      }
    }
    loadSkew();
    const interval = setInterval(loadSkew, 10000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const totalWaiting = (status.pendingCount || 0) + (status.pendingPhotoCount || 0);
  const state = bannerState({ ...status, clockSkewMs }, Date.now());

  const handleSyncClick = async () => {
    if (status.syncing) return;
    try {
      await syncOnce({ reason: 'manual_banner', ignoreBackoff: true });
    } catch {
      // Handled in syncClient
    }
  };

  // Determine container styling based on severity (never color alone: text symbols included)
  let containerClass = 'bg-sky-50 border-b border-sky-200 text-sky-950';
  let symbolText = '[✓]';

  if (state.kind === 'storageFull') {
    containerClass = 'bg-rose-100 border-b-2 border-rose-400 text-rose-950';
    symbolText = '[ALERT]';
  } else if (state.kind === 'clockOff') {
    containerClass = 'bg-amber-100 border-b border-amber-300 text-amber-950';
    symbolText = '[TIME]';
  } else if (state.kind === 'offline') {
    containerClass = 'bg-gray-200 border-b border-gray-300 text-gray-900';
    symbolText = '[OFFLINE]';
  } else if (state.kind === 'failing') {
    containerClass = 'bg-amber-50 border-b border-amber-300 text-amber-950';
    symbolText = '[RETRY]';
  } else if (state.kind === 'failedItems') {
    containerClass = 'bg-rose-50 border-b border-rose-300 text-rose-950';
    symbolText = '[!]';
  }

  // Get primary banner text
  const getBannerMessage = () => {
    if (state.kind === 'storageFull') return t('banner.storageFull');
    if (state.kind === 'clockOff') return t('banner.clockOff', state.vars);
    if (state.kind === 'offline') return t('banner.offline');
    if (state.kind === 'failing') return t('banner.cannotReach', state.vars);
    if (state.kind === 'failedItems') return t('banner.failedItems', state.vars);
    return t('banner.online');
  };

  return (
    <aside aria-label="Connection and sync status" className={`w-full text-xs font-sans px-3 py-2 ${containerClass}`}>
      <div className="max-w-md mx-auto flex flex-col gap-1.5">
        {/* Row 1: Connection State & Sync Button */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 truncate">
            <span className="font-mono font-bold tracking-tight text-[11px] px-1 py-0.2 bg-black/10 rounded">
              {symbolText}
            </span>
            <span className="font-medium truncate">{getBannerMessage()}</span>
          </div>

          <button
            type="button"
            disabled={status.syncing || !status.browserOnline}
            onClick={handleSyncClick}
            className="min-h-[36px] px-2.5 py-1 bg-sky-800 text-white rounded font-semibold text-xs hover:bg-sky-900 active:scale-95 disabled:opacity-40 cursor-pointer flex items-center gap-1 shrink-0"
          >
            {status.syncing ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>{t('banner.syncing')}</span>
              </>
            ) : (
              <span>{t('banner.syncNow')}</span>
            )}
          </button>
        </div>

        {/* Row 2: Last Sync Time & Outbox Link */}
        <div className="flex items-center justify-between pt-1 border-t border-black/5 text-[11px]">
          <div className="flex items-center gap-1 text-gray-700">
            <span>{t('banner.lastSynced')}:</span>
            <AsOfBadge iso={status.lastSyncAt} skewMs={clockSkewMs} />
          </div>

          <button
            type="button"
            onClick={onOpenOutbox}
            className="font-bold underline text-sky-900 hover:text-sky-950 cursor-pointer min-h-[32px] flex items-center gap-1"
          >
            <span>
              {totalWaiting > 0
                ? t('banner.pending', { count: totalWaiting })
                : status.failedCount > 0
                ? t('banner.failedItems', { count: status.failedCount })
                : t('banner.allSynced')}
            </span>
            <span>→</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
