/**
 * useCamps hook.
 * Loads camps, depots, and roads together (unified state loading).
 * Refetches on state_changed event (debounced) and periodically via fallback poll.
 * Owner: Person C (Command).
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { getCamps, getDepots, getRoads } from '../api/client.js';

export const REFETCH_DEBOUNCE_MS = 500;
export const POLL_FALLBACK_MS = 15000;

export function useCamps(triggerRefetchSignal = 0) {
  const [camps, setCamps] = useState([]);
  const [depots, setDepots] = useState([]);
  const [roads, setRoads] = useState([]);
  const [asOf, setAsOf] = useState(null);
  const [stateVersion, setStateVersion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const debounceTimerRef = useRef(null);

  const fetchState = useCallback(async () => {
    try {
      const [campsRes, depotsRes, roadsRes] = await Promise.all([
        getCamps(),
        getDepots(),
        getRoads(),
      ]);

      setCamps(campsRes.camps || []);
      setDepots(depotsRes.depots || []);
      setRoads(roadsRes.roads || []);
      setAsOf(campsRes.as_of || depotsRes.as_of || new Date().toISOString());
      setStateVersion(campsRes.state_version || depotsRes.state_version || null);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  const triggerDebouncedFetch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      fetchState();
    }, REFETCH_DEBOUNCE_MS);
  }, [fetchState]);

  // Initial fetch and triggerRefetchSignal changes
  useEffect(() => {
    triggerDebouncedFetch();
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [triggerRefetchSignal, triggerDebouncedFetch]);

  // Fallback poll
  useEffect(() => {
    const timer = setInterval(() => {
      fetchState();
    }, POLL_FALLBACK_MS);
    return () => clearInterval(timer);
  }, [fetchState]);

  return {
    camps,
    depots,
    roads,
    asOf,
    stateVersion,
    loading,
    error,
    refetch: triggerDebouncedFetch,
  };
}
