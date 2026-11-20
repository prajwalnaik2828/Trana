// src/hooks/useGeolocation.js
// Purpose: React hook for GPS position and state
// Owner: Person B

import { useState, useEffect } from 'react';
import { getGpsState, getUsableFix, subscribeGps, startGps } from '../lib/gps.js';

export function useGeolocation() {
  const [gpsData, setGpsData] = useState(() => ({
    gpsState: getGpsState(),
    fix: getUsableFix(),
  }));

  useEffect(() => {
    startGps();
    return subscribeGps((data) => setGpsData(data));
  }, []);

  return gpsData;
}
