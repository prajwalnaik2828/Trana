// src/i18n/index.js
// Purpose: Multi-language lookup (en, kn, hi) with English fallback, placeholder interpolation, and listeners
// Owner: Person B

import en from './en.js';
import kn from './kn.js';
import hi from './hi.js';

export const LANGS = ['en', 'kn', 'hi'];

const dictionaries = {
  en,
  kn,
  hi,
};

function getInitialLang() {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const stored = window.localStorage.getItem('trana.lang');
      if (stored && LANGS.includes(stored)) {
        return stored;
      }
    } catch {
      // storage disabled
    }
  }
  return 'en';
}

let currentLang = getInitialLang();
const listeners = new Set();

export function getLang() {
  return currentLang;
}

export function subscribeLang(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLang(lang) {
  if (LANGS.includes(lang)) {
    currentLang = lang;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('trana.lang', lang);
      } catch {
        // storage disabled
      }
    }
    for (const listener of listeners) {
      try {
        listener(currentLang);
      } catch {
        // ignore listener error
      }
    }
  }
}

/**
 * Translate a key with {variable} interpolation.
 * Falls back to English if missing in currentLang, and logs a warning in dev.
 */
export function t(key, vars = {}) {
  const dict = dictionaries[currentLang] || dictionaries.en;
  const parts = key.split('.');

  let val = dict;
  for (const part of parts) {
    if (val && typeof val === 'object' && part in val) {
      val = val[part];
    } else {
      val = undefined;
      break;
    }
  }

  // Fallback to English if not found in non-English dictionary
  if (typeof val !== 'string' && currentLang !== 'en') {
    let enVal = dictionaries.en;
    for (const part of parts) {
      if (enVal && typeof enVal === 'object' && part in enVal) {
        enVal = enVal[part];
      } else {
        enVal = undefined;
        break;
      }
    }
    if (typeof enVal === 'string') {
      if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV !== 'production') {
        console.warn(`[i18n] Missing translation key: "${key}" for language "${currentLang}", falling back to English`);
      }
      val = enVal;
    }
  }

  if (typeof val !== 'string') {
    if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV !== 'production') {
      console.warn(`[i18n] Missing translation key: "${key}" for language "${currentLang}"`);
    }
    return key;
  }

  return val.replace(/\{(\w+)\}/g, (match, p1) => {
    return p1 in vars ? String(vars[p1]) : match;
  });
}

export function useT() {
  return t;
}
