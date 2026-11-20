/**
 * TRANA Server-Sent Events (SSE) Stream Manager.
 * Connects to /api/stream and listens for live updates.
 * Owner: Person C (Command).
 */

import { API_BASE, USE_FIXTURES } from './client.js';

/**
 * Connect to SSE stream at API_BASE + '/api/stream'.
 *
 * @param {Object} options
 * @param {Function} options.onEvent - callback for incoming named events ({ type, data })
 * @param {Function} options.onStatus - callback for connection status ('connecting' | 'open' | 'error' | 'fixture')
 * @returns {Function} close - function to close the stream connection
 */
export function connectStream({ onEvent, onStatus }) {
  if (USE_FIXTURES) {
    if (onStatus) onStatus('fixture');
    return () => {};
  }

  if (onStatus) onStatus('connecting');

  let es = null;
  let closed = false;

  try {
    es = new EventSource(`${API_BASE}/api/stream`);
  } catch (err) {
    if (onStatus) onStatus('error');
    return () => {};
  }

  es.onopen = () => {
    if (closed) return;
    if (onStatus) onStatus('open');
  };

  es.onerror = () => {
    if (closed) return;
    // Browser EventSource automatically reconnects.
    // Notify status listener about connection issue.
    if (onStatus) onStatus('error');
  };

  const handleMessage = (type) => (e) => {
    if (closed) return;
    try {
      const data = JSON.parse(e.data);
      if (onEvent) onEvent({ type, data });
    } catch (err) {
      console.warn(`Failed parsing SSE event data for ${type}:`, err);
    }
  };

  const eventTypes = ['event_added', 'state_changed', 'plan_updated', 'task_updated'];
  eventTypes.forEach((t) => {
    es.addEventListener(t, handleMessage(t));
  });

  return () => {
    closed = true;
    if (es) {
      es.close();
      es = null;
    }
  };
}
