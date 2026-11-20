/**
 * MapLibre Map Style Builder.
 * Configures offline PMTiles basemap or dark fallback style.
 * Owner: Person C (Command).
 */

import { Protocol } from 'pmtiles';
import maplibregl from 'maplibre-gl';

let protocolRegistered = false;

export function registerPmtilesProtocol() {
  if (!protocolRegistered) {
    try {
      const protocol = new Protocol();
      maplibregl.addProtocol('pmtiles', protocol.tile);
      protocolRegistered = true;
    } catch (e) {
      console.warn('Could not register PMTiles protocol:', e);
    }
  }
}

export function buildMapStyle(pmtilesUrl = import.meta.env.VITE_PMTILES_URL || '/tiles/mangaluru.pmtiles') {
  if (pmtilesUrl && pmtilesUrl.trim()) {
    registerPmtilesProtocol();
    const resolvedUrl = typeof window !== 'undefined' && pmtilesUrl.startsWith('/')
      ? `${window.location.origin}${pmtilesUrl}`
      : pmtilesUrl;
    return {
      version: 8,
      sources: {
        basemap: {
          type: 'vector',
          url: `pmtiles://${resolvedUrl}`,
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (simulated demo)',
        },
      },
      layers: [
        {
          id: 'background',
          type: 'background',
          paint: {
            'background-color': '#F4EFE6', // Warm sandy cream land
          },
        },
        {
          id: 'landcover',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landcover',
          paint: {
            'fill-color': '#E2EFE5', // Soft pastel sage green
            'fill-opacity': 0.7,
          },
        },
        {
          id: 'park',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'park',
          paint: {
            'fill-color': '#DCF0E2',
            'fill-opacity': 0.6,
          },
        },
        {
          id: 'water',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'water',
          paint: {
            'fill-color': '#DCEBF7', // Soft coastal water pastel blue
          },
        },
        {
          id: 'waterway',
          type: 'line',
          source: 'basemap',
          'source-layer': 'waterway',
          paint: {
            'line-color': '#C2DCF0',
            'line-width': 1.5,
          },
        },
        {
          id: 'building',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'building',
          paint: {
            'fill-color': '#EAE3D6',
            'fill-opacity': 0.8,
          },
        },
        {
          id: 'transportation',
          type: 'line',
          source: 'basemap',
          'source-layer': 'transportation',
          paint: {
            'line-color': '#D8CFC0', // Subtle muted road line
            'line-width': 1.2,
          },
        },
        {
          id: 'boundary',
          type: 'line',
          source: 'basemap',
          'source-layer': 'boundary',
          paint: {
            'line-color': '#D1C7B7',
            'line-width': 1,
            'line-dasharray': [2, 2],
          },
        },
      ],
    };
  }

  // Plain warm light fallback style (matching TRANA design palette)
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': '#F4EFE6',
        },
      },
    ],
  };
}
