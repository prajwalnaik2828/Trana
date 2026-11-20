// src/components/StatusBanner.jsx
// Purpose: Persistent live status banner showing connection, last sync, queue count, and outbox link
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { syncOnce } from '../sync/syncClient.js';
import { db } from '../db/db.js';
import { t } from '../i18n/index.js';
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

  const getSyncTimeStr = () => {
    if (!status.lastSyncAt) return '';
    try {
      const d = new Date(status.lastSyncAt);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const syncTime = getSyncTimeStr();

  // 1. Red Alert Banner (Sync Failed / Storage Full / Failed Items)
  if (state.kind === 'failing' || state.kind === 'failedItems' || state.kind === 'storageFull') {
    return (
      <aside aria-label={t('banner.ariaLabel')} className="w-full bg-[#ba1a1a] text-white px-4 py-2 flex items-center justify-between text-xs font-semibold shadow-sm z-30">
        <div className="flex items-center gap-2 truncate">
          <svg className="w-4 h-4 shrink-0 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span className="truncate">
            {state.kind === 'storageFull'
              ? t('banner.storageFull')
              : state.kind === 'failedItems'
              ? t('banner.failedItems', state.vars)
              : t('banner.cannotReach', state.vars)}
          </span>
        </div>
        <button
          type="button"
          onClick={handleSyncClick}
          disabled={status.syncing}
          className="ml-2 px-2.5 py-1 bg-white/20 hover:bg-white/30 active:scale-95 text-white rounded font-bold uppercase tracking-wider text-[11px] shrink-0 cursor-pointer transition flex items-center gap-1"
        >
          {status.syncing ? '...' : 'RETRY'}
        </button>
      </aside>
    );
  }

  // 2. Offline / Pending Banner
  if (state.kind === 'offline' || !status.browserOnline || status.reachable === 'no') {
    return (
      <aside aria-label={t('banner.ariaLabel')} className="w-full bg-[#ffddb3]/70 text-[#724a00] border-b border-[#ffb951]/40 px-4 py-2 flex items-center justify-between text-xs font-semibold shadow-sm z-30">
        <div className="flex items-center gap-2 truncate cursor-pointer" onClick={onOpenOutbox}>
          <svg className="w-4 h-4 shrink-0 text-[#724a00]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 5.636a9 9 0 010 12.728m0 0l-2.829-2.829m2.829 2.829L21 21M15.536 8.464a5 5 0 010 7.072m0 0l-2.829-2.829m-4.243 4.243a9 9 0 01-2.829-2.829m0 0l-2.829 2.829M3 3l18 18" />
          </svg>
          <span className="truncate">
            {totalWaiting > 0
              ? `Offline - ${totalWaiting} waiting to send`
              : t('banner.offline')}
          </span>
        </div>
        {onOpenOutbox && totalWaiting > 0 && (
          <button
            type="button"
            onClick={onOpenOutbox}
            className="text-[11px] font-bold text-[#724a00] hover:underline shrink-0 ml-2"
          >
            View queue
          </button>
        )}
      </aside>
    );
  }

  // 3. Online Normal Banner
  return (
    <aside aria-label={t('banner.ariaLabel')} className="w-full bg-[#90f8ad]/30 text-[#005228] border-b border-[#43ab68]/20 px-4 py-2 flex items-center justify-between text-xs font-semibold shadow-sm z-30">
      <div className="flex items-center gap-2 truncate">
        <span className="w-2 h-2 rounded-full bg-[#43ab68] animate-pulse"></span>
        <svg className={`w-3.5 h-3.5 text-[#43ab68] shrink-0 ${status.syncing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        <span className="truncate">
          Online {syncTime ? `- synced ${syncTime}` : ''}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {totalWaiting > 0 && onOpenOutbox ? (
          <button
            type="button"
            onClick={onOpenOutbox}
            className="text-[11px] font-bold text-[#005228] bg-[#43ab68]/20 px-2 py-0.5 rounded-full hover:bg-[#43ab68]/30 transition cursor-pointer"
          >
            {totalWaiting} queued
          </button>
        ) : (
          <span className="text-[11px] font-medium text-[#005228]/80 flex items-center gap-1">
            <svg className="w-3 h-3 text-[#43ab68]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
            </svg>
            Ready
          </span>
        )}
      </div>
    </aside>
  );
}
