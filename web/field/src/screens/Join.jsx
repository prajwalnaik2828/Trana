// src/screens/Join.jsx
// Purpose: Join code entry and role verification screen matching mobile design target
// Owner: Person B

import React, { useState, useEffect } from 'react';
import { normalizeCode } from '../lib/code.js';
import { postJson } from '../lib/api.js';
import { saveSession } from '../lib/session.js';
import { t, getLang, setLang, LANGS, subscribeLang } from '../i18n/index.js';

// DEMO ASSUMPTION (client UX only)
const JOIN_TIMEOUT_MS = 10000;

export default function Join({ onJoined }) {
  const [chosenRole, setChosenRole] = useState('camp_lead'); // 'camp_lead' | 'volunteer'
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState(null);
  const [isOfflineError, setIsOfflineError] = useState(false);
  const [switchOffer, setSwitchOffer] = useState(null); // { role, data }
  const [currentLang, setCurrentLang] = useState(getLang());
  const [showLangMenu, setShowLangMenu] = useState(false);

  useEffect(() => subscribeLang(setCurrentLang), []);

  const getRoleLabel = (role) => {
    if (role === 'camp_lead') return t('home.roleCampLead');
    if (role === 'volunteer') return t('home.roleVolunteer');
    if (role === 'coordinator') return t('home.roleCoordinator');
    return role;
  };

  const performJoin = async (roleToJoin, codeToUse) => {
    const normalized = normalizeCode(codeToUse);
    if (!normalized) {
      setErrorText(t('join.invalid'));
      setIsOfflineError(false);
      return;
    }

    setSubmitting(true);
    setErrorText(null);
    setIsOfflineError(false);
    setSwitchOffer(null);

    const result = await postJson('/api/join', { code: normalized }, { timeoutMs: JOIN_TIMEOUT_MS });
    setSubmitting(false);

    if (result.kind === 'timeout' || result.kind === 'network') {
      setErrorText(t('join.offline'));
      setIsOfflineError(true);
      return;
    }

    if (result.status === 404) {
      setErrorText(t('join.invalid'));
      setIsOfflineError(false);
      return;
    }

    if (result.kind === 'ok' && result.status === 200) {
      const data = result.data;
      const returnedRole = data.role;

      if (returnedRole === 'coordinator') {
        setErrorText(t('join.coordinator'));
        setIsOfflineError(false);
        return;
      }

      if (returnedRole !== roleToJoin) {
        const expectedRoleLabel = getRoleLabel(returnedRole);
        setErrorText(t('join.wrongRole', { expectedRole: expectedRoleLabel }));
        setIsOfflineError(false);
        setSwitchOffer({ role: returnedRole, data });
        return;
      }

      if (returnedRole === 'camp_lead' && !data.camp_id) {
        setErrorText(t('join.noCamp'));
        setIsOfflineError(false);
        return;
      }

      // Valid session
      saveSession(data);
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(() => {});
      }
      if (onJoined) {
        onJoined(data);
      }
      return;
    }

    setErrorText(t('join.error'));
    setIsOfflineError(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submitting) return;
    performJoin(chosenRole, code);
  };

  const handleAcceptSwitch = () => {
    if (!switchOffer) return;
    const { role, data } = switchOffer;
    if (role === 'camp_lead' && !data.camp_id) {
      setErrorText(t('join.noCamp'));
      setSwitchOffer(null);
      return;
    }
    saveSession(data);
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }
    if (onJoined) {
      onJoined(data);
    }
  };

  const langLabels = {
    en: 'EN',
    kn: 'ಕನ್ನಡ',
    hi: 'हिन्दी',
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-6 py-8">
      {/* BRAND LOGO / TITLE */}
      <div className="flex flex-col items-center text-center">
        <div className="w-12 h-12 rounded-2xl bg-amber-600/10 flex items-center justify-center text-amber-700 mb-2">
          <svg className="w-7 h-7" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z" />
          </svg>
        </div>
        <h1 className="text-2xl font-black tracking-tight text-primary uppercase">
          TRANA
        </h1>
        <p className="text-xs font-semibold text-on-surface-variant tracking-wider">
          Trusted relief decisions
        </p>
      </div>

      {/* QUESTION HEADING */}
      <div className="text-center">
        <h2 className="text-xl font-extrabold text-on-surface tracking-tight">
          Welcome. Who are you today?
        </h2>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {/* ROLE SELECTION CARDS */}
        <div className="grid grid-cols-2 gap-3">
          {/* Card 1: Camp Lead */}
          <button
            type="button"
            onClick={() => {
              setChosenRole('camp_lead');
              setErrorText(null);
              setSwitchOffer(null);
            }}
            className={`flex flex-col text-left p-4 rounded-2xl transition border-2 cursor-pointer relative justify-between min-h-[110px] ${
              chosenRole === 'camp_lead'
                ? 'bg-white border-primary shadow-sm'
                : 'bg-white/60 border-surface-container-high hover:border-surface-container-highest'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary-container">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
              {chosenRole === 'camp_lead' && (
                <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center text-white">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              )}
            </div>
            <div className="mt-2">
              <span className="block font-bold text-on-surface text-sm">
                {t('join.campLead')}
              </span>
              <span className="block text-[11px] text-on-surface-variant leading-tight">
                Reports for one camp
              </span>
            </div>
          </button>

          {/* Card 2: Volunteer */}
          <button
            type="button"
            onClick={() => {
              setChosenRole('volunteer');
              setErrorText(null);
              setSwitchOffer(null);
            }}
            className={`flex flex-col text-left p-4 rounded-2xl transition border-2 cursor-pointer relative justify-between min-h-[110px] ${
              chosenRole === 'volunteer'
                ? 'bg-white border-primary shadow-sm'
                : 'bg-white/60 border-surface-container-high hover:border-surface-container-highest'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary-container">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </div>
              {chosenRole === 'volunteer' && (
                <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center text-white">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              )}
            </div>
            <div className="mt-2">
              <span className="block font-bold text-on-surface text-sm">
                {t('join.volunteer')}
              </span>
              <span className="block text-[11px] text-on-surface-variant leading-tight">
                Verifies and reports in the field
              </span>
            </div>
          </button>
        </div>

        {/* CODE INPUT SECTION */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="join-code" className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
              {t('join.codeLabel')}
            </label>
            <span className="text-[10px] font-bold text-on-surface-variant/70 uppercase tracking-widest">
              REQUIRED
            </span>
          </div>

          <div className="relative">
            <input
              id="join-code"
              type="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck="false"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={chosenRole === 'camp_lead' ? 'FOR EXAMPLE CAMP-A1' : 'FOR EXAMPLE VOL-01'}
              disabled={submitting}
              className={`w-full min-h-[50px] px-4 font-mono font-bold text-base tracking-wider rounded-xl bg-white border-2 transition focus:outline-none ${
                errorText
                  ? 'border-error text-error bg-error-container/20 focus:border-error'
                  : 'border-surface-container-high focus:border-primary-container text-on-surface'
              }`}
            />
            {errorText && (
              <div className="absolute right-3.5 top-3.5 text-error">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="10" strokeWidth="2" />
                  <line x1="12" y1="8" x2="12" y2="12" strokeWidth="2" strokeLinecap="round" />
                  <line x1="12" y1="16" x2="12.01" y2="16" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </div>
            )}
          </div>

          {/* Helper or Error message */}
          {errorText ? (
            <div className="flex items-start gap-1.5 mt-1 text-xs text-error font-medium">
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>{errorText}</span>
            </div>
          ) : (
            <span className="text-xs text-on-surface-variant">
              {t('join.codeHelper')}
            </span>
          )}

          {/* Role Switch Offer Banner */}
          {switchOffer && (
            <div className="mt-2 p-3 bg-white border border-surface-container-high rounded-xl flex items-center justify-between gap-2 shadow-sm">
              <span className="text-xs text-on-surface font-medium">
                {t('join.switchOffer', { role: getRoleLabel(switchOffer.role) })}
              </span>
              <button
                type="button"
                onClick={handleAcceptSwitch}
                className="px-3 py-1.5 bg-primary-container text-white text-xs font-bold rounded-lg hover:opacity-90 active:scale-95 transition shrink-0 cursor-pointer"
              >
                {t('join.switchAction', { role: getRoleLabel(switchOffer.role) })}
              </button>
            </div>
          )}
        </div>

        {/* SUBMIT BUTTON */}
        <button
          type="submit"
          disabled={submitting || !code.trim()}
          className="w-full min-h-[50px] px-6 rounded-xl bg-primary text-white font-bold text-base shadow hover:opacity-95 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 cursor-pointer mt-1"
        >
          {submitting ? (
            <span>{t('join.verifying')}</span>
          ) : (
            <>
              <span>{t('join.submit')}</span>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </>
          )}
        </button>

        {/* FOOTER NOTICE */}
        <div className="flex items-center justify-center gap-2 text-xs text-on-surface-variant text-center px-4 mt-1">
          <svg className="w-4 h-4 text-on-surface-variant shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0" />
          </svg>
          <span>{t('join.offlineNote')}</span>
        </div>

        {/* LANGUAGE SELECTOR PILL */}
        <div className="flex items-center justify-center mt-2 relative">
          <div className="inline-flex rounded-xl bg-surface-container p-1 gap-1 border border-surface-container-high">
            {LANGS.map((langKey) => (
              <button
                key={langKey}
                type="button"
                onClick={() => setLang(langKey)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  currentLang === langKey
                    ? 'bg-primary-container text-white shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {langLabels[langKey] || langKey.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </form>
    </div>
  );
}
