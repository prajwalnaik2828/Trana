// src/map/style.js
// Purpose: Minimal hand-written MapLibre vector style (v8) for local PMTiles basemap
// Owner: Person B

// DEMO ASSUMPTION (client UX only)
export const ATTRIBUTION_TEXT = '© OpenStreetMap contributors';

/**
 * Constructs a minimal MapLibre style JSON version 8.
 * Has NO glyphs and NO text layers to avoid needing an external font server (Decision N6).
 * Names and labels are rendered via HTML markers.
 *
 * @param {string} tileSourceUrl - e.g. 'pmtiles:///tiles/demo.pmtiles'
 * @returns {object} MapLibre style specification
 */
export function buildMapStyle(tileSourceUrl = 'pmtiles:///tiles/demo.pmtiles') {
  return {
    version: 8,
    name: 'TRANA Offline Light',
    sources: {
      openmaptiles: {
        type: 'vector',
        url: tileSourceUrl,
        attribution: ATTRIBUTION_TEXT,
      },
    },
    // No glyphs or sprite to ensure 100% offline self-containment
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': '#f8fafc', // Slate 50
        },
      },
      {
        id: 'earth',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'earth',
        paint: {
          'fill-color': '#f1f5f9', // Slate 100
        },
      },
      {
        id: 'landcover',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        paint: {
          'fill-color': '#e2e8f0', // Slate 200
          'fill-opacity': 0.6,
        },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        paint: {
          'fill-color': '#dcfce7', // Light green
          'fill-opacity': 0.5,
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': '#bae6fd', // Sky 200
        },
      },
      {
        id: 'buildings',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        paint: {
          'fill-color': '#cbd5e1', // Slate 300
          'fill-outline-color': '#94a3b8',
        },
      },
      {
        id: 'roads',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#94a3b8', // Slate 400
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            0.5,
            12,
            1.5,
            16,
            4,
          ],
        },
      },
    ],
  };
}
