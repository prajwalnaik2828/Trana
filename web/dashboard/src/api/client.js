/**
 * TRANA Dashboard API Client.
 * Handles REST calls, session management, fixtures, and error handling.
 * Owner: Person C (Command).
 */

import campsFixture from '../fixtures/camps.sample.json';
import depotsFixture from '../fixtures/depots.sample.json';
import roadsFixture from '../fixtures/roads.sample.json';
import eventsFixture from '../fixtures/events.sample.json';
import tasksFixture from '../fixtures/tasks.sample.json';
import planFixture from '../fixtures/plan.sample.json';
import insightsFixture from '../fixtures/insights.sample.json';

export const API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:8000').replace(/\/$/, '');
export const USE_FIXTURES =
  import.meta.env.VITE_USE_FIXTURES === 'true' ||
  import.meta.env.MODE === 'fixtures' ||
  (typeof window !== 'undefined' && window.localStorage?.getItem('trana.use_fixtures') === 'true');

export function enableFixtureMode() {
  if (typeof window !== 'undefined') {
    window.localStorage?.setItem('trana.use_fixtures', 'true');
    window.location.reload();
  }
}

export function disableFixtureMode() {
  if (typeof window !== 'undefined') {
    window.localStorage?.removeItem('trana.use_fixtures');
    window.location.reload();
  }
}
export const COORD_CODE = 'COORD-01';
export const SESSION_KEY = 'trana.dashboard.session';
export const DEVICE_ID = 'dashboard';

export class ApiError extends Error {
  constructor(status, error, message, details = {}) {
    super(message || error || `HTTP Error ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.error = error;
    this.message = message || error || `HTTP Error ${status}`;
    this.details = details;
  }
}

/**
 * Format ISO-8601 UTC timestamp to human-readable local time string.
 */
export function formatTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * Return relative age text (e.g. "12 s ago", "2 m ago").
 */
export function ageText(iso) {
  if (!iso) return 'unknown';
  try {
    const d = new Date(iso);
    const ms = d.getTime();
    if (isNaN(ms)) return 'unknown';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return `${diffSec} s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} m ago`;
    const diffHour = Math.floor(diffMin / 60);
    return `${diffHour} h ago`;
  } catch {
    return 'unknown';
  }
}

/**
 * Ensure dashboard is joined as coordinator and returns the session object.
 */
export async function ensureJoined() {
  if (USE_FIXTURES) {
    return {
      user_id: 'coord-01',
      role: 'coordinator',
      display_name: 'Coordinator (Fixture)',
    };
  }

  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user_id && parsed.role) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Failed reading session from localStorage:', err);
  }

  try {
    const res = await fetch(`${API_BASE}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: COORD_CODE }),
    });

    if (!res.ok) {
      let errBody = {};
      try {
        errBody = await res.json();
      } catch {}
      throw new ApiError(res.status, errBody.error || 'join_failed', errBody.message, errBody.details);
    }

    const data = await res.json();
    const session = {
      user_id: data.user_id,
      role: data.role,
      display_name: data.display_name || 'Coordinator',
    };
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {
      console.warn('Failed to write session to localStorage:', e);
    }
    return session;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, 'network_error', `Could not reach server at ${API_BASE}`);
  }
}

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  let res;
  try {
    res = await fetch(url, { ...options, headers });
  } catch (err) {
    throw new ApiError(0, 'network_error', `Network error contacting ${url}: ${err.message}`);
  }

  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    data = await res.text();
  }

  if (!res.ok) {
    const errCode = (data && data.error) || `HTTP_${res.status}`;
    const errMsg = (data && data.message) || res.statusText;
    const details = (data && data.details) || {};
    throw new ApiError(res.status, errCode, errMsg, details);
  }

  return data;
}

// Thin API Wrappers

export async function getCamps() {
  if (USE_FIXTURES) return campsFixture;
  return request('/api/state/camps');
}

export async function getDepots() {
  if (USE_FIXTURES) return depotsFixture;
  return request('/api/state/depots');
}

export async function getRoads() {
  if (USE_FIXTURES) return roadsFixture;
  return request('/api/state/roads');
}

export async function getEvents({ since = null, limit = 100 } = {}) {
  if (USE_FIXTURES) return eventsFixture;
  const params = new URLSearchParams();
  if (since) params.append('since', since);
  if (limit) params.append('limit', String(limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  return request(`/api/state/events${qs}`);
}

export async function getTasks({ assignee = null, status = null } = {}) {
  if (USE_FIXTURES) return tasksFixture;
  const params = new URLSearchParams();
  if (assignee) params.append('assignee', assignee);
  if (status) params.append('status', status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return request(`/api/tasks${qs}`);
}

export async function getPlan() {
  if (USE_FIXTURES) return planFixture;
  return request('/api/plan');
}

export async function approvePlan(planId) {
  if (USE_FIXTURES) {
    throw new ApiError(0, 'fixture_mode', 'Not available in fixture mode');
  }
  const session = await ensureJoined();
  return request('/api/plan/approve', {
    method: 'POST',
    body: {
      plan_id: planId,
      approved_by: session.user_id,
    },
  });
}

export async function syncEvents(events, lastCursor = null) {
  if (USE_FIXTURES) {
    throw new ApiError(0, 'fixture_mode', 'Not available in fixture mode');
  }
  const session = await ensureJoined();
  return request('/api/sync', {
    method: 'POST',
    body: {
      device_id: DEVICE_ID,
      user_id: session.user_id,
      last_cursor: lastCursor,
      events,
    },
  });
}

export async function getInsights() {
  if (USE_FIXTURES) return insightsFixture;
  return request('/api/insights');
}

export async function simulate(changes) {
  if (USE_FIXTURES) {
    const simPlan = JSON.parse(JSON.stringify(planFixture));
    simPlan.plan_id = 'plan-sim-fixture';
    simPlan.notes = [
      'WHAT-IF: simulated, not stored, cannot be approved',
      ...(simPlan.notes || []).filter((n) => !n.startsWith('WHAT-IF')),
    ];
    // Add simulated surge allocation for camp-c or requested camp
    const popChange = (changes || []).find((c) => c.type === 'add_population');
    const targetCamp = popChange ? popChange.camp_id : 'camp-c';
    const extraCount = popChange ? popChange.count : 500;
    simPlan.allocations.push({
      allocation_id: `alloc-sim-${Date.now()}`,
      camp_id: targetCamp,
      item: 'water',
      quantity: extraCount * 3,
      unit: 'person_days',
      provisional: false,
      tier: 'high',
      reasons: [`Simulated surge: +${extraCount} people requiring 3-day water supply`],
      from_depot_id: 'depot-1',
    });
    return {
      plan: simPlan,
      shortages: simPlan.shortages || [],
    };
  }
  return request('/api/simulate', {
    method: 'POST',
    body: { changes },
  });
}

export async function getRoute(from, to) {
  if (USE_FIXTURES) {
    // Generate realistic LineString coordinates between sites based on scenario/roads.geojson
    const coordinatesMap = {
      'depot-1->camp-b': [[74.845, 12.905], [74.86, 12.915], [74.905, 12.968]],
      'depot-1->camp-a': [[74.845, 12.905], [74.86, 12.915], [74.856, 12.915]],
      'depot-1->camp-c': [[74.845, 12.905], [74.86, 12.915], [74.88, 12.92]],
      'depot-1->camp-d': [[74.845, 12.905], [74.86, 12.915], [74.92, 12.93]],
      'depot-1->camp-e': [[74.845, 12.905], [74.86, 12.915], [74.87, 12.87]],
      'depot-2->camp-b': [[74.87, 12.945], [74.905, 12.968]],
      'depot-2->camp-d': [[74.87, 12.945], [74.92, 12.93]],
    };
    const key = `${from}->${to}`;
    const defaultCoords = [[74.845, 12.905], [74.86, 12.915], [74.905, 12.968]];
    return {
      ok: true,
      eta: 18,
      path: {
        type: 'LineString',
        coordinates: coordinatesMap[key] || defaultCoords,
      },
      warnings: to === 'camp-b' ? ['Single unconfirmed report on Road R1'] : [],
    };
  }
  const params = new URLSearchParams({ from, to });
  return request(`/api/routes?${params.toString()}`);
}

export function reportUrl(format = 'pdf') {
  return `${API_BASE}/api/report?format=${encodeURIComponent(format)}`;
}
