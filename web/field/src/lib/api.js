// src/lib/api.js
// Purpose: Relative fetch client for POST requests with timeout and uniform outcome shapes
// Owner: Person B

export const API_BASE = '';

/**
 * Sends a JSON payload via POST to a relative URL.
 * NEVER throws; resolves to:
 * { kind: 'ok' | 'http' | 'network' | 'timeout', status: number, data: any }
 */
export async function postJson(path, body, { timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    let data = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    } else {
      try {
        data = await response.text();
      } catch {
        data = null;
      }
    }

    if (response.ok) {
      return { kind: 'ok', status: response.status, data };
    }
    return { kind: 'http', status: response.status, data };
  } catch (err) {
    clearTimeout(timeoutId);
    if (timedOut || err?.name === 'AbortError') {
      return { kind: 'timeout', status: 0, data: null };
    }
    return { kind: 'network', status: 0, data: null };
  }
}

/**
 * Sends a GET request to a relative URL with a timeout.
 * NEVER throws; resolves to:
 * { kind: 'ok' | 'http' | 'network' | 'timeout', status: number, data: any }
 */
export async function getJson(path, { timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    let data = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    } else {
      try {
        data = await response.text();
      } catch {
        data = null;
      }
    }

    if (response.ok) {
      return { kind: 'ok', status: response.status, data };
    }
    return { kind: 'http', status: response.status, data };
  } catch (err) {
    clearTimeout(timeoutId);
    if (timedOut || err?.name === 'AbortError') {
      return { kind: 'timeout', status: 0, data: null };
    }
    return { kind: 'network', status: 0, data: null };
  }
}
