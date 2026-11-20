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
            'background-color': '#0f172a',
          },
        },
        {
          id: 'water',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'water',
          paint: {
            'fill-color': '#1e293b',
          },
        },
        {
          id: 'roads',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          paint: {
            'line-color': '#334155',
            'line-width': 1,
          },
        },
      ],
    };
  }

  // Plain dark fallback style (no glyphs, minimal background)
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': '#0f172a',
        },
      },
    ],
  };
}
