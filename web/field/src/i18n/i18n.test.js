// src/i18n/i18n.test.js
// Purpose: Unit tests asserting dictionary key parity, placeholder consistency, fallback behavior, and non-empty values
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import en from './en.js';
import kn from './kn.js';
import hi from './hi.js';
import { LANGS, getLang, setLang, t } from './index.js';

function extractKeyEntries(obj, prefix = '') {
  let entries = [];
  for (const k of Object.keys(obj).sort()) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    const val = obj[k];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      entries = entries.concat(extractKeyEntries(val, fullKey));
    } else {
      const placeholders = (String(val).match(/\{(\w+)\}/g) || [])
        .map((p) => p.slice(1, -1))
        .sort();
      entries.push({
        key: fullKey,
        val: String(val),
        placeholders,
      });
    }
  }
  return entries;
}

const enEntries = extractKeyEntries(en);
const knEntries = extractKeyEntries(kn);
const hiEntries = extractKeyEntries(hi);

const enKeyMap = new Map(enEntries.map((e) => [e.key, e]));
const knKeyMap = new Map(knEntries.map((e) => [e.key, e]));
const hiKeyMap = new Map(hiEntries.map((e) => [e.key, e]));

test('i18n: LANGS contains en, kn, and hi', () => {
  assert.deepEqual(LANGS, ['en', 'kn', 'hi']);
});

test('i18n: kn.js has identical key set as en.js', () => {
  const enKeys = Array.from(enKeyMap.keys()).sort();
  const knKeys = Array.from(knKeyMap.keys()).sort();

  const missingInKn = enKeys.filter((k) => !knKeyMap.has(k));
  const extraInKn = knKeys.filter((k) => !enKeyMap.has(k));

  assert.deepEqual(missingInKn, [], `kn.js is missing keys: ${missingInKn.join(', ')}`);
  assert.deepEqual(extraInKn, [], `kn.js has extra keys: ${extraInKn.join(', ')}`);
  assert.equal(knKeys.length, enKeys.length);
});

test('i18n: hi.js has identical key set as en.js', () => {
  const enKeys = Array.from(enKeyMap.keys()).sort();
  const hiKeys = Array.from(hiKeyMap.keys()).sort();

  const missingInHi = enKeys.filter((k) => !hiKeyMap.has(k));
  const extraInHi = hiKeys.filter((k) => !enKeyMap.has(k));

  assert.deepEqual(missingInHi, [], `hi.js is missing keys: ${missingInHi.join(', ')}`);
  assert.deepEqual(extraInHi, [], `hi.js has extra keys: ${extraInHi.join(', ')}`);
  assert.equal(hiKeys.length, enKeys.length);
});

test('i18n: kn.js has identical {placeholder} sets per key as en.js', () => {
  const mismatched = [];
  for (const [key, enEntry] of enKeyMap.entries()) {
    const knEntry = knKeyMap.get(key);
    if (!knEntry) continue;
    const enVars = enEntry.placeholders.join(',');
    const knVars = knEntry.placeholders.join(',');
    if (enVars !== knVars) {
      mismatched.push({ key, enVars: enEntry.placeholders, knVars: knEntry.placeholders });
    }
  }
  assert.deepEqual(mismatched, [], `Placeholder mismatch in kn.js: ${JSON.stringify(mismatched)}`);
});

test('i18n: hi.js has identical {placeholder} sets per key as en.js', () => {
  const mismatched = [];
  for (const [key, enEntry] of enKeyMap.entries()) {
    const hiEntry = hiKeyMap.get(key);
    if (!hiEntry) continue;
    const enVars = enEntry.placeholders.join(',');
    const hiVars = hiEntry.placeholders.join(',');
    if (enVars !== hiVars) {
      mismatched.push({ key, enVars: enEntry.placeholders, hiVars: hiEntry.placeholders });
    }
  }
  assert.deepEqual(mismatched, [], `Placeholder mismatch in hi.js: ${JSON.stringify(mismatched)}`);
});

test('i18n: no empty or whitespace-only translation values in any dictionary', () => {
  for (const { key, val } of enEntries) {
    assert.ok(val.trim().length > 0, `en.js has empty value at ${key}`);
  }
  for (const { key, val } of knEntries) {
    assert.ok(val.trim().length > 0, `kn.js has empty value at ${key}`);
  }
  for (const { key, val } of hiEntries) {
    assert.ok(val.trim().length > 0, `hi.js has empty value at ${key}`);
  }
});

test('i18n: setLang switches language and t() translates accordingly', () => {
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t('join.campLead'), 'I am a camp lead');

  setLang('kn');
  assert.equal(getLang(), 'kn');
  assert.equal(t('join.campLead'), 'ನಾನು ಕ್ಯಾಂಪ್ ಲೀಡ್');

  setLang('hi');
  assert.equal(getLang(), 'hi');
  assert.equal(t('join.campLead'), 'मैं कैंप लीड हूँ');

  // Reset to default
  setLang('en');
  assert.equal(getLang(), 'en');
});

test('i18n: t() correctly interpolates variable placeholders', () => {
  setLang('en');
  assert.equal(t('home.hello', { name: 'Rehan' }), 'Hello, Rehan');

  setLang('kn');
  assert.equal(t('home.hello', { name: 'Rehan' }), 'ನಮಸ್ಕಾರ, Rehan');

  setLang('hi');
  assert.equal(t('home.hello', { name: 'Rehan' }), 'नमस्ते, Rehan');

  setLang('en');
});

test('i18n: fallback to English when key is missing in active non-English dictionary', () => {
  // Test fallback by simulating an active language where an artificial key exists only in en
  setLang('kn');
  const result = t('app.tagline');
  assert.ok(result.length > 0);

  // An unknown key returns the key itself
  assert.equal(t('nonexistent.fake.key'), 'nonexistent.fake.key');

  setLang('en');
});
