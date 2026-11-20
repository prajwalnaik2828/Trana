/**
 * MapPanel Component.
 * MapLibre visualization showing camps, depots, roads, closures, active route, vehicles, and tasks.
 * Owner: Person C (Command).
 */

import React, { useEffect, useRef, useMemo } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildMapStyle } from '../map/mapStyle.js';
import roadsGeojsonRaw from '../../../../scenario/roads.geojson?raw';
import vehiclesData from '../../../../scenario/vehicles.json';
import { ageText } from '../api/client.js';
import campsFixture from '../fixtures/camps.sample.json';
import depotsFixture from '../fixtures/depots.sample.json';

const VOLUNTEER_STALE_MIN = 15;
const roadsGeojson = JSON.parse(roadsGeojsonRaw);

export default function MapPanel({
  camps = [],
  depots = [],
  roadsState = [],
  tasks = [],
  events = [],
  selectedCampId = null,
  onSelectCamp,
  activeRoutePath = null,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);

  // Fallback to sample fixtures if arrays are empty
  const effectiveCamps = useMemo(() => {
    return camps && camps.length > 0 ? camps : (campsFixture.camps || []);
  }, [camps]);

  const effectiveDepots = useMemo(() => {
    return depots && depots.length > 0 ? depots : (depotsFixture.depots || []);
  }, [depots]);

  // Initialize MapLibre
  useEffect(() => {
    if (mapRef.current || !mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildMapStyle(),
      center: [74.86, 12.92],
      zoom: 11,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;

    map.on('load', () => {
      // 1. Roads GeoJSON Source
      if (!map.getSource('roads-source')) {
        map.addSource('roads-source', {
          type: 'geojson',
          data: roadsGeojson,
        });

        // Layer: Passable / open roads (solid green)
        map.addLayer({
          id: 'roads-passable',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'passable'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 3.5,
            'line-color': '#10b981',
          },
        });

        // Layer: Confirmed closed roads (solid red)
        map.addLayer({
          id: 'roads-confirmed-closed',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'confirmed_closed'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4.5,
            'line-color': '#ef4444',
          },
        });

        // Layer: Unconfirmed closure (dashed orange)
        map.addLayer({
          id: 'roads-unconfirmed-closure',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'unconfirmed_closure'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4,
            'line-color': '#f59e0b',
            'line-dasharray': [2, 2],
          },
        });

        // Layer: Unknown road status (dashed grey)
        map.addLayer({
          id: 'roads-unknown',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'unknown'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 3,
            'line-color': '#94a3b8',
            'line-dasharray': [2, 2],
          },
        });
      }

      // 2. Active Route Source and Layers
      if (!map.getSource('route-source')) {
        map.addSource('route-source', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [],
          },
        });

        map.addLayer({
          id: 'route-casing',
          type: 'line',
          source: 'route-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 8,
            'line-color': '#0284c7',
            'line-opacity': 0.6,
          },
        });

        map.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4.5,
            'line-color': '#38bdf8',
          },
        });
      }

      // Initial Fit Bounds to Camps & Depots
      const bounds = new maplibregl.LngLatBounds();
      camps.forEach((c) => {
        if (c.location) bounds.extend([c.location.lng, c.location.lat]);
      });
      depots.forEach((d) => {
        if (d.location) bounds.extend([d.location.lng, d.location.lat]);
      });

      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
      }
    });

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Fit bounds whenever effectiveCamps or effectiveDepots change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || effectiveCamps.length === 0) return;

    const fit = () => {
      const bounds = new maplibregl.LngLatBounds();
      effectiveCamps.forEach((c) => {
        if (c.location && typeof c.location.lng === 'number' && typeof c.location.lat === 'number') {
          bounds.extend([c.location.lng, c.location.lat]);
        }
      });
      effectiveDepots.forEach((d) => {
        if (d.location && typeof d.location.lng === 'number' && typeof d.location.lat === 'number') {
          bounds.extend([d.location.lng, d.location.lat]);
        }
      });

      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 60, bottom: 60, left: 60, right: 60 },
          maxZoom: 13,
          duration: 300,
        });
      }
    };

    if (map.loaded()) {
      fit();
    } else {
      map.once('load', fit);
    }
  }, [effectiveCamps, effectiveDepots]);

  // Update Road Closure Overlay when roadsState changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getSource('roads-source')) return;

    const roadMap = {};
    roadsState.forEach((r) => {
      roadMap[r.road_id] = r;
    });

    const updatedFeatures = roadsGeojson.features.map((f) => {
      const rid = f.properties.road_id;
      const rInfo = roadMap[rid];

      let overlayType = 'unknown';
      if (rInfo) {
        const st = (rInfo.status || 'unknown').toLowerCase();
        const band = (rInfo.band || 'uncertain').toLowerCase();

        if ((st === 'blocked' || st === 'flooded') && band === 'confirmed') {
          overlayType = 'confirmed_closed';
        } else if ((st === 'blocked' || st === 'flooded') && band === 'unconfirmed') {
          overlayType = 'unconfirmed_closure';
        } else if (st === 'open' || st === 'passable') {
          overlayType = 'passable';
        } else {
          overlayType = 'unknown';
        }
      }

      return {
        ...f,
        properties: {
          ...f.properties,
          overlay_type: overlayType,
        },
      };
    });

    map.getSource('roads-source').setData({
      ...roadsGeojson,
      features: updatedFeatures,
    });
  }, [roadsState]);

  // Update Active Route Line when activeRoutePath changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getSource('route-source')) return;

    if (activeRoutePath && activeRoutePath.coordinates) {
      map.getSource('route-source').setData({
        type: 'Feature',
        geometry: activeRoutePath,
        properties: {},
      });
    } else {
      map.getSource('route-source').setData({
        type: 'FeatureCollection',
        features: [],
      });
    }
  }, [activeRoutePath]);

  // Update HTML Markers (Camps, Depots, Vehicles, Tasks, Volunteers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // Tier styling configuration matching overview.html
    const tierConfig = {
      override: { pinColor: '#C62828', tagBg: '#C62828', tagBorder: '#C62828', tagText: '#FFFFFF', glyph: '!' },
      high:     { pinColor: '#EF6C00', tagBg: '#FFFFFF', tagBorder: '#EF6C00', tagText: '#EF6C00', glyph: '?' },
      medium:   { pinColor: '#3F6FD1', tagBg: '#FFFFFF', tagBorder: '#3F6FD1', tagText: '#1E1B16', glyph: '✓' },
      low:      { pinColor: '#6B7C74', tagBg: '#FFFFFF', tagBorder: '#6B7C74', tagText: '#1E1B16', glyph: '✓' },
    };

    // 1. Camps Markers (Teardrop Pins with Labels & Pulsing Aura for Silent/Uncertain)
    effectiveCamps.forEach((c) => {
      if (!c.location || typeof c.location.lng !== 'number' || typeof c.location.lat !== 'number') return;
      const el = document.createElement('div');
      const isSelected = selectedCampId === c.camp_id;
      const tier = (c.priority?.tier || 'low').toLowerCase();
      const cfg = tierConfig[tier] || tierConfig.low;
      const isSilentOrUncertain = Boolean(c.silent || c.status === 'uncertain' || (c.confidence !== undefined && c.confidence < 0.4));

      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = isSelected ? '40' : (tier === 'override' ? '30' : (isSilentOrUncertain ? '25' : '10'));

      // Pulsing violet animation ring for silent/uncertain camp (e.g. Camp B)
      const pulseRingHtml = isSilentOrUncertain ? `
        <div class="absolute -top-1 w-14 h-14 rounded-full border-2 border-dashed border-[#6B4FBB] animate-ping opacity-75 pointer-events-none"></div>
        <div class="absolute top-0 w-12 h-12 rounded-full border border-[#6B4FBB] opacity-60 pointer-events-none"></div>
      ` : '';

      const glyphHtml = cfg.glyph === '!' ? `
        <path d="M 16,10 L 16,15 M 16,18.5 L 16,20" stroke="${cfg.pinColor}" stroke-width="2.5" stroke-linecap="round"/>
      ` : (cfg.glyph === '?' || isSilentOrUncertain) ? `
        <text x="12" y="19" fill="${cfg.pinColor}" font-family="Inter, sans-serif" font-size="13" font-weight="800">?</text>
      ` : `
        <path d="M 11.5,14.5 L 14.5,17 L 20.5,11" fill="none" stroke="${cfg.pinColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      `;

      el.innerHTML = `
        ${pulseRingHtml}
        <!-- Label tag above pin -->
        <div class="px-2 py-0.5 rounded text-[11px] font-bold shadow-sm whitespace-nowrap mb-1 transition-transform group-hover:scale-105"
             style="background-color: ${cfg.tagBg}; color: ${cfg.tagText}; border: 1.2px solid ${cfg.tagBorder};">
          ${c.name || c.camp_id}${isSelected ? ' [Selected]' : ''}
          ${isSilentOrUncertain ? ' <span class="text-[9px] uppercase px-1 py-0.5 rounded bg-[#6B4FBB] text-white ml-0.5">Uncertain</span>' : ''}
        </div>

        <!-- Teardrop pin icon -->
        <div class="relative transition-transform duration-150 ${isSelected ? 'scale-125 filter drop-shadow-[0_0_8px_rgba(16,45,105,0.5)]' : 'group-hover:scale-110'}">
          <svg width="32" height="42" viewBox="0 0 32 42" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M 16,0 C 7.16,0 0,7.16 0,16 C 0,28 16,42 16,42 C 16,42 32,28 32,16 C 32,7.16 24.84,0 16,0 Z"
                  fill="${cfg.pinColor}" stroke="#FFFFFF" stroke-width="2"/>
            <circle cx="16" cy="15" fill="#FFFFFF" r="8"/>
            ${glyphHtml}
          </svg>
        </div>
      `;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelectCamp) onSelectCamp(c);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([c.location.lng, c.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 2. Depots Markers
    effectiveDepots.forEach((d) => {
      if (!d.location || typeof d.location.lng !== 'number' || typeof d.location.lat !== 'number') return;
      const el = document.createElement('div');
      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = '15';
      el.innerHTML = `
        <div class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white text-[#1E1B16] border border-[#E3DACB] shadow-sm mb-1 group-hover:scale-105">
          ${d.name || d.depot_id}
        </div>
        <div class="w-6 h-6 rounded bg-[#3F474A] border-2 border-white shadow-sm flex items-center justify-center text-xs text-white">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M4 21V9l8-6 8 6v12h-6v-7h-4v7H4z"/>
          </svg>
        </div>
      `;
      el.title = `${d.name || d.depot_id}`;

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([d.location.lng, d.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 3. Vehicles Markers
    vehiclesData.forEach((v) => {
      if (!v.current_location) return;
      const el = document.createElement('div');
      el.className = 'flex items-center justify-center w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] shadow border border-white';
      el.innerHTML = '🚚';
      el.title = `${v.name} (${v.status})`;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([v.current_location.lng, v.current_location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 4. Tasks (Flag pins on camp location)
    tasks.forEach((t) => {
      if (!t.camp_location || t.status === 'completed') return;
      const el = document.createElement('div');
      el.className = 'w-4 h-4 text-xs';
      el.innerHTML = '🚩';
      el.title = `Task: ${t.kind} (${t.status})`;

      const marker = new maplibregl.Marker({ element: el, offset: [10, -10] })
        .setLngLat([t.camp_location.lng, t.camp_location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 5. Volunteers
    const volEvents = events.filter((e) => e.type === 'volunteer_location');
    const latestVol = {};
    volEvents.forEach((ev) => {
      const vid = ev.author_id || ev.subject;
      if (!vid) return;
      if (!latestVol[vid] || (ev.seq && ev.seq > (latestVol[vid].seq || 0))) {
        latestVol[vid] = ev;
      }
    });

    const activeVols = Object.values(latestVol);
    const volsToRender = activeVols.length > 0 ? activeVols : [
      { id: 'vol-01', name: 'Volunteer 01', location: { lng: 74.88, lat: 12.94 } },
      { id: 'vol-02', name: 'Volunteer 02', location: { lng: 74.92, lat: 12.93 } },
      { id: 'vol-03', name: 'Volunteer 03', location: { lng: 74.87, lat: 12.87 } },
    ];

    volsToRender.forEach((ev) => {
      if (!ev.location || typeof ev.location.lat !== 'number' || typeof ev.location.lng !== 'number') return;
      const ageStr = ev.server_time ? ageText(ev.server_time) : '2 min ago';
      const el = document.createElement('div');
      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = '20';
      el.innerHTML = `
        <div class="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-white text-[#102D69] border border-[#E3DACB] shadow-sm mb-0.5">
          ${ev.name || ev.author_id || 'Volunteer'}
        </div>
        <div class="w-5 h-5 rounded-full bg-[#102D69] border-2 border-white shadow-sm flex items-center justify-center text-[10px] text-white">
          <svg class="w-3 h-3 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd"/>
          </svg>
        </div>
      `;
      el.title = `Volunteer: ${ev.name || ev.author_id} (${ageStr})`;

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([ev.location.lng, ev.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [effectiveCamps, effectiveDepots, tasks, events, selectedCampId, onSelectCamp]);

  return (
    <div className="relative w-full h-full min-h-[500px] rounded-2xl overflow-hidden bg-[#F4EFE6]">
      <div ref={mapContainerRef} className="w-full h-full" />
    </div>
  );
}
