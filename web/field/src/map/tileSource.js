// src/map/tileSource.js
// Purpose: PMTiles source adapter with Cache Storage persistence and zero-network offline tile serving
// Owner: Person B

import { Protocol, PMTiles } from 'pmtiles';

// Constants
export const TILE_URL = '/tiles/demo.pmtiles';
export const TILE_CACHE_NAME = 'trana-tiles';
// DEMO ASSUMPTION (client UX only)
export const MAX_TILE_FILE_MB = 30;

let globalProtocol = null;
let registeredWithMaplibre = false;
let inMemoryTileBuffer = null;

/**
 * Pure range-slice helper function that slices an ArrayBuffer safely.
 * Returns an ArrayBuffer.
 *
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {number} offset
 * @param {number} length
 * @returns {ArrayBuffer}
 */
export function sliceArrayBuffer(buffer, offset, length) {
  if (!buffer) return new ArrayBuffer(0);

  const rawBuffer = buffer instanceof Uint8Array ? buffer.buffer : buffer;
  const byteLength = rawBuffer.byteLength;

  if (typeof byteLength !== 'number' || byteLength === 0) {
    return new ArrayBuffer(0);
  }

  const start = Math.max(0, offset);
  if (start >= byteLength) {
    return new ArrayBuffer(0);
  }

  const safeLength = Math.max(0, length);
  const end = Math.min(byteLength, start + safeLength);

  if (start >= end) {
    return new ArrayBuffer(0);
  }

  return rawBuffer.slice(start, end);
}

/**
 * Custom PMTiles Source implementing getKey() and getBytes() from an in-memory ArrayBuffer.
 */
export class CachedFileSource {
  constructor(key, arrayBuffer) {
    this.key = key;
    this.buffer = arrayBuffer;
  }

  getKey() {
    return this.key;
  }

  async getBytes(offset, length) {
    const data = sliceArrayBuffer(this.buffer, offset, length);
    return { data };
  }
}

/**
 * Returns or creates the singleton PMTiles protocol instance and registers it with MapLibre.
 */
export function initPMTilesProtocol(maplibregl) {
  if (!globalProtocol) {
    globalProtocol = new Protocol();
  }
  if (!registeredWithMaplibre && maplibregl && typeof maplibregl.addProtocol === 'function') {
    maplibregl.addProtocol('pmtiles', globalProtocol.tile);
    registeredWithMaplibre = true;
  }
  return globalProtocol;
}

/**
 * Checks whether the demo tile file is currently saved in Cache Storage.
 *
 * @returns {Promise<{ isSaved: boolean, sizeMb: number|null }>}
 */
export async function getTileCacheStatus() {
  if (typeof window === 'undefined' || !window.caches) {
    return { isSaved: false, sizeMb: null };
  }

  try {
    const cache = await window.caches.open(TILE_CACHE_NAME);
    const cachedResponse = await cache.match(TILE_URL);
    if (cachedResponse) {
      const blob = await cachedResponse.clone().blob();
      const sizeMb = Math.round((blob.size / (1024 * 1024)) * 10) / 10;
      return { isSaved: true, sizeMb };
    }
  } catch {
    // Cache error
  }

  return { isSaved: false, sizeMb: null };
}

/**
 * Loads the PMTiles instance from Cache Storage into the protocol.
 * If cached, adds CachedFileSource so all tile reads are 100% offline.
 *
 * @param {object} maplibregl
 * @returns {Promise<boolean>} - true if cached source was registered
 */
export async function setupOfflineTileSource(maplibregl) {
  const protocol = initPMTilesProtocol(maplibregl);

  // If already loaded in memory, register immediately
  if (inMemoryTileBuffer) {
    const source = new CachedFileSource('pmtiles:///tiles/demo.pmtiles', inMemoryTileBuffer);
    const pmt = new PMTiles(source);
    protocol.add(pmt);
    return true;
  }

  if (typeof window === 'undefined' || !window.caches) {
    return false;
  }

  try {
    const cache = await window.caches.open(TILE_CACHE_NAME);
    const cachedResponse = await cache.match(TILE_URL);
    if (cachedResponse) {
      const arrayBuffer = await cachedResponse.arrayBuffer();
      inMemoryTileBuffer = arrayBuffer;
      const source = new CachedFileSource('pmtiles:///tiles/demo.pmtiles', arrayBuffer);
      const pmt = new PMTiles(source);
      protocol.add(pmt);
      return true;
    }
  } catch {
    // Fall back to standard network
  }

  return false;
}

/**
 * Deliberately downloads the tile file once and saves it into Cache Storage.
 * Refuses if larger than MAX_TILE_FILE_MB.
 *
 * @returns {Promise<number>} - size in MB
 */
export async function saveMapForOffline() {
  if (typeof window === 'undefined' || !window.caches) {
    throw new Error('cache_unavailable');
  }

  const response = await fetch(TILE_URL);
  if (!response.ok) {
    throw new Error('tile_not_found');
  }

  const blob = await response.blob();
  const maxBytes = MAX_TILE_FILE_MB * 1024 * 1024;
  if (blob.size > maxBytes) {
    throw new Error('tile_too_large');
  }

  const arrayBuffer = await blob.arrayBuffer();
  inMemoryTileBuffer = arrayBuffer;

  const cache = await window.caches.open(TILE_CACHE_NAME);
  // Store a fresh synthetic Response in Cache Storage
  const responseToCache = new Response(blob, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(blob.size),
    },
  });
  await cache.put(TILE_URL, responseToCache);

  if (globalProtocol) {
    const source = new CachedFileSource('pmtiles:///tiles/demo.pmtiles', arrayBuffer);
    const pmt = new PMTiles(source);
    globalProtocol.add(pmt);
  }

  return Math.round((blob.size / (1024 * 1024)) * 10) / 10;
}
