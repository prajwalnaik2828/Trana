/**
 * MapPanel Component.
 * MapLibre visualization showing camps, depots, roads, vehicles, tasks, and volunteer locations.
 * Owner: Person C (Command).
 */

import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { buildMapStyle } from '../map/mapStyle.js';
import roadsGeojsonRaw from '../../../../scenario/roads.geojson?raw';
import vehiclesData from '../../../../scenario/vehicles.json';
import { ageText } from '../api/client.js';

// TODO(decision): Age comparison uses real minutes as fallback since scenario minute conversion is not known inside browser client.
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
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildMapStyle(),
      center: [74.86, 12.92],
      zoom: 11,
      attributionControl: true,
    });

    mapRef.current = map;

    map.on('load', () => {
      // Add Roads GeoJSON Source and Layer
      if (!map.getSource('roads-source')) {
        map.addSource('roads-source', {
          type: 'geojson',
          data: roadsGeojson,
        });

        map.addLayer({
          id: 'roads-line',
          type: 'line',
          source: 'roads-source',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-width': 4,
            'line-color': [
              'case',
              ['==', ['get', 'road_status'], 'blocked'],
              '#ef4444',
              ['==', ['get', 'road_status'], 'flooded'],
              '#f59e0b',
              ['==', ['get', 'road_status'], 'passable'],
              '#10b981',
              '#64748b', // unknown
            ],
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

  // Update Road colors when roadsState changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getSource('roads-source')) return;

    // Build map of road_id -> status
    const statusMap = {};
    roadsState.forEach((r) => {
      statusMap[r.road_id] = r.status;
    });

    const updatedFeatures = roadsGeojson.features.map((f) => {
      const rid = f.properties.road_id;
      const status = statusMap[rid] || 'unknown';
      return {
        ...f,
        properties: {
          ...f.properties,
          road_status: status,
        },
      };
    });

    map.getSource('roads-source').setData({
      ...roadsGeojson,
      features: updatedFeatures,
    });
  }, [roadsState]);

  // Update HTML Markers (Camps, Depots, Vehicles, Tasks, Volunteers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // 1. Camps Markers
    camps.forEach((c) => {
      if (!c.location) return;
      const isSelected = c.camp_id === selectedCampId;
      const el = document.createElement('div');
      el.className = 'cursor-pointer group flex flex-col items-center';

      let bg = 'bg-emerald-500';
      let border = 'border-emerald-200';
      if (c.status === 'unconfirmed') {
        bg = 'bg-amber-500';
        border = 'border-amber-200';
      } else if (c.status === 'uncertain') {
        bg = 'bg-rose-500';
        border = 'border-rose-200';
      }

      const ring = c.silent ? 'ring-4 ring-rose-500 animate-pulse' : '';
      const selectedBorder = isSelected ? 'border-4 border-white scale-110 shadow-lg' : 'border-2';

      el.innerHTML = `
        <div class="relative">
          <div class="w-7 h-7 rounded-full ${bg} ${border} ${selectedBorder} ${ring} flex items-center justify-center text-white text-xs font-bold shadow">
            ⛺
          </div>
          ${c.silent ? '<span class="absolute -top-3 -right-2 bg-rose-600 text-white text-[9px] font-extrabold px-1 rounded">SILENT</span>' : ''}
        </div>
        <div class="mt-1 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-medium border border-slate-700 whitespace-nowrap shadow">
          ${c.name || c.camp_id} (${c.status || 'unknown'})
        </div>
      `;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onSelectCamp) onSelectCamp(c);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([c.location.lng, c.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 2. Depots Markers
    depots.forEach((d) => {
      if (!d.location) return;
      const el = document.createElement('div');
      el.className = 'flex flex-col items-center pointer-events-none';
      el.innerHTML = `
        <div class="w-7 h-7 rotate-45 bg-blue-600 border-2 border-blue-200 flex items-center justify-center text-white shadow-md">
          <span class="-rotate-45 text-xs font-bold">🏢</span>
        </div>
        <div class="mt-1 px-1.5 py-0.5 rounded bg-slate-900/90 text-blue-200 text-[10px] font-semibold border border-blue-900 whitespace-nowrap">
          ${d.name || d.depot_id}
        </div>
      `;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([d.location.lng, d.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 3. Vehicles (Informational, placed at home depot)
    vehiclesData.forEach((v, idx) => {
      const homeDepot = depots.find((d) => d.depot_id === v.home_depot);
      if (!homeDepot || !homeDepot.location) return;

      const offset = (idx + 1) * 0.003; // slight offset so vehicles don't overlap depot center
      const el = document.createElement('div');
      el.className = 'flex flex-col items-center pointer-events-none opacity-85';
      el.innerHTML = `
        <div class="px-1.5 py-0.5 rounded bg-slate-800 text-[9px] font-mono border border-slate-600 text-slate-300 flex items-center gap-1 shadow">
          <span>${v.kind === 'boat' ? '🚤' : '🚚'}</span>
          <span>${v.name}</span>
          <span class="text-[8px] text-amber-400 font-bold">(informational)</span>
        </div>
      `;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([homeDepot.location.lng + offset, homeDepot.location.lat - offset])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 4. Open Verification Tasks
    tasks.forEach((t) => {
      const camp = camps.find((c) => c.camp_id === t.camp_id);
      if (!camp || !camp.location) return;

      const el = document.createElement('div');
      el.className = 'flex flex-col items-center pointer-events-none -mt-8';
      el.innerHTML = `
        <div class="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px] border border-amber-300 shadow-md animate-bounce">
          Task: ${t.status || 'open'}
        </div>
      `;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([camp.location.lng, camp.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });

    // 5. Volunteer Locations (Decision 26: latest location event per user)
    const latestVolLocs = {};
    events.forEach((ev) => {
      if (ev.type === 'volunteer_location' && ev.author_id && ev.location) {
        const existing = latestVolLocs[ev.author_id];
        if (!existing || new Date(ev.server_time || ev.device_time) > new Date(existing.server_time || existing.device_time)) {
          latestVolLocs[ev.author_id] = ev;
        }
      }
    });

    Object.values(latestVolLocs).forEach((vEv) => {
      const loc = vEv.location;
      if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;

      const timeStr = vEv.server_time || vEv.device_time;
      const isStale = timeStr ? (Date.now() - new Date(timeStr).getTime()) > (VOLUNTEER_STALE_MIN * 60 * 1000) : true;

      const el = document.createElement('div');
      el.className = 'flex flex-col items-center pointer-events-none';
      const color = isStale ? 'bg-slate-500 text-slate-200' : 'bg-sky-500 text-white';

      el.innerHTML = `
        <div class="w-5 h-5 rounded-full ${color} border border-white flex items-center justify-center text-[10px] font-bold shadow">
          👤
        </div>
        <div class="mt-0.5 px-1 rounded bg-slate-900/90 text-[9px] border border-slate-700 whitespace-nowrap ${isStale ? 'text-slate-400' : 'text-sky-300'}">
          ${vEv.author_id} ${isStale ? '(stale)' : `(${ageText(timeStr)})`}
        </div>
      `;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([loc.lng, loc.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [camps, depots, tasks, events, selectedCampId, onSelectCamp]);

  return (
    <div className="relative w-full h-full min-h-[500px] rounded-lg overflow-hidden border border-slate-700 shadow-inner bg-slate-950">
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Road Legend Overlay */}
      <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700 rounded-md p-2 text-xs text-slate-300 shadow backdrop-blur-sm pointer-events-auto">
        <span className="font-bold text-[10px] uppercase text-slate-400 block mb-1">Road Network Status</span>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1 bg-emerald-500 rounded"></span>
            <span>Passable</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1 bg-amber-500 rounded"></span>
            <span>Flooded</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1 bg-rose-500 rounded"></span>
            <span>Blocked</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-1 bg-slate-500 rounded"></span>
            <span>Unknown</span>
          </div>
        </div>
      </div>
    </div>
  );
}
