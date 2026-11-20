// src/screens/MapScreen.jsx
// Purpose: Offline map and cached server state (camps, depots, roads) with "as of" badges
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

// DEMO ASSUMPTION (client UX only)
// TODO(decision) N4: Coordinates for demo disaster zone (Bangalore center fallback)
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
  const [outboxCount, setOutboxCount] = useState(0);

  // Tile status: { isSaved: boolean, sizeMb: number|null, missing: boolean }
  const [tileStatus, setTileStatus] = useState({ isSaved: false, sizeMb: null, missing: false });
  const [isSavingTiles, setIsSavingTiles] = useState(false);
  const [tileMessage, setTileMessage] = useState(null);

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);

  // Load cached state, clock skew, and outbox count
  const loadStateData = async () => {
    try {
      const [campsRow, depotsRow, roadsRow, metaRow, count] = await Promise.all([
        db.stateCache.get('camps'),
        db.stateCache.get('depots'),
        db.stateCache.get('roads'),
        db.meta.get('clockSkewMs'),
        db.outbox.count(),
      ]);

      if (campsRow) setCampsState(campsRow);
      if (depotsRow) setDepotsState(depotsRow);
      if (roadsRow) setRoadsState(roadsRow);
      if (typeof metaRow?.value === 'number') setClockSkewMs(metaRow.value);
      setOutboxCount(count);
    } catch {
      // Ignore read errors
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

  // Initialize MapLibre map on 'map' tab
  useEffect(() => {
    if (tab !== 'map' || !mapContainerRef.current) return;

    let map = null;
    let isCancelled = false;

    async function startMap() {
      try {
        await setupOfflineTileSource(maplibregl);
      } catch {
        // Continue with default style
      }

      if (isCancelled || !mapContainerRef.current) return;

      const style = buildMapStyle();

      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style,
        center: MAP_FALLBACK_CENTER,
        zoom: 12,
        attributionControl: false,
      });

      map.addControl(
        new maplibregl.AttributionControl({
          compact: false,
          customAttribution: ATTRIBUTION_TEXT,
        })
      );

      mapInstanceRef.current = map;

      map.on('load', () => {
        if (isCancelled) return;

        const bounds = new maplibregl.LngLatBounds();
        let markerCount = 0;

        // 1. Add Camps Markers
        const camps = campsState?.data || [];
        camps.forEach((camp) => {
          if (typeof camp.location?.lng === 'number' && typeof camp.location?.lat === 'number') {
            bounds.extend([camp.location.lng, camp.location.lat]);
            markerCount++;

            const el = document.createElement('div');
            el.className =
              'cursor-pointer px-2 py-1 rounded-lg bg-white border-2 border-sky-700 shadow-md flex items-center gap-1.5 text-xs font-bold text-sky-950 whitespace-nowrap';
            el.innerHTML = `<span>🏕️</span><span>${camp.name || camp.camp_id}</span><span class="text-[10px] uppercase font-mono px-1 py-0.2 bg-sky-100 rounded">${camp.status || ''}</span>`;

            const popup = new maplibregl.Popup({ offset: 15 }).setHTML(`
              <div class="p-2 space-y-1.5 text-xs font-sans">
                <div class="font-bold text-sm text-gray-900">${camp.name || camp.camp_id}</div>
                <div class="text-gray-700">${t('map.statusLabel')}: <strong class="uppercase">${camp.status}</strong></div>
                ${camp.headcount !== null && camp.headcount !== undefined ? `<div class="text-gray-700">${t('map.headcountLabel')}: <strong>${camp.headcount}</strong></div>` : ''}
                <div class="text-[11px] text-gray-500 pt-1 border-t border-gray-100">${t('map.reportedTime', { time: camp.last_report_at || t('map.noReport') })}</div>
              </div>
            `);

            new maplibregl.Marker({ element: el })
              .setLngLat([camp.location.lng, camp.location.lat])
              .setPopup(popup)
              .addTo(map);
          }
        });

        // 2. Add Depots Markers
        const depots = depotsState?.data || [];
        depots.forEach((depot) => {
          if (typeof depot.location?.lng === 'number' && typeof depot.location?.lat === 'number') {
            bounds.extend([depot.location.lng, depot.location.lat]);
            markerCount++;

            const el = document.createElement('div');
            el.className =
              'cursor-pointer px-2 py-1 rounded-lg bg-white border-2 border-emerald-700 shadow-md flex items-center gap-1.5 text-xs font-bold text-emerald-950 whitespace-nowrap';
            el.innerHTML = `<span>🏢</span><span>${depot.name || depot.depot_id}</span>`;

            const popup = new maplibregl.Popup({ offset: 15 }).setHTML(`
              <div class="p-2 space-y-1.5 text-xs font-sans">
                <div class="font-bold text-sm text-gray-900">${depot.name || depot.depot_id}</div>
                <div class="text-[11px] text-gray-500 pt-1 border-t border-gray-100">Reported: ${depot.last_report_at || 'no report'}</div>
              </div>
            `);

            new maplibregl.Marker({ element: el })
              .setLngLat([depot.location.lng, depot.location.lat])
              .setPopup(popup)
              .addTo(map);
          }
        });

        // 3. Add Phone GPS position marker if usable
        if (fix && typeof fix.lng === 'number' && typeof fix.lat === 'number') {
          bounds.extend([fix.lng, fix.lat]);
          markerCount++;

          const el = document.createElement('div');
          el.className =
            'w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-lg ring-4 ring-blue-300';
          new maplibregl.Marker({ element: el })
            .setLngLat([fix.lng, fix.lat])
            .setPopup(new maplibregl.Popup().setText('Your current location'))
            .addTo(map);
        }

        // Fit bounds if markers exist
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

  // Current snapshot as_of time depending on active tab
  const getSnapshotAsOf = () => {
    if (tab === 'camps') return campsState?.as_of;
    if (tab === 'depots') return depotsState?.as_of;
    if (tab === 'roads') return roadsState?.as_of;
    return campsState?.as_of || depotsState?.as_of || roadsState?.as_of;
  };

  // Order camps: camp lead's own camp first
  const getOrderedCamps = () => {
    const list = campsState?.data || [];
    if (!session || session.role !== 'camp_lead' || !session.camp_id) {
      return list;
    }
    return [...list].sort((a, b) => {
      if (a.camp_id === session.camp_id) return -1;
      if (b.camp_id === session.camp_id) return 1;
      return 0;
    });
  };

  const getStatusDesc = (status) => {
    if (status === 'confirmed') return t('map.statusConfirmedDesc');
    if (status === 'unconfirmed') return t('map.statusUnconfirmedDesc');
    if (status === 'uncertain') return t('map.statusUncertainDesc');
    return '';
  };

  const getFlagLabel = (flag) => {
    if (flag === 'silent') return t('map.flagSilent');
    if (flag === 'provisional') return t('map.flagProvisional');
    if (flag === 'possible_duplicate') return t('map.flagDuplicate');
    if (flag === 'conflicting_reports') return t('map.flagConflict');
    return flag;
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-4 pb-16">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('obs.backToHome')}</span>
        </button>
        <span className="text-xs font-mono text-gray-500">
          {session?.role === 'volunteer' ? t('home.roleVolunteer') : t('home.roleCampLead')}
        </span>
      </div>

      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t('map.title')}</h2>
        <p className="text-sm text-gray-600 mt-0.5">{t('map.subtitle')}</p>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 bg-gray-200 rounded-xl text-center">
        {['map', 'camps', 'depots', 'roads'].map((tName) => {
          const isActive = tab === tName;
          const getTabLabel = (k) => {
            if (k === 'map') return t('map.tabMap');
            if (k === 'camps') return t('map.tabCamps');
            if (k === 'depots') return t('map.tabDepots');
            return t('map.tabRoads');
          };
          return (
            <button
              key={tName}
              type="button"
              onClick={() => setTab(tName)}
              className={`min-h-[48px] rounded-lg font-bold text-xs transition cursor-pointer flex items-center justify-center ${
                isActive ? 'bg-white text-sky-900 shadow-sm' : 'text-gray-700 hover:text-gray-900'
              }`}
            >
              {getTabLabel(tName)}
            </button>
          );
        })}
      </div>

      {/* TAB: MAP */}
      {tab === 'map' && (
        <div className="space-y-3">
          {/* Tile state banner */}
          <div className="p-3 bg-white border border-gray-200 rounded-xl shadow-sm space-y-2 text-xs">
            {tileStatus.isSaved ? (
              <div className="text-emerald-800 font-semibold flex items-center gap-1.5">
                <span>💾</span>
                <span>{t('map.tileSaved', { size: tileStatus.sizeMb })}</span>
              </div>
            ) : tileStatus.missing ? (
              <div className="text-amber-800 flex items-center gap-1.5 font-medium">
                <span>⚠️</span>
                <span>{t('map.noTiles')}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="text-gray-700">{t('map.tileNotSaved')}</div>
                <button
                  type="button"
                  disabled={isSavingTiles || !isOnline}
                  onClick={handleSaveMap}
                  className="min-h-[44px] px-3 py-2 bg-sky-700 text-white rounded-lg font-semibold hover:bg-sky-800 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                >
                  {isSavingTiles ? (
                    <>
                      <span className="animate-spin">⏳</span>
                      <span>{t('map.savingTile')}</span>
                    </>
                  ) : (
                    <span>{t('map.saveBtn')}</span>
                  )}
                </button>
              </div>
            )}

            {tileMessage && (
              <div className="text-xs text-sky-900 font-medium pt-1 border-t border-gray-100">
                {tileMessage}
              </div>
            )}
          </div>

          {/* Map canvas container */}
          <div className="relative rounded-xl overflow-hidden border border-gray-300 shadow-inner h-[62vh] min-h-[350px]">
            <div ref={mapContainerRef} className="w-full h-full" />
          </div>
        </div>
      )}

      {/* TAB: CAMPS */}
      {tab === 'camps' && (
        <div className="space-y-3">
          {(!campsState?.data || campsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-gray-200 rounded-xl text-center text-sm text-gray-500">
              {t('map.noData')}
            </div>
          ) : (
            getOrderedCamps().map((camp) => {
              const isOwnCamp = session?.camp_id === camp.camp_id;
              return (
                <div
                  key={camp.camp_id}
                  className={`bg-white border rounded-xl p-4 shadow-sm space-y-3 ${
                    isOwnCamp ? 'border-sky-500 ring-2 ring-sky-200' : 'border-gray-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base">🏕️</span>
                        <h3 className="font-bold text-gray-900 text-base">{camp.name || camp.camp_id}</h3>
                      </div>
                      {isOwnCamp && (
                        <span className="inline-block mt-0.5 text-[11px] font-bold text-sky-700 uppercase tracking-wide">
                          ★ {t('map.yourCamp')}
                        </span>
                      )}
                    </div>

                    <AsOfBadge
                      iso={camp.last_report_at}
                      now={Date.now()}
                      skewMs={clockSkewMs}
                    />
                  </div>

                  {/* Status word & plain explanation */}
                  <div className="p-2.5 bg-gray-50 rounded-lg space-y-1">
                    <div className="text-xs font-bold uppercase tracking-wider text-gray-800">
                      {t('map.statusLabel')}: {camp.status}
                    </div>
                    <div className="text-xs text-gray-600">
                      {getStatusDesc(camp.status)}
                    </div>
                  </div>

                  {/* Flags */}
                  {Array.isArray(camp.flags) && camp.flags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {camp.flags.map((flag) => (
                        <span
                          key={flag}
                          className="px-2 py-0.5 text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 rounded-md"
                        >
                          ⚠️ {getFlagLabel(flag)}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Headcount & Capacity */}
                  <div className="grid grid-cols-2 gap-2 text-xs text-gray-800 bg-sky-50/50 p-2.5 rounded-lg border border-sky-100">
                    <div>
                      <span className="text-gray-500 block">{t('map.headcountLabel')}:</span>
                      <span className="font-bold text-sm">{camp.headcount ?? t('map.notReported')}</span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">{t('map.capacityLabel')}:</span>
                      <span className="font-bold text-sm">{camp.capacity ?? t('map.notAvailable')}</span>
                    </div>
                  </div>

                  {/* Vulnerable Counts (Aggregated counts only per Decision 12) */}
                  {camp.vulnerable && (
                    <div className="text-xs text-gray-700 space-y-1">
                      <span className="font-bold text-gray-600 block">{t('map.vulnerableHeading')}:</span>
                      <div className="flex gap-3 text-xs font-medium">
                        <span>{t('map.elderlyLabel')}: <strong>{camp.vulnerable.elderly ?? 0}</strong></span>
                        <span>{t('map.childrenLabel')}: <strong>{camp.vulnerable.children ?? 0}</strong></span>
                        <span>{t('map.medicalLabel')}: <strong>{camp.vulnerable.medical ?? 0}</strong></span>
                      </div>
                    </div>
                  )}

                  {/* Stock entries */}
                  {camp.stock && Object.keys(camp.stock).length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-gray-100 text-xs">
                      <span className="font-bold text-gray-700">{t('map.stock')}</span>
                      <div className="grid grid-cols-1 gap-1.5">
                        {Object.entries(camp.stock).map(([item, entry]) => (
                          <div key={item} className="flex items-center justify-between p-1.5 bg-gray-50 rounded">
                            <span className="capitalize font-medium text-gray-800">
                              {item}: {entry.quantity} {entry.unit}
                              {entry.days_left !== null && entry.days_left !== undefined && (
                                <span className="ml-1 text-sky-800 font-bold">({entry.days_left}d left)</span>
                              )}
                            </span>
                            <AsOfBadge iso={entry.as_of} skewMs={clockSkewMs} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Open Requests */}
                  {Array.isArray(camp.requests) && camp.requests.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-gray-100 text-xs">
                      <span className="font-bold text-rose-800">{t('map.requests')}</span>
                      <div className="space-y-1">
                        {camp.requests.map((req, idx) => (
                          <div key={idx} className="flex items-center justify-between p-1.5 bg-rose-50/70 border border-rose-100 rounded">
                            <div>
                              <span className="font-bold capitalize text-rose-950">
                                {req.item}: {req.quantity}
                              </span>
                              <span className="ml-1.5 text-[11px] uppercase font-mono px-1 py-0.2 bg-rose-200 text-rose-900 rounded">
                                {req.urgency}
                              </span>
                              {req.medical_flag && (
                                <span className="ml-1 text-[11px] font-bold text-rose-700">🚑 {t('map.medicalLabel')}</span>
                              )}
                            </div>
                            <AsOfBadge iso={req.reported_at} skewMs={clockSkewMs} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB: DEPOTS */}
      {tab === 'depots' && (
        <div className="space-y-3">
          {(!depotsState?.data || depotsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-gray-200 rounded-xl text-center text-sm text-gray-500">
              {t('map.noData')}
            </div>
          ) : (
            depotsState.data.map((depot) => (
              <div key={depot.depot_id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-base">🏢</span>
                    <h3 className="font-bold text-gray-900 text-base">{depot.name || depot.depot_id}</h3>
                  </div>
                  <AsOfBadge iso={depot.last_report_at} skewMs={clockSkewMs} />
                </div>

                {depot.stock && Object.keys(depot.stock).length > 0 && (
                  <div className="space-y-1 text-xs pt-1">
                    <span className="font-bold text-gray-700">{t('map.stock')}</span>
                    <div className="space-y-1">
                      {Object.entries(depot.stock).map(([item, entry]) => (
                        <div key={item} className="flex items-center justify-between p-1.5 bg-gray-50 rounded">
                          <span className="capitalize font-medium text-gray-800">
                            {item}: {entry.quantity} {entry.unit}
                          </span>
                          <AsOfBadge iso={entry.as_of} skewMs={clockSkewMs} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: ROADS */}
      {tab === 'roads' && (
        <div className="space-y-3">
          {(!roadsState?.data || roadsState.data.length === 0) ? (
            <div className="p-6 bg-white border border-gray-200 rounded-xl text-center text-sm text-gray-500">
              {t('map.noData')}
            </div>
          ) : (
            roadsState.data.map((road) => {
              const status = road.status || 'unknown';
              let badgeColor = 'bg-gray-100 text-gray-800 border-gray-300';
              if (status === 'blocked' || status === 'flooded') {
                badgeColor = 'bg-rose-100 text-rose-900 border-rose-300';
              } else if (status === 'open') {
                badgeColor = 'bg-emerald-100 text-emerald-900 border-emerald-300';
              }

              return (
                <div key={road.road_id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base">🛣️</span>
                        <h3 className="font-bold text-gray-900 text-base">{road.road_id}</h3>
                      </div>
                      <span className={`inline-block mt-1 px-2 py-0.5 text-xs font-bold uppercase rounded border ${badgeColor}`}>
                        {status}
                      </span>
                    </div>

                    <AsOfBadge iso={road.last_report_at} skewMs={clockSkewMs} />
                  </div>

                  {road.band && (
                    <div className="text-xs text-gray-700">
                      <span className="font-medium text-gray-500">{t('map.conditionBand')}:</span>{' '}
                      <span className="font-semibold">{road.band}</span>
                    </div>
                  )}

                  {Array.isArray(road.warnings) && road.warnings.length > 0 && (
                    <div className="p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 space-y-0.5">
                      {road.warnings.map((w, i) => (
                        <div key={i}>⚠️ {w}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Snapshot Footer on Every Tab */}
      <div className="mt-4 pt-3 border-t border-gray-200 text-xs text-gray-500 flex flex-col gap-1 items-center text-center">
        {getSnapshotAsOf() ? (
          <div>
            {t('map.snapshotAsOf', {
              time: new Date(getSnapshotAsOf()).toLocaleTimeString(),
            })}
          </div>
        ) : (
          <div>{t('map.noData')}</div>
        )}

        <div className="font-medium text-sky-800">
          {t('map.unsentCount', { count: outboxCount })}
        </div>
      </div>
    </div>
  );
}
