/**
 * MapPanel Component.
 * MapLibre visualization showing camps, depots, roads, closures, active route, vehicles, and tasks.
 * Owner: Person C (Command).
 */

import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildMapStyle } from '../map/mapStyle.js';
import roadsGeojsonRaw from '../../../../scenario/roads.geojson?raw';
import vehiclesData from '../../../../scenario/vehicles.json';
import { ageText } from '../api/client.js';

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

    // 1. Camps Markers
    camps.forEach((c) => {
      if (!c.location) return;
      const el = document.createElement('div');
      const isSelected = selectedCampId === c.camp_id;

      let confColor = 'bg-rose-500';
      if (c.confidence >= 0.7) confColor = 'bg-emerald-500';
      else if (c.confidence >= 0.4) confColor = 'bg-amber-500';

      const ring = c.silent ? 'ring-4 ring-rose-500 animate-pulse' : '';
      const selectedRing = isSelected ? 'ring-4 ring-blue-400 scale-110' : '';

      el.className = `relative flex items-center justify-center w-8 h-8 rounded-full bg-slate-900 border-2 border-slate-100 shadow-md cursor-pointer transition-transform ${ring} ${selectedRing}`;
      el.innerHTML = `
        <span class="text-xs font-bold text-white">${c.name ? c.name.charAt(c.name.length - 1) : 'C'}</span>
        <span class="absolute -bottom-1 -right-1 w-3 h-3 rounded-full border-2 border-slate-900 ${confColor}"></span>
        ${c.silent ? '<span class="absolute -top-3 -right-2 bg-rose-600 text-white text-[9px] font-extrabold px-1 rounded">SILENT</span>' : ''}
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
      el.className = 'flex items-center justify-center w-7 h-7 rounded-md bg-blue-600 border-2 border-white shadow-md text-white font-bold text-xs';
      el.innerHTML = '🏢';
      el.title = `${d.name} (${d.depot_id})`;

      const marker = new maplibregl.Marker({ element: el })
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

    Object.values(latestVol).forEach((ev) => {
      if (!ev.location || typeof ev.location.lat !== 'number') return;
      const ageStr = ageText(ev.server_time || ev.device_time);
      const isStale = ageStr.includes('m') && parseInt(ageStr, 10) >= VOLUNTEER_STALE_MIN;
      if (isStale) return;

      const el = document.createElement('div');
      el.className = 'w-5 h-5 rounded-full bg-emerald-500 border-2 border-white shadow-sm flex items-center justify-center text-[10px] text-white font-bold';
      el.innerHTML = '👤';
      el.title = `Volunteer: ${ev.author_id} (${ageStr})`;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([ev.location.lng, ev.location.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [camps, depots, tasks, events, selectedCampId, onSelectCamp]);

  return (
    <div className="relative w-full h-full min-h-[500px] rounded-lg overflow-hidden border border-slate-700 shadow-inner bg-slate-950">
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Road Legend Overlay */}
      <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700 rounded-md p-2.5 text-xs text-slate-300 shadow backdrop-blur-sm pointer-events-auto">
        <span className="font-bold text-[10px] uppercase text-slate-400 block mb-1.5">Road Network &amp; Closures</span>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-1 bg-emerald-500 rounded"></span>
            <span>Passable</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-1 bg-rose-500 rounded"></span>
            <span>Confirmed closed</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-0.5 border-t-2 border-dashed border-amber-500"></span>
            <span>Unconfirmed closure</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-0.5 border-t-2 border-dashed border-slate-400"></span>
            <span>Unknown</span>
          </div>
        </div>
      </div>
    </div>
  );
}
