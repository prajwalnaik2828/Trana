// src/lib/code.js
// Purpose: Join code normalization and validation
// Owner: Person B

/**
 * Normalize join code: trim, uppercase, and collapse internal whitespace.
 */
export function normalizeCode(s) {
  if (typeof s !== 'string') return '';
  return s.trim().toUpperCase().replace(/\s+/g, ' ');
}

/**
 * Check if the string is a plausible join code:
 * Non-empty after normalizing and length <= 32 characters.
 */
export function isPlausibleCode(s) {
  const normalized = normalizeCode(s);
  return normalized.length > 0 && normalized.length <= 32;
}
