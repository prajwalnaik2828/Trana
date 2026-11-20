// src/screens/MapScreen.jsx
// Purpose: Offline map and cached server state matching mobile design target
// Owner: Person B

import React, { useState, useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { db } from '../db/db.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { t } from '../i18n/index.js';
import AsOfBadge from '../components/AsOfBadge.jsx';
import { buildMapStyle, ATTRIBUTION_TEXT } from '../map/style.js';
import {
  setupOfflineTileSource,
  getTileCacheStatus,
  saveMapForOffline,
} from '../map/tileSource.js';
import { formatAsOf } from '../lib/asOf.js';

// DEMO ASSUMPTION (client UX only)
export const MAP_FALLBACK_CENTER = [77.5946, 12.9716];

export default function MapScreen({ session, onBack }) {
  const { fix } = useGeolocation();
  const { isOnline } = useOnlineStatus();

  // Active tab: 'map' | 'camps' | 'depots' | 'roads'
  const [tab, setTab] = useState('map');

  // Cached state from Dexie
  const [campsState, setCampsState] = useState(null);
  const [depotsState, setDepotsState] = useState(null);
  const [roadsState, setRoadsState] = useState(null);
  const [clockSkewMs, setClockSkewMs] = useState(0);

  // Selected camp for bottom sheet
  const [selectedCamp, setSelectedCamp] = useState(null);

  // Tile status
  const [tileStatus, setTileStatus] = useState({ isSaved: false, sizeMb: null, missing: false });
  const [isSavingTiles, setIsSavingTiles] = useState(false);
  const [tileMessage, setTileMessage] = useState(null);

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);

  const loadStateData = async () => {
    try {
      const [campsRow, depotsRow, roadsRow, metaRow] = await Promise.all([
        db.stateCache.get('camps'),
        db.stateCache.get('depots'),
        db.stateCache.get('roads'),
        db.meta.get('clockSkewMs'),
      ]);

      if (campsRow) {
        setCampsState(campsRow);
        if (!selectedCamp && campsRow.data && campsRow.data[0]) {
          setSelectedCamp(campsRow.data[0]);
        }
      }
      if (depotsRow) setDepotsState(depotsRow);
      if (roadsRow) setRoadsState(roadsRow);
      if (typeof metaRow?.value === 'number') setClockSkewMs(metaRow.value);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStateData();
    checkTileStatus();
  }, []);

  const checkTileStatus = async () => {
    const status = await getTileCacheStatus();
    setTileStatus(status);
  };

  const handleSaveMap = async () => {
    setIsSavingTiles(true);
    setTileMessage(null);
    try {
      const sizeMb = await saveMapForOffline();
      setTileStatus({ isSaved: true, sizeMb, missing: false });
      setTileMessage(t('map.tileSaved', { size: sizeMb }));
    } catch (err) {
      if (err.message === 'tile_not_found') {
        setTileStatus((prev) => ({ ...prev, missing: true }));
        setTileMessage(t('map.noTiles'));
      } else {
        setTileMessage(err.message || 'Failed to save tiles');
      }
    } finally {
      setIsSavingTiles(false);
    }
  };

  useEffect(() => {
    if (tab !== 'map' || !mapContainerRef.current) return;

    let map = null;
    let isCancelled = false;

    async function startMap() {
      await setupOfflineTileSource();
      if (isCancelled) return;

      const style = buildMapStyle();
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style,
        center: fix ? [fix.lng, fix.lat] : MAP_FALLBACK_CENTER,
        zoom: 12,
        attributionControl: false,
      });

      map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: ATTRIBUTION_TEXT }));
      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

      mapInstanceRef.current = map;

      map.on('load', () => {
        if (isCancelled || !map) return;

        const bounds = new maplibregl.LngLatBounds();
        let markerCount = 0;

        // Add camp markers
        if (campsState?.data) {
          for (const camp of campsState.data) {
            if (camp.location?.lng && camp.location?.lat) {
              const el = document.createElement('div');
              el.className = 'w-7 h-7 rounded-full bg-primary-container text-white border-2 border-white flex items-center justify-center font-bold text-[10px] shadow-md cursor-pointer';
              el.innerText = '⛺';
              el.onclick = () => setSelectedCamp(camp);

              new maplibregl.Marker({ element: el })
                .setLngLat([camp.location.lng, camp.location.lat])
                .addTo(map);

              bounds.extend([camp.location.lng, camp.location.lat]);
              markerCount++;
            }
          }
        }

        // Add user fix marker
        if (fix?.lng && fix?.lat) {
          const userEl = document.createElement('div');
          userEl.className = 'w-5 h-5 rounded-full bg-blue-600 border-2 border-white shadow-md ring-4 ring-blue-400/40';
          new maplibregl.Marker({ element: userEl })
            .setLngLat([fix.lng, fix.lat])
            .addTo(map);
        }

        if (markerCount > 0 && !bounds.isEmpty()) {
          map.fitBounds(bounds, { padding: 40, maxZoom: 14 });
        }
      });
    }

    startMap();

    return () => {
      isCancelled = true;
      if (map) {
        map.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [tab, campsState, depotsState, fix]);

  const campsCount = campsState?.data?.length || 0;
  const asOfText = campsState?.as_of ? formatAsOf(campsState.as_of, { now: Date.now() }).ageText : 'recent';

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-4 py-4">
      {/* 1. TOP BADGES BAR */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-primary-container font-extrabold text-xs border border-surface-container-high shadow-xs">
            <span className="w-2 h-2 rounded-full bg-blue-600"></span>
            OFFLINE MAP
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white text-on-surface-variant font-medium text-xs border border-surface-container-high shadow-xs">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            as of {asOfText}
          </span>
        </div>

        <span className="px-3 py-1 rounded-full bg-primary-container text-white font-bold text-xs shadow-xs flex items-center gap-1">
          <span>⛺</span>
          <span>{campsCount} camps</span>
        </span>
      </div>

      {/* 2. SUB-TABS */}
      <div className="grid grid-cols-4 gap-1 p-1 bg-surface-container rounded-xl text-center border border-surface-container-high">
        {['map', 'camps', 'depots', 'roads'].map((tName) => {
          const isActive = tab === tName;
          const labels = { map: 'Map', camps: 'Camps', depots: 'Depots', roads: 'Roads' };
          return (
            <button
              key={tName}
              type="button"
              onClick={() => setTab(tName)}
              className={`py-2 rounded-lg font-bold text-xs transition cursor-pointer capitalize ${
                isActive
                  ? 'bg-primary-container text-white shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {labels[tName] || tName}
            </button>
          );
        })}
      </div>

      {/* 3. MAP VIEW */}
      {tab === 'map' && (
        <div className="space-y-3">
          {/* Road status legend */}
          <div className="bg-white rounded-xl p-3 border border-surface-container-high shadow-xs flex items-center justify-around text-xs">
            <div className="flex items-center gap-2">
              <span className="w-4 h-1 bg-[#102d69] rounded-full"></span>
              <span className="font-semibold text-on-surface">Road Flooded</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-4 h-1 bg-red-600 border-b border-dashed border-red-600"></span>
              <span className="font-semibold text-on-surface">Road Closed</span>
            </div>
          </div>

          {/* Map canvas container */}
          <div className="relative rounded-2xl overflow-hidden border border-surface-container-high shadow-xs h-[50vh] min-h-[320px] bg-surface-container">
            <div ref={mapContainerRef} className="w-full h-full" />
          </div>

          {/* Selected Camp Bottom Sheet */}
          {selectedCamp && (
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-md space-y-3">
              <div className="w-8 h-1 bg-surface-container-highest rounded-full mx-auto mb-1"></div>

              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-bold text-on-surface">
                    {selectedCamp.name || selectedCamp.camp_id}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                    <span className="text-xs text-on-surface-variant">
                      no report for 4 min
                    </span>
                  </div>
                </div>

                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 font-bold text-xs">
                  {selectedCamp.status || 'Uncertain'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 p-3 bg-surface-container/40 rounded-xl text-xs font-semibold text-on-surface">
                <div className="flex items-center gap-2">
                  <span>👥</span>
                  <span>{selectedCamp.headcount || 300} people</span>
                </div>
                <div className="flex items-center gap-2">
                  <span>💧</span>
                  <span>Water {selectedCamp.stock?.water?.days_left || 1.0} days left</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. CAMPS LIST TAB */}
      {tab === 'camps' && (
        <div className="space-y-3">
          {(!campsState?.data || campsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-surface-container-high rounded-2xl text-center text-xs text-on-surface-variant shadow-xs">
              No camps cached. Connect to sync camp records.
            </div>
          ) : (
            campsState.data.map((c) => (
              <div
                key={c.camp_id}
                className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-on-surface">{c.name || c.camp_id}</span>
                  <span className="px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-bold text-[10px]">
                    {c.status || 'Active'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-on-surface-variant font-medium">
                  <span>Capacity: {c.capacity || 'N/A'}</span>
                  <span>Headcount: {c.headcount || 0}</span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. DEPOTS TAB */}
      {tab === 'depots' && (
        <div className="space-y-3">
          {(!depotsState?.data || depotsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-surface-container-high rounded-2xl text-center text-xs text-on-surface-variant shadow-xs">
              No depots cached.
            </div>
          ) : (
            depotsState.data.map((d) => (
              <div
                key={d.depot_id}
                className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-1.5"
              >
                <span className="font-bold text-sm text-on-surface block">{d.name || d.depot_id}</span>
                <span className="text-xs text-on-surface-variant block font-medium">
                  Relief dispatch depot
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* 6. ROADS TAB */}
      {tab === 'roads' && (
        <div className="space-y-3">
          {(!roadsState?.data || roadsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-surface-container-high rounded-2xl text-center text-xs text-on-surface-variant shadow-xs">
              No road states cached.
            </div>
          ) : (
            roadsState.data.map((r) => (
              <div
                key={r.road_id}
                className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-center justify-between"
              >
                <div className="flex flex-col">
                  <span className="font-bold text-sm text-on-surface">{r.name || r.road_id}</span>
                  <span className="text-xs text-on-surface-variant font-medium">{r.band || 'Standard road'}</span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full font-bold text-xs capitalize ${
                  r.status === 'open' ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                }`}>
                  {r.status || 'Unknown'}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
