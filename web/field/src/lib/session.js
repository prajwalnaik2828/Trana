// src/lib/session.js
// Purpose: Client session and device ID persistence using restricted localStorage keys
// Owner: Person B

import { newId } from './uuid.js';

const KEY_SESSION = 'trana.session';
const KEY_DEVICE_ID = 'trana.device_id';
export const KEY_LANG = 'trana.lang';

let memorySession = null;
let memoryDeviceId = null;
let storageFailed = false;

function isLocalStorageUsable() {
  try {
    const testKey = '__trana_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

export function isStorageAvailable() {
  return isLocalStorageUsable() && !storageFailed;
}

export function getDeviceId() {
  try {
    let deviceId = window.localStorage.getItem(KEY_DEVICE_ID);
    if (!deviceId) {
      deviceId = newId();
      window.localStorage.setItem(KEY_DEVICE_ID, deviceId);
    }
    return deviceId;
  } catch {
    storageFailed = true;
    if (!memoryDeviceId) {
      memoryDeviceId = newId();
    }
    return memoryDeviceId;
  }
}

export function getSession() {
  try {
    const raw = window.localStorage.getItem(KEY_SESSION);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.user_id && parsed.role) {
      return parsed;
    }
    return null;
  } catch {
    storageFailed = true;
    return memorySession;
  }
}

export function saveSession(session) {
  const payload = {
    user_id: session.user_id,
    role: session.role,
    camp_id: session.camp_id ?? null,
    display_name: session.display_name,
    device_id: session.device_id || getDeviceId(),
    joined_at: session.joined_at || new Date().toISOString(),
  };

  memorySession = payload;
  try {
    window.localStorage.setItem(KEY_SESSION, JSON.stringify(payload));
  } catch {
    storageFailed = true;
  }
}

export function clearSession() {
  memorySession = null;
  try {
    window.localStorage.removeItem(KEY_SESSION);
  } catch {
    storageFailed = true;
  }
}
