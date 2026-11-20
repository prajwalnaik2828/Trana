// src/lib/gps.js
// Purpose: Continuous GPS observation and staleness checks without blocking event generation
// Owner: Person B

// DEMO ASSUMPTION (client UX only)
export const GPS_TIMEOUT_MS = 8000;
// DEMO ASSUMPTION (client UX only)
export const LOCATION_USABLE_MS = 120000;

let lastFix = null;
let currentGpsState = 'unknown'; // 'unknown' | 'ok' | 'denied' | 'unavailable'
let watchId = null;
const listeners = new Set();

function notifyListeners() {
  for (const listener of listeners) {
    listener({ gpsState: currentGpsState, fix: getUsableFix() });
  }
}

/**
 * Returns the latest GPS fix if fresh (<= LOCATION_USABLE_MS), otherwise null.
 * Shape: { lat, lng, accuracy_m, timestamp }
 */
export function getUsableFix() {
  if (!lastFix) return null;
  const age = Date.now() - lastFix.timestamp;
  if (age <= LOCATION_USABLE_MS) {
    return {
      lat: lastFix.lat,
      lng: lastFix.lng,
      accuracy_m: lastFix.accuracy_m,
    };
  }
  return null;
}

export function getGpsState() {
  return currentGpsState;
}

/**
 * Start listening to GPS coordinates via watchPosition.
 */
export function startGps() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    currentGpsState = 'unavailable';
    notifyListeners();
    return;
  }

  if (watchId !== null) return;

  watchId = navigator.geolocation.watchPosition(
    (position) => {
      lastFix = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy_m: position.coords.accuracy,
        timestamp: Date.now(),
      };
      currentGpsState = 'ok';
      notifyListeners();
    },
    (err) => {
      if (err.code === 1) { // PERMISSION_DENIED
        currentGpsState = 'denied';
      } else {
        currentGpsState = 'unavailable';
      }
      notifyListeners();
    },
    {
      enableHighAccuracy: true,
      timeout: GPS_TIMEOUT_MS,
      maximumAge: 10000,
    }
  );
}

/**
 * Stop watching GPS.
 */
export function stopGps() {
  if (typeof navigator !== 'undefined' && navigator.geolocation && watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
}

/**
 * Subscribe to GPS state changes.
 */
export function subscribeGps(callback) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
