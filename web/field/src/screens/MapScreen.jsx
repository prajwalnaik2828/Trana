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
import { buildMapStyle, ATTRIBUTION_TEXT } from '../map/style.js';
import {
  setupOfflineTileSource,
  getTileCacheStatus,
  saveMapForOffline,
} from '../map/tileSource.js';
import { formatAsOf } from '../lib/asOf.js';

// Mangaluru coordinates matching mangaluru.pmtiles
export const MAP_FALLBACK_CENTER = [74.9327, 12.8718];

// Default baseline camps for the disaster relief zone (matching visual target)
const BASELINE_CAMPS = [
  {
    camp_id: 'camp-a',
    name: 'Camp A',
    status: 'Confirmed',
    headcount: 200,
    waterDays: 2.5,
    lastReport: 'synced 6 min ago',
    location: { lat: 12.8768, lng: 74.9377 },
  },
  {
    camp_id: 'camp-b',
    name: 'Camp B',
    status: 'Uncertain',
    headcount: 300,
    waterDays: 1.0,
    lastReport: 'no report for 4 min',
    location: { lat: 12.8668, lng: 74.9407 },
  },
  {
    camp_id: 'camp-c',
    name: 'Camp C',
    status: 'Unconfirmed',
    headcount: 150,
    waterDays: 1.5,
    lastReport: 'reported 12 min ago',
    location: { lat: 12.8658, lng: 74.9287 },
  },
  {
    camp_id: 'camp-d',
    name: 'Camp D',
    status: 'Confirmed',
    headcount: 450,
    waterDays: 3.0,
    lastReport: 'synced 3 min ago',
    location: { lat: 12.8798, lng: 74.9257 },
  },
  {
    camp_id: 'camp-e',
    name: 'Camp E',
    status: 'Accessible',
    headcount: 180,
    waterDays: 2.0,
    lastReport: 'synced 8 min ago',
    location: { lat: 12.8718, lng: 74.9327 },
  },
];

export default function MapScreen({
  session,
  onBack,
  onOpenVerifyReport,
  onOpenCampReport,
  onOpenTasks,
}) {
  const { fix } = useGeolocation();
  const { isOnline } = useOnlineStatus();

  // Active tab: 'map' | 'camps' | 'depots' | 'roads'
  const [tab, setTab] = useState('map');

  // Map display mode: 'tactical' (SVG vector terrain from Image 8) vs 'maplibre' (PMTiles)
  const [mapMode, setMapMode] = useState('tactical');

  // Cached state from Dexie
  const [campsState, setCampsState] = useState(null);
  const [depotsState, setDepotsState] = useState(null);
  const [roadsState, setRoadsState] = useState(null);
  const [clockSkewMs, setClockSkewMs] = useState(0);

  // Selected camp ID (defaults to 'camp-b' matching Image 8 target)
  const [selectedCampId, setSelectedCampId] = useState('camp-b');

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

      if (campsRow) setCampsState(campsRow);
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

  // Compile active camps list (combining baseline with server state cache)
  const activeCamps = BASELINE_CAMPS.map((base) => {
    const cached = campsState?.data?.find(
      (c) => c.camp_id === base.camp_id || c.name?.toLowerCase().includes(base.name.toLowerCase())
    );
    if (!cached) return base;
    return {
      ...base,
      headcount: cached.headcount ?? base.headcount,
      capacity: cached.capacity ?? base.capacity,
      status: cached.status ?? base.status,
      waterDays: cached.stock?.water?.days_left ?? base.waterDays,
    };
  });

  const displayCamp = activeCamps.find((c) => c.camp_id === selectedCampId) || activeCamps[1];

  // MapLibre GL map instance initialization (used when mapMode === 'maplibre')
  useEffect(() => {
    if (tab !== 'map' || mapMode !== 'maplibre' || !mapContainerRef.current) return;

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

        // Add camp markers on MapLibre canvas
        for (const camp of activeCamps) {
          if (camp.location?.lng && camp.location?.lat) {
            const el = document.createElement('div');
            el.className = `w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shadow-md cursor-pointer border-2 ${
              camp.camp_id === selectedCampId
                ? 'bg-primary text-white border-white ring-4 ring-primary/30 scale-110'
                : 'bg-primary-container text-white border-white'
            }`;
            el.innerText = camp.name.replace('Camp ', '');
            el.onclick = () => setSelectedCampId(camp.camp_id);

            new maplibregl.Marker({ element: el })
              .setLngLat([camp.location.lng, camp.location.lat])
              .addTo(map);

            bounds.extend([camp.location.lng, camp.location.lat]);
            markerCount++;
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
  }, [tab, mapMode, selectedCampId, campsState, fix]);

  const handleRecenter = () => {
    if (mapMode === 'maplibre' && mapInstanceRef.current) {
      mapInstanceRef.current.flyTo({
        center: fix ? [fix.lng, fix.lat] : MAP_FALLBACK_CENTER,
        zoom: 12,
      });
    } else {
      setSelectedCampId('camp-b');
    }
  };

  const handleToggleMode = () => {
    setMapMode((prev) => (prev === 'tactical' ? 'maplibre' : 'tactical'));
  };

  const handleVerifyCamp = async () => {
    if (session?.role === 'camp_lead') {
      if (onOpenCampReport) onOpenCampReport();
      return;
    }

    // Check if task exists for this camp
    try {
      const allTasks = await db.tasks.toArray();
      const existing = allTasks?.find((t) => t.camp_id === displayCamp.camp_id);
      if (existing && onOpenVerifyReport) {
        onOpenVerifyReport(existing);
        return;
      }
    } catch {
      // ignore
    }

    if (onOpenVerifyReport) {
      onOpenVerifyReport({
        task_id: `task-${displayCamp.camp_id}`,
        camp_id: displayCamp.camp_id,
        camp_name: displayCamp.name,
        reason: displayCamp.status === 'Uncertain' ? 'Camp silent for 4 min' : 'Status verification',
        created_at: new Date().toISOString(),
        accept_by: new Date(Date.now() + 180000).toISOString(),
      });
    } else if (onOpenTasks) {
      onOpenTasks();
    }
  };

  const campsCount = activeCamps.length;
  const asOfText = campsState?.as_of ? formatAsOf(campsState.as_of, { now: Date.now() }).ageText : '5 min ago';

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-4 py-4 select-none">
      {/* 1. SUB-TABS (Map, Camps, Depots, Roads) */}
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

      {/* 2. MAP VIEW */}
      {tab === 'map' && (
        <div className="flex flex-col w-full relative">
          {/* Map Canvas & Interactive Viewport Container */}
          <div className="relative w-full h-[520px] rounded-2xl overflow-hidden shadow-xs bg-[#f9f3e7] border border-surface-container-high">
            {/* Top Floating Status Pill Badges */}
            <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-2 pointer-events-auto">
                {/* Chip 1: Offline Map */}
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 backdrop-blur-md shadow-xs border border-surface-container-high">
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse"></span>
                  <span className="text-xs font-bold text-primary uppercase tracking-wider">
                    Offline map
                  </span>
                </div>
                {/* Chip 2: Cached Freshness */}
                <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/90 backdrop-blur-md shadow-xs border border-surface-container-high text-on-surface-variant">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="text-xs font-medium">as of {asOfText}</span>
                </div>
              </div>

              {/* Subtle Camp Counter */}
              <div className="pointer-events-auto flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-container text-white shadow-xs text-xs font-bold">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>
                <span>{campsCount} camps</span>
              </div>
            </div>

            {/* Floating Map Legend */}
            <div className="absolute top-14 left-3 z-10 bg-white/90 backdrop-blur-sm rounded-xl p-2.5 shadow-xs border border-surface-container-high space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-4 h-1.5 rounded-full bg-primary-container"></span>
                <span className="text-[10px] font-semibold text-on-surface-variant">Road R1 Flooded</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-0 border-t-2 border-dashed border-error"></span>
                <span className="text-[10px] font-semibold text-on-surface-variant">Road R2 Closed</span>
              </div>
            </div>

            {/* MAP CONTENT: Tactical SVG vs MapLibre */}
            {mapMode === 'tactical' ? (
              <svg className="w-full h-full object-cover" fill="none" viewBox="0 0 360 520" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  {/* Ground Subtle Contour Grid */}
                  <pattern height="30" id="tactical-grid" patternUnits="userSpaceOnUse" width="30">
                    <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#ede8dc" strokeWidth="0.5" />
                  </pattern>
                  {/* Callout Drop Shadow Filter */}
                  <filter height="140%" id="glow" width="140%" x="-20%" y="-20%">
                    <feDropShadow dx="0" dy="1" floodColor="#ba1a1a" floodOpacity="0.4" stdDeviation="1.5" />
                  </filter>
                </defs>

                {/* Land Baseline */}
                <rect fill="#FFF9ED" height="520" width="360" />
                <rect fill="url(#tactical-grid)" height="520" opacity="0.6" width="360" />

                {/* Water Reservoirs & Rivers */}
                <path
                  d="M-10 180 C 60 190, 80 230, 140 220 C 200 210, 240 270, 370 250 L 370 340 C 290 350, 210 320, 150 330 C 90 340, 50 390, -10 380 Z"
                  fill="#D2E4F2"
                />
                <path
                  d="M 140 220 C 170 140, 230 110, 270 40 L 300 45 C 260 120, 200 150, 170 225 Z"
                  fill="#BBDDF5"
                  opacity="0.85"
                />
                <path
                  d="M 150 330 C 130 400, 100 440, 40 530 L 15 520 C 75 435, 110 395, 125 330 Z"
                  fill="#BBDDF5"
                  opacity="0.7"
                />

                {/* Normal Accessible Roads */}
                <path d="M 40 50 L 110 120 L 220 120 L 290 80" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth="8" />
                <path d="M 40 50 L 110 120 L 220 120 L 290 80" fill="none" stroke="#dfd9ce" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                <path d="M 110 120 L 80 280 L 140 400 L 260 440" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth="8" />
                <path d="M 110 120 L 80 280 L 140 400 L 260 440" fill="none" stroke="#dfd9ce" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />

                {/* Unknown Status Road (Gray Dotted Line) */}
                <path d="M 290 80 L 330 160 L 310 240" stroke="#757781" strokeDasharray="2 4" strokeLinecap="round" strokeWidth="3" />

                {/* Unconfirmed Closure Road (Amber Dashed with Alert badge) */}
                <path d="M 220 120 L 260 210 L 210 280" stroke="#825500" strokeDasharray="6 4" strokeLinecap="round" strokeWidth="3.5" />
                <g transform="translate(245, 160)">
                  <circle cx="0" cy="0" fill="#ffb951" r="8" />
                  <text fill="#291800" fontFamily="sans-serif" fontSize="10" fontWeight="700" textAnchor="middle" x="0" y="3">!</text>
                </g>

                {/* Road R2: Closed Road (Red Dashed Line) */}
                <path d="M 80 280 L 150 270 L 210 280" stroke="#ba1a1a" strokeDasharray="6 4" strokeLinecap="round" strokeWidth="4" />
                <g transform="translate(145, 266)">
                  <rect fill="#ffdad6" height="16" rx="4" width="28" x="-14" y="-8" />
                  <text fill="#93000a" fontFamily="sans-serif" fontSize="9" fontWeight="700" textAnchor="middle" x="0" y="3.5">R2</text>
                </g>

                {/* Road R1: Flooded Road in Navy with Red Outline */}
                <path d="M 80 280 L 120 340 L 140 400" stroke="#ba1a1a" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7" />
                <path d="M 80 280 L 120 340 L 140 400" stroke="#102d69" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" />
                <g transform="translate(98, 328)">
                  <rect fill="#102d69" height="16" rx="4" width="28" x="-14" y="-8" />
                  <text fill="#ffffff" fontFamily="sans-serif" fontSize="9" fontWeight="700" textAnchor="middle" x="0" y="3.5">R1</text>
                </g>

                {/* Camp A (Confirmed - Green with checkmark) */}
                <g className="cursor-pointer" transform="translate(40, 50)" onClick={() => setSelectedCampId('camp-a')}>
                  <circle cx="0" cy="0" fill="#f9f3e7" r="14" />
                  <circle cx="0" cy="0" fill="#74db92" r="10" />
                  <path d="M -3 0 L -1 2 L 4 -3" fill="none" stroke="#00210d" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  <rect fill="#ffffff" height="16" rx="4" width="48" x="-24" y="14" stroke="#dfd9ce" strokeWidth="0.5" />
                  <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="600" textAnchor="middle" x="0" y="25">Camp A</text>
                  {selectedCampId === 'camp-a' && (
                    <circle cx="0" cy="0" fill="none" stroke="#102d69" strokeWidth="2" r="18" strokeDasharray="3 3" />
                  )}
                </g>

                {/* Camp D (Confirmed - Green with checkmark) */}
                <g className="cursor-pointer" transform="translate(290, 80)" onClick={() => setSelectedCampId('camp-d')}>
                  <circle cx="0" cy="0" fill="#f9f3e7" r="14" />
                  <circle cx="0" cy="0" fill="#74db92" r="10" />
                  <path d="M -3 0 L -1 2 L 4 -3" fill="none" stroke="#00210d" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  <rect fill="#ffffff" height="16" rx="4" width="48" x="-24" y="14" stroke="#dfd9ce" strokeWidth="0.5" />
                  <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="600" textAnchor="middle" x="0" y="25">Camp D</text>
                  {selectedCampId === 'camp-d' && (
                    <circle cx="0" cy="0" fill="none" stroke="#102d69" strokeWidth="2" r="18" strokeDasharray="3 3" />
                  )}
                </g>

                {/* Camp C (Unconfirmed - Amber with half-circle) */}
                <g className="cursor-pointer" transform="translate(260, 440)" onClick={() => setSelectedCampId('camp-c')}>
                  <circle cx="0" cy="0" fill="#f9f3e7" r="14" />
                  <circle cx="0" cy="0" fill="#ffb951" r="10" />
                  <path d="M 0 -7 A 7 7 0 0 1 0 7 Z" fill="#633f00" />
                  <rect fill="#ffffff" height="16" rx="4" width="48" x="-24" y="14" stroke="#dfd9ce" strokeWidth="0.5" />
                  <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="600" textAnchor="middle" x="0" y="25">Camp C</text>
                  {selectedCampId === 'camp-c' && (
                    <circle cx="0" cy="0" fill="none" stroke="#102d69" strokeWidth="2" r="18" strokeDasharray="3 3" />
                  )}
                </g>

                {/* Camp E (Unconfirmed / Accessible) */}
                <g className="cursor-pointer" transform="translate(310, 240)" onClick={() => setSelectedCampId('camp-e')}>
                  <circle cx="0" cy="0" fill="#f9f3e7" r="13" />
                  <circle cx="0" cy="0" fill="#ffb951" r="9" />
                  <circle cx="0" cy="0" fill="#291800" r="3" />
                  <rect fill="#ffffff" height="16" rx="4" width="48" x="-24" y="14" stroke="#dfd9ce" strokeWidth="0.5" />
                  <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="600" textAnchor="middle" x="0" y="25">Camp E</text>
                  {selectedCampId === 'camp-e' && (
                    <circle cx="0" cy="0" fill="none" stroke="#102d69" strokeWidth="2" r="18" strokeDasharray="3 3" />
                  )}
                </g>

                {/* "YOU" Location Pin (Navy pulse ripple and primary locator) */}
                <g transform="translate(100, 210)">
                  <circle cx="0" cy="0" fill="#102d69" fillOpacity="0.18" r="18">
                    <animate attributeName="r" dur="2.5s" repeatCount="indefinite" values="10;22;10" />
                    <animate attributeName="opacity" dur="2.5s" repeatCount="indefinite" values="0.8;0;0.8" />
                  </circle>
                  <circle cx="0" cy="0" fill="#ffffff" r="8" stroke="#102d69" strokeWidth="2.5" />
                  <circle cx="0" cy="0" fill="#102d69" r="4.5" />
                  <rect fill="#102d69" height="14" rx="3" width="30" x="-15" y="-22" />
                  <text fill="#ffffff" fontFamily="sans-serif" fontSize="8" fontWeight="700" textAnchor="middle" x="0" y="-12">YOU</text>
                </g>

                {/* Camp B (SELECTED / UNCERTAIN - Violet ring, question mark, elevated focus target) */}
                <g className="cursor-pointer" transform="translate(80, 280)" onClick={() => setSelectedCampId('camp-b')}>
                  {selectedCampId === 'camp-b' ? (
                    <>
                      <circle cx="0" cy="0" fill="#ede8dc" fillOpacity="0.5" r="24" stroke="#757781" strokeDasharray="3 3" strokeWidth="1.5" />
                      <circle cx="0" cy="0" fill="#ede8dc" r="15" />
                      <circle cx="0" cy="0" fill="#ede8dc" r="11" stroke="#444650" strokeDasharray="3 2" strokeWidth="2" />
                      <text fill="#1d1c14" fontFamily="sans-serif" fontSize="11" fontWeight="700" textAnchor="middle" x="0" y="4">?</text>
                      <g transform="translate(0, -32)">
                        <rect fill="#102d69" filter="url(#glow)" height="20" rx="6" width="60" x="-30" y="-10" />
                        <polygon fill="#102d69" points="-4,10 4,10 0,14" />
                        <text fill="#ffffff" fontFamily="sans-serif" fontSize="10" fontWeight="700" textAnchor="middle" x="0" y="4">Camp B</text>
                      </g>
                    </>
                  ) : (
                    <>
                      <circle cx="0" cy="0" fill="#f9f3e7" r="14" />
                      <circle cx="0" cy="0" fill="#ede8dc" r="10" stroke="#757781" strokeDasharray="2 2" />
                      <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="700" textAnchor="middle" x="0" y="3.5">?</text>
                      <rect fill="#ffffff" height="16" rx="4" width="48" x="-24" y="14" stroke="#dfd9ce" strokeWidth="0.5" />
                      <text fill="#1d1c14" fontFamily="sans-serif" fontSize="10" fontWeight="600" textAnchor="middle" x="0" y="25">Camp B</text>
                    </>
                  )}
                </g>
              </svg>
            ) : (
              <div ref={mapContainerRef} className="w-full h-full" />
            )}

            {/* Floating Re-center / Zoom & Layers Controls */}
            <div className="absolute right-3 bottom-36 z-20 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleRecenter}
                aria-label="Recenter map"
                className="w-11 h-11 rounded-xl bg-white/95 backdrop-blur-md shadow-md flex items-center justify-center text-primary active:bg-surface-container-high border border-surface-container-high transition cursor-pointer"
                title="Recenter"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0013 3.06V1h-2v2.06A8.994 8.994 0 003.06 11H1v2h2.06A8.994 8.994 0 0011 20.94V23h2v-2.06A8.994 8.994 0 0020.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z" />
                </svg>
              </button>
              <button
                type="button"
                onClick={handleToggleMode}
                aria-label="Toggle map view"
                className={`w-11 h-11 rounded-xl shadow-md flex items-center justify-center border border-surface-container-high transition cursor-pointer ${
                  mapMode === 'maplibre'
                    ? 'bg-primary text-white'
                    : 'bg-white/95 text-on-surface-variant backdrop-blur-md active:bg-surface-container-high'
                }`}
                title={mapMode === 'tactical' ? 'Switch to Offline Tile Map' : 'Switch to Tactical Vector View'}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                </svg>
              </button>
            </div>
          </div>

          {/* Bottom Sheet (Half Open Modal / Triage Details) */}
          <div className="relative -mt-32 z-30 w-full rounded-t-[20px] bg-white shadow-[0_-8px_24px_rgba(16,45,105,0.08)] px-4 pt-3 pb-6 flex flex-col border border-surface-container-high/60">
            {/* Center Drag / Grab Handle */}
            <div className="w-10 h-1.5 rounded-full bg-surface-container-highest self-center mb-3"></div>

            {/* Header Row: Camp Title & Status Chip */}
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-primary tracking-tight">
                    {displayCamp.name}
                  </h2>
                  <div
                    className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      displayCamp.status === 'Confirmed'
                        ? 'bg-[#74db92]/20 text-[#00210d]'
                        : displayCamp.status === 'Uncertain'
                        ? 'bg-surface-container-high text-on-surface-variant'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {displayCamp.status === 'Confirmed' ? (
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01" />
                      </svg>
                    )}
                    <span>{displayCamp.status}</span>
                  </div>
                </div>
                <p className="text-xs text-error mt-0.5 flex items-center gap-1 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-error animate-ping"></span>
                  <span>{displayCamp.lastReport}</span>
                </p>
              </div>

              {/* Quick Triage Indicator Badge */}
              <div className="w-9 h-9 rounded-lg bg-surface-container-low flex items-center justify-center text-primary-container shrink-0 border border-surface-container-high">
                <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
            </div>

            {/* Key Metrics & Field State Line */}
            <div className="rounded-xl bg-surface-container-low p-3 mb-4 flex items-center justify-between border border-surface-container-high/60 text-xs sm:text-sm">
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span className="font-semibold text-on-surface">{displayCamp.headcount} people</span>
              </div>
              <div className="w-1 h-1 rounded-full bg-outline-variant"></div>
              <div className="flex items-center gap-1.5">
                <svg className="w-4 h-4 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                </svg>
                <span className="font-semibold text-on-surface">Water {displayCamp.waterDays} day</span>
              </div>
              <div className="w-1 h-1 rounded-full bg-outline-variant"></div>
              <div className="flex items-center gap-1 text-on-surface-variant font-medium">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Last known</span>
              </div>
            </div>

            {/* Operational Single Action Trigger */}
            <button
              type="button"
              onClick={handleVerifyCamp}
              className="w-full h-14 rounded-xl bg-primary text-white font-bold text-base flex items-center justify-center gap-2 active:bg-primary-container shadow-md transition-all cursor-pointer hover:bg-primary/95"
            >
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <span>Verify camp</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. CAMPS LIST TAB */}
      {tab === 'camps' && (
        <div className="space-y-3">
          {activeCamps.map((c) => (
            <div
              key={c.camp_id}
              onClick={() => {
                setSelectedCampId(c.camp_id);
                setTab('map');
              }}
              className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-2 cursor-pointer hover:border-primary/40 transition"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-on-surface">{c.name}</span>
                <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                  c.status === 'Confirmed' ? 'bg-[#74db92]/20 text-[#00210d]' : 'bg-surface-container text-on-surface-variant'
                }`}>
                  {c.status}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-on-surface-variant font-medium">
                <span>Headcount: {c.headcount}</span>
                <span>Water: {c.waterDays} days</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. DEPOTS TAB */}
      {tab === 'depots' && (
        <div className="space-y-3">
          {(!depotsState?.data || depotsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-surface-container-high rounded-2xl text-center text-xs text-on-surface-variant shadow-xs">
              Relief dispatch depots cached on next server sync.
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

      {/* 5. ROADS TAB */}
      {tab === 'roads' && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-center justify-between">
            <div className="flex flex-col">
              <span className="font-bold text-sm text-on-surface">Road R1</span>
              <span className="text-xs text-on-surface-variant font-medium">Main access corridor</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full font-bold text-xs bg-rose-100 text-rose-900">
              Flooded
            </span>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-center justify-between">
            <div className="flex flex-col">
              <span className="font-bold text-sm text-on-surface">Road R2</span>
              <span className="text-xs text-on-surface-variant font-medium">Northern bypass</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full font-bold text-xs bg-rose-100 text-rose-900">
              Closed
            </span>
          </div>
          {roadsState?.data?.map((r) => (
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
          ))}
        </div>
      )}
    </div>
  );
}
