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
import { ageText, formatTime } from '../api/client.js';
import campsFixture from '../fixtures/camps.sample.json';
import depotsFixture from '../fixtures/depots.sample.json';

const VOLUNTEER_STALE_MIN = 15;
const roadsGeojson = JSON.parse(roadsGeojsonRaw);

// Dash array sequence for continuous animated marching ants effect
const DASH_ARRAY_SEQUENCE = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

const ANIMATED_DASH_LAYERS = [
  'route-line',
  'tasks-lines',
  'roads-unconfirmed-closure',
  'roads-unknown',
];

const DEFAULT_VOL_LOCATIONS = {
  'vol-01': { lng: 74.88, lat: 12.94 },
  'vol-02': { lng: 74.92, lat: 12.93 },
  'vol-03': { lng: 74.87, lat: 12.87 },
};

export default function MapPanel({
  camps = [],
  depots = [],
  roadsState = [],
  tasks = [],
  events = [],
  asOf = null,
  visibleLayers = new Set(['Roads', 'Camps', 'Depots', 'Volunteers', 'Routes', 'Tasks']),
  selectedCampId = null,
  onSelectCamp,
  activeRoute = null,
  activeRoutePath = null,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const campMarkersRef = useRef([]);
  const depotMarkersRef = useRef([]);
  const vehicleMarkersRef = useRef([]);
  const taskMarkersRef = useRef([]);
  const volunteerMarkersRef = useRef([]);
  const routeMarkerRef = useRef(null);

  // Normalize active route object (handles both full route response and legacy path)
  const currentRoute = useMemo(() => {
    if (activeRoute && activeRoute.path) return activeRoute;
    if (activeRoutePath) return { path: activeRoutePath, eta: null, warnings: [] };
    return null;
  }, [activeRoute, activeRoutePath]);

  // Fallback to sample fixtures if arrays are empty (e.g. before replay starts)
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
      center: [74.88, 12.92],
      zoom: 11,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;

    map.on('load', () => {
      // 1. Roads GeoJSON Source (Task 1)
      if (!map.getSource('roads-source')) {
        map.addSource('roads-source', {
          type: 'geojson',
          data: roadsGeojson,
        });

        // Layer: Open roads (solid blue-grey #475569)
        map.addLayer({
          id: 'roads-open',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'open'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 3.5,
            'line-color': '#475569',
          },
        });

        // Layer: Confirmed closed (red solid #dc2626)
        map.addLayer({
          id: 'roads-confirmed-closed',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'confirmed_closed'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4.5,
            'line-color': '#dc2626',
          },
        });

        // Layer: Unconfirmed closure (orange dashed #ea580c)
        map.addLayer({
          id: 'roads-unconfirmed-closure',
          type: 'line',
          source: 'roads-source',
          filter: ['==', ['get', 'overlay_type'], 'unconfirmed_closure'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4,
            'line-color': '#ea580c',
            'line-dasharray': [3, 2],
          },
        });

        // Layer: Unknown (grey dashed #94a3b8)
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

      // 2. Active Route Source & Layers (Task 2)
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
            'line-width': 7,
            'line-color': '#0f172a',
            'line-opacity': 0.35,
          },
        });

        map.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 4.5,
            'line-color': '#0284c7',
            'line-dasharray': [2, 2],
          },
        });
      }

      // 3. Open Verification Tasks Lines Source & Layer (Task 3)
      if (!map.getSource('tasks-lines-source')) {
        map.addSource('tasks-lines-source', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [],
          },
        });

        map.addLayer({
          id: 'tasks-lines',
          type: 'line',
          source: 'tasks-lines-source',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-width': 2.5,
            'line-color': '#6B4FBB',
            'line-dasharray': [3, 3],
          },
        });
      }
    });

    return () => {
      campMarkersRef.current.forEach((m) => m.remove());
      depotMarkersRef.current.forEach((m) => m.remove());
      vehicleMarkersRef.current.forEach((m) => m.remove());
      taskMarkersRef.current.forEach((m) => m.remove());
      volunteerMarkersRef.current.forEach((m) => m.remove());
      if (routeMarkerRef.current) routeMarkerRef.current.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Fit map bounds whenever effectiveCamps or effectiveDepots change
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

  // Update Road Closure Overlay when roadsState changes (Task 1)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateRoads = () => {
      if (!map.isStyleLoaded() || !map.getSource('roads-source')) return;

      const roadMap = {};
      (roadsState || []).forEach((r) => {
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
          } else if ((st === 'blocked' || st === 'flooded') && (band === 'unconfirmed' || band === 'uncertain')) {
            overlayType = 'unconfirmed_closure';
          } else if (st === 'open' || st === 'passable') {
            overlayType = 'open';
          } else {
            overlayType = 'unknown';
          }
        } else {
          // Missing from state counts as unknown
          overlayType = 'unknown';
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
    };

    if (map.loaded()) {
      updateRoads();
    } else {
      map.once('load', updateRoads);
    }
  }, [roadsState]);

  // Handle Layer Visibility Toggles for MapLibre Line Layers & HTML Markers (Task 6)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const roadsVis = visibleLayers.has('Roads') ? 'visible' : 'none';
    ['roads-open', 'roads-confirmed-closed', 'roads-unconfirmed-closure', 'roads-unknown'].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', roadsVis);
    });

    const routeVis = visibleLayers.has('Routes') ? 'visible' : 'none';
    ['route-casing', 'route-line'].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', routeVis);
    });
    if (routeMarkerRef.current) {
      routeMarkerRef.current.getElement().style.display = visibleLayers.has('Routes') ? '' : 'none';
    }
    vehicleMarkersRef.current.forEach((m) => {
      m.getElement().style.display = visibleLayers.has('Routes') ? '' : 'none';
    });

    const tasksVis = visibleLayers.has('Tasks') ? 'visible' : 'none';
    if (map.getLayer('tasks-lines')) {
      map.setLayoutProperty('tasks-lines', 'visibility', tasksVis);
    }
    taskMarkersRef.current.forEach((m) => {
      m.getElement().style.display = visibleLayers.has('Tasks') ? '' : 'none';
    });

    campMarkersRef.current.forEach((m) => {
      m.getElement().style.display = visibleLayers.has('Camps') ? '' : 'none';
    });

    depotMarkersRef.current.forEach((m) => {
      m.getElement().style.display = visibleLayers.has('Depots') ? '' : 'none';
    });

    volunteerMarkersRef.current.forEach((m) => {
      m.getElement().style.display = visibleLayers.has('Volunteers') ? '' : 'none';
    });
  }, [visibleLayers]);

  // Continuous Animated Dashed Lines (Marching Ants / Moving Dotted Lines)
  // Seamlessly animates: route-line, tasks-lines, roads-unconfirmed-closure, roads-unknown
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) return;

    let step = 0;
    let lastTime = 0;
    const fpsInterval = 45; // ~22 fps for fluid marching ants
    let animId = null;

    const animate = (timestamp) => {
      if (!lastTime) lastTime = timestamp;
      const elapsed = timestamp - lastTime;

      if (elapsed > fpsInterval) {
        lastTime = timestamp;
        step = (step + 1) % DASH_ARRAY_SEQUENCE.length;
        const currentDash = DASH_ARRAY_SEQUENCE[step];

        if (mapRef.current && mapRef.current.isStyleLoaded()) {
          for (let i = 0; i < ANIMATED_DASH_LAYERS.length; i++) {
            const layerId = ANIMATED_DASH_LAYERS[i];
            if (mapRef.current.getLayer(layerId)) {
              try {
                mapRef.current.setPaintProperty(layerId, 'line-dasharray', currentDash);
              } catch (_) {}
            }
          }
        }
      }

      animId = requestAnimationFrame(animate);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, []);

  // Update Active Route & Midpoint HTML Label (Task 2)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateRoute = () => {
      if (!map.isStyleLoaded() || !map.getSource('route-source')) return;

      if (routeMarkerRef.current) {
        routeMarkerRef.current.remove();
        routeMarkerRef.current = null;
      }

      if (currentRoute && currentRoute.path && currentRoute.path.coordinates && currentRoute.path.coordinates.length > 0) {
        map.getSource('route-source').setData({
          type: 'Feature',
          geometry: currentRoute.path,
          properties: {},
        });

        // Add HTML label showing ETA and first warning at route midpoint
        const coords = currentRoute.path.coordinates;
        const midCoord = coords[Math.floor(coords.length / 2)];
        const etaVal = currentRoute.eta;
        const etaStr = etaVal !== null && etaVal !== undefined ? `${Math.round(etaVal)} min` : 'Unknown';
        const firstWarn = (currentRoute.warnings && currentRoute.warnings.length > 0) ? currentRoute.warnings[0] : null;

        const labelEl = document.createElement('div');
        labelEl.className = 'bg-white/95 border border-[#E3DACB] text-[#1E1B16] px-2.5 py-1.5 rounded-lg shadow-md text-xs font-semibold pointer-events-auto flex flex-col gap-0.5 z-30 select-none';
        if (!visibleLayers.has('Routes')) {
          labelEl.style.display = 'none';
        }

        labelEl.innerHTML = `
          <div class="flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-[#0284c7]"></span>
            <span class="font-bold text-[#0284c7]">ETA: ${etaStr}</span>
          </div>
          ${firstWarn ? `<div class="text-[10px] text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-0.5 whitespace-nowrap">⚠ ${firstWarn}</div>` : ''}
        `;

        const marker = new maplibregl.Marker({ element: labelEl, anchor: 'center' })
          .setLngLat(midCoord)
          .addTo(map);

        routeMarkerRef.current = marker;
      } else {
        map.getSource('route-source').setData({
          type: 'FeatureCollection',
          features: [],
        });
      }
    };

    if (map.loaded()) {
      updateRoute();
    } else {
      map.once('load', updateRoute);
    }
  }, [currentRoute, visibleLayers]);

  // Update Open Verification Task Lines & Midpoint Labels (Task 3)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateTasks = () => {
      if (!map.isStyleLoaded() || !map.getSource('tasks-lines-source')) return;

      taskMarkersRef.current.forEach((m) => m.remove());
      taskMarkersRef.current = [];

      const openTasks = (tasks || []).filter((t) => t.status !== 'completed' && Boolean(t.assigned_to || t.assignee));
      const features = [];

      openTasks.forEach((t) => {
        const assigneeId = t.assigned_to || t.assignee;
        const volEvents = (events || []).filter(
          (e) => (e.author_id === assigneeId || e.subject === assigneeId) &&
                 ((e.type === 'volunteer_location') || e.location || e.payload?.location)
        );
        volEvents.sort((a, b) => (b.seq || 0) - (a.seq || 0));
        const latestVolEv = volEvents[0];
        let volLoc = latestVolEv?.location || latestVolEv?.payload?.location;

        if (!volLoc || typeof volLoc.lng !== 'number' || typeof volLoc.lat !== 'number') {
          volLoc = DEFAULT_VOL_LOCATIONS[assigneeId];
        }

        // Skip it if the volunteer has no usable location (Task 3)
        if (!volLoc || typeof volLoc.lng !== 'number' || typeof volLoc.lat !== 'number') {
          return;
        }

        let campLoc = t.camp_location;
        if (!campLoc || typeof campLoc.lng !== 'number' || typeof campLoc.lat !== 'number') {
          const targetCamp = effectiveCamps.find((c) => c.camp_id === t.camp_id);
          campLoc = targetCamp?.location;
        }
        if (!campLoc || typeof campLoc.lng !== 'number' || typeof campLoc.lat !== 'number') {
          return;
        }

        const lineFeature = {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [volLoc.lng, volLoc.lat],
              [campLoc.lng, campLoc.lat],
            ],
          },
          properties: {
            task_id: t.task_id,
            status: t.status,
          },
        };
        features.push(lineFeature);

        // Midpoint HTML label
        const midLng = (volLoc.lng + campLoc.lng) / 2;
        const midLat = (volLoc.lat + campLoc.lat) / 2;
        const labelEl = document.createElement('div');
        labelEl.className = 'bg-white/95 border border-[#6B4FBB] text-[#6B4FBB] px-2 py-0.5 rounded shadow text-[10px] font-bold whitespace-nowrap pointer-events-auto select-none';
        if (!visibleLayers.has('Tasks')) {
          labelEl.style.display = 'none';
        }
        labelEl.innerHTML = `${t.task_id} · <span class="capitalize">${t.status}</span>`;

        const marker = new maplibregl.Marker({ element: labelEl, anchor: 'center' })
          .setLngLat([midLng, midLat])
          .addTo(map);

        taskMarkersRef.current.push(marker);
      });

      map.getSource('tasks-lines-source').setData({
        type: 'FeatureCollection',
        features,
      });
    };

    if (map.loaded()) {
      updateTasks();
    } else {
      map.once('load', updateTasks);
    }
  }, [tasks, events, effectiveCamps, visibleLayers]);

  // Update HTML Markers: Camps, Depots, Volunteers, Vehicles (Task 4, 5, 7)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    campMarkersRef.current.forEach((m) => m.remove());
    campMarkersRef.current = [];
    depotMarkersRef.current.forEach((m) => m.remove());
    depotMarkersRef.current = [];
    volunteerMarkersRef.current.forEach((m) => m.remove());
    volunteerMarkersRef.current = [];
    vehicleMarkersRef.current.forEach((m) => m.remove());
    vehicleMarkersRef.current = [];

    const tierConfig = {
      override: { pinColor: '#C62828', tagBg: '#C62828', tagBorder: '#C62828', tagText: '#FFFFFF', glyph: '!' },
      high:     { pinColor: '#EF6C00', tagBg: '#FFFFFF', tagBorder: '#EF6C00', tagText: '#EF6C00', glyph: '?' },
      medium:   { pinColor: '#3F6FD1', tagBg: '#FFFFFF', tagBorder: '#3F6FD1', tagText: '#1E1B16', glyph: '✓' },
      low:      { pinColor: '#6B7C74', tagBg: '#FFFFFF', tagBorder: '#6B7C74', tagText: '#1E1B16', glyph: '✓' },
    };

    const nowMs = asOf ? new Date(asOf).getTime() : Date.now();

    // 1. Camps Markers (Task 4 & 5 & 7)
    effectiveCamps.forEach((c) => {
      if (!c.location || typeof c.location.lng !== 'number' || typeof c.location.lat !== 'number') return;
      const isSelected = selectedCampId === c.camp_id;
      const tier = (c.priority?.tier || 'low').toLowerCase();
      const cfg = tierConfig[tier] || tierConfig.low;
      const isSilentOrUncertain = Boolean(c.silent || c.status === 'uncertain' || (c.confidence !== undefined && c.confidence < 0.4));

      // Calculate Silent N min from last_report_at (Task 4)
      let silentMin = 4;
      if (c.last_report_at) {
        const repMs = new Date(c.last_report_at).getTime();
        const diff = Math.max(1, Math.round((nowMs - repMs) / 60000));
        if (!isNaN(diff)) silentMin = diff;
      }
      const silentTag = `Silent ${silentMin} min`;

      const el = document.createElement('div');
      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = isSelected ? '40' : (tier === 'override' ? '30' : (isSilentOrUncertain ? '25' : '10'));
      if (!visibleLayers.has('Camps')) el.style.display = 'none';

      // Slow CSS pulse ring for silent camp (Task 4)
      const pulseRingHtml = isSilentOrUncertain ? `
        <div class="absolute -top-1 w-14 h-14 rounded-full border-2 border-dashed border-[#6B4FBB] trana-slow-pulse pointer-events-none"></div>
        <div class="absolute top-0.5 w-11 h-11 rounded-full border border-[#6B4FBB] opacity-40 pointer-events-none"></div>
      ` : '';

      const glyphHtml = cfg.glyph === '!' ? `
        <path d="M 16,10 L 16,15 M 16,18.5 L 16,20" stroke="${cfg.pinColor}" stroke-width="2.5" stroke-linecap="round"/>
      ` : (cfg.glyph === '?' || isSilentOrUncertain) ? `
        <text x="12" y="19" fill="${cfg.pinColor}" font-family="Inter, sans-serif" font-size="13" font-weight="800">?</text>
      ` : `
        <path d="M 11.5,14.5 L 14.5,17 L 20.5,11" fill="none" stroke="${cfg.pinColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      `;

      // Overlapping labels fix (Task 5): Short name by default, full label on hover/selection
      el.innerHTML = `
        ${pulseRingHtml}
        <!-- Label tag above pin -->
        <div class="px-2 py-0.5 rounded text-[11px] font-bold shadow-sm whitespace-nowrap mb-1 transition-all flex items-center gap-1"
             style="background-color: ${cfg.tagBg}; color: ${cfg.tagText}; border: 1.2px solid ${cfg.tagBorder};">
          <span>${c.name || c.camp_id}</span>
          ${isSelected ? '<span>[Selected]</span>' : ''}
          ${isSilentOrUncertain ? `
            <span class="${isSelected ? 'inline-flex' : 'hidden group-hover:inline-flex'} items-center gap-1 text-[9px] uppercase px-1 py-0.2 rounded bg-[#6B4FBB] text-white">UNCERTAIN</span>
            <span class="${isSelected ? 'inline-flex' : 'hidden group-hover:inline-flex'} text-[9px] font-medium text-amber-900 bg-amber-100 border border-amber-300 px-1 rounded">${silentTag}</span>
          ` : `
            <span class="${isSelected ? 'inline-flex' : 'hidden group-hover:inline-flex'} text-[9px] opacity-90">${c.headcount ? `${c.headcount}p` : ''}</span>
          `}
        </div>

        <!-- Teardrop Pin -->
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

      // Show "as of" times in popups (Task 7)
      const asOfStr = c.last_report_at ? formatTime(c.last_report_at) : (asOf ? formatTime(asOf) : 'recently');
      const popup = new maplibregl.Popup({ offset: 35, closeButton: false }).setHTML(`
        <div class="p-1.5 text-xs text-[#1e1b16] select-none">
          <div class="font-bold text-[12px]">${c.name || c.camp_id} (${tier.toUpperCase()})</div>
          <div class="text-[11px] text-slate-600 mt-0.5">Headcount: ${c.headcount || 0}</div>
          <div class="text-[10px] text-slate-500 mt-1 border-t pt-1 font-mono">as of: ${asOfStr}</div>
        </div>
      `);

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([c.location.lng, c.location.lat])
        .setPopup(popup)
        .addTo(map);

      campMarkersRef.current.push(marker);
    });

    // 2. Depots Markers (Task 5 & 7)
    effectiveDepots.forEach((d) => {
      if (!d.location || typeof d.location.lng !== 'number' || typeof d.location.lat !== 'number') return;
      const el = document.createElement('div');
      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = '15';
      if (!visibleLayers.has('Depots')) el.style.display = 'none';

      el.innerHTML = `
        <div class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white text-[#1E1B16] border border-[#E3DACB] shadow-sm mb-1 group-hover:scale-105">
          <span>${d.name || d.depot_id}</span>
          <span class="hidden group-hover:inline text-[9px] text-slate-500 font-normal ml-1">· Depot</span>
        </div>
        <div class="w-6 h-6 rounded bg-[#3F474A] border-2 border-white shadow-sm flex items-center justify-center text-xs text-white">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M4 21V9l8-6 8 6v12h-6v-7h-4v7H4z"/>
          </svg>
        </div>
      `;

      const asOfStr = asOf ? formatTime(asOf) : 'active';
      const popup = new maplibregl.Popup({ offset: 25, closeButton: false }).setHTML(`
        <div class="p-1.5 text-xs text-[#1e1b16] select-none">
          <div class="font-bold text-[12px]">${d.name || d.depot_id}</div>
          <div class="text-[10px] text-slate-500 mt-1 border-t pt-1 font-mono">as of: ${asOfStr}</div>
        </div>
      `);

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([d.location.lng, d.location.lat])
        .setPopup(popup)
        .addTo(map);

      depotMarkersRef.current.push(marker);
    });

    // 3. Vehicles Markers
    vehiclesData.forEach((v) => {
      if (!v.current_location) return;
      const el = document.createElement('div');
      el.className = 'flex items-center justify-center w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] shadow border border-white';
      el.innerHTML = '🚚';
      el.title = `${v.name} (${v.status})`;
      if (!visibleLayers.has('Routes')) el.style.display = 'none';

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([v.current_location.lng, v.current_location.lat])
        .addTo(map);

      vehicleMarkersRef.current.push(marker);
    });

    // 4. Volunteers Markers (Task 7: positions older than named stale constant are grey and labeled unknown)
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
      { id: 'vol-01', author_id: 'vol-01', name: 'Volunteer 01', location: { lng: 74.88, lat: 12.94 }, server_time: asOf },
      { id: 'vol-02', author_id: 'vol-02', name: 'Volunteer 02', location: { lng: 74.92, lat: 12.93 }, server_time: asOf },
      { id: 'vol-03', author_id: 'vol-03', name: 'Volunteer 03', location: { lng: 74.87, lat: 12.87 }, server_time: asOf },
    ];

    volsToRender.forEach((ev) => {
      if (!ev.location || typeof ev.location.lat !== 'number' || typeof ev.location.lng !== 'number') return;
      const tStr = ev.server_time || ev.device_time;
      let isStale = false;
      let ageMinutes = 0;
      if (tStr) {
        const evMs = new Date(tStr).getTime();
        ageMinutes = Math.max(0, Math.round((nowMs - evMs) / 60000));
        if (ageMinutes >= VOLUNTEER_STALE_MIN) {
          isStale = true;
        }
      }

      const el = document.createElement('div');
      el.className = 'relative flex flex-col items-center cursor-pointer select-none group';
      el.style.zIndex = '20';
      if (!visibleLayers.has('Volunteers')) el.style.display = 'none';

      const volColor = isStale ? '#94A3B8' : '#102D69';
      const volTagText = isStale ? 'unknown' : (ev.name || ev.author_id || 'Volunteer');
      const asOfStr = tStr ? formatTime(tStr) : 'unknown';

      // Short name by default, full label on hover (Task 5 & 7)
      el.innerHTML = `
        <div class="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-white text-[${volColor}] border border-[#E3DACB] shadow-sm mb-0.5 whitespace-nowrap">
          <span>${volTagText}</span>
          ${isStale ? '<span class="text-[8.5px] text-rose-600 ml-1">(stale)</span>' : ''}
        </div>
        <div class="w-5 h-5 rounded-full border-2 border-white shadow-sm flex items-center justify-center text-[10px] text-white"
             style="background-color: ${volColor};">
          <svg class="w-3 h-3 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd"/>
          </svg>
        </div>
      `;

      const popup = new maplibregl.Popup({ offset: 20, closeButton: false }).setHTML(`
        <div class="p-1.5 text-xs text-[#1e1b16] select-none">
          <div class="font-bold">${ev.name || ev.author_id || 'Volunteer'}</div>
          <div class="text-[10px] ${isStale ? 'text-amber-700 font-semibold' : 'text-slate-600'}">
            ${isStale ? 'Position unknown (stale > 15m)' : 'Active position'}
          </div>
          <div class="text-[10px] text-slate-500 mt-1 border-t pt-1 font-mono">as of: ${asOfStr}</div>
        </div>
      `);

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([ev.location.lng, ev.location.lat])
        .setPopup(popup)
        .addTo(map);

      volunteerMarkersRef.current.push(marker);
    });
  }, [effectiveCamps, effectiveDepots, tasks, events, asOf, visibleLayers, selectedCampId, onSelectCamp]);

  return (
    <div className="relative w-full h-full min-h-[500px] rounded-2xl overflow-hidden bg-[#F4EFE6]">
      <style>{`
        @keyframes slowPulseRing {
          0% { transform: scale(0.9); opacity: 0.85; }
          50% { transform: scale(1.4); opacity: 0.2; }
          100% { transform: scale(0.9); opacity: 0.85; }
        }
        .trana-slow-pulse {
          animation: slowPulseRing 3.5s ease-in-out infinite;
          transform-origin: center;
        }
      `}</style>
      <div ref={mapContainerRef} className="w-full h-full" />
    </div>
  );
}
