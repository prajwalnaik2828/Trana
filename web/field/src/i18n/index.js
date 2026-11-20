// src/i18n/index.js
// Purpose: i18n lookup with variable interpolation and dev warnings
// Owner: Person B

import en from './en.js';

export const LANGS = ['en'];

const dictionaries = {
  en,
};

let currentLang = 'en';

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (LANGS.includes(lang)) {
    currentLang = lang;
  }
}

/**
 * Translate a key with {variable} interpolation.
 * Returns the key and console.warn in dev if missing.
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
