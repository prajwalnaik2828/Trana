// src/screens/Join.jsx
// Purpose: Join code entry and role verification screen
// Owner: Person B

import React, { useState } from 'react';
import { normalizeCode } from '../lib/code.js';
import { postJson } from '../lib/api.js';
import { saveSession } from '../lib/session.js';
import { t } from '../i18n/index.js';

// DEMO ASSUMPTION (client UX only)
const JOIN_TIMEOUT_MS = 10000;

export default function Join({ onJoined }) {
  const [chosenRole, setChosenRole] = useState(null); // 'camp_lead' | 'volunteer' | null
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState(null);
  const [switchOffer, setSwitchOffer] = useState(null); // { role, data }
  const [showTryAgain, setShowTryAgain] = useState(false);

  const getRoleLabel = (role) => {
    if (role === 'camp_lead') return t('home.roleCampLead');
    if (role === 'volunteer') return t('home.roleVolunteer');
    if (role === 'coordinator') return t('home.roleCoordinator');
    return role;
  };

  const handleSelectRole = (role) => {
    setChosenRole(role);
    setErrorText(null);
    setSwitchOffer(null);
    setShowTryAgain(false);
  };

  const handleResetRole = () => {
    setChosenRole(null);
    setErrorText(null);
    setSwitchOffer(null);
    setShowTryAgain(false);
  };

  const performJoin = async (roleToJoin, codeToUse) => {
    const normalized = normalizeCode(codeToUse);
    if (!normalized) {
      setErrorText(t('join.invalid'));
      return;
    }

    setSubmitting(true);
    setErrorText(null);
    setSwitchOffer(null);
    setShowTryAgain(false);

    const result = await postJson('/api/join', { code: normalized }, { timeoutMs: JOIN_TIMEOUT_MS });
    setSubmitting(false);

    if (result.kind === 'timeout' || result.kind === 'network') {
      setErrorText(t('join.offline'));
      setShowTryAgain(true);
      return;
    }

    if (result.status === 404 && result.data?.error === 'invalid_code') {
      setErrorText(t('join.invalid'));
      return;
    }

    if (result.kind === 'ok' && result.status === 200) {
      const data = result.data;
      const returnedRole = data.role;

      if (returnedRole === 'coordinator') {
        setErrorText(t('join.coordinator'));
        return;
      }

      if (returnedRole !== roleToJoin) {
        const expectedRoleLabel = getRoleLabel(returnedRole);
        setErrorText(t('join.wrongRole', { expectedRole: expectedRoleLabel }));
        setSwitchOffer({ role: returnedRole, data });
        return;
      }

      if (returnedRole === 'camp_lead' && !data.camp_id) {
        setErrorText(t('join.noCamp'));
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

    // Any other error
    setErrorText(t('join.error'));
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

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-gray-900">{t('join.title')}</h2>
        <p className="text-sm text-gray-600 mt-1">
          {chosenRole ? t('join.step2Heading') : t('join.step1Heading')}
        </p>
      </div>

      {/* Step 1: Role Selection */}
      {!chosenRole && (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => handleSelectRole('camp_lead')}
            className="min-h-[56px] px-6 py-4 rounded-xl bg-sky-700 text-white font-medium text-lg shadow hover:bg-sky-800 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span aria-hidden="true">⛺</span>
            <span>{t('join.campLead')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectRole('volunteer')}
            className="min-h-[56px] px-6 py-4 rounded-xl bg-emerald-700 text-white font-medium text-lg shadow hover:bg-emerald-800 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span aria-hidden="true">🤝</span>
            <span>{t('join.volunteer')}</span>
          </button>
        </div>
      )}

      {/* Step 2: Code Input */}
      {chosenRole && (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex items-center justify-between p-3 bg-gray-100 rounded-lg border border-gray-200">
            <div className="text-sm">
              <span className="text-gray-500">{t('join.roleSelected', { role: '' })} </span>
              <strong className="text-gray-900">{getRoleLabel(chosenRole)}</strong>
            </div>
            <button
              type="button"
              onClick={handleResetRole}
              className="text-xs text-sky-700 hover:text-sky-900 font-semibold underline min-h-[44px] flex items-center px-2 cursor-pointer"
            >
              {t('join.changeRole')}
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="join-code" className="text-sm font-semibold text-gray-800">
              {t('join.codeInputLabel')}
            </label>
            <input
              id="join-code"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck="false"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('join.codeInputPlaceholder')}
              className="w-full min-h-[48px] px-4 py-2 text-base border-2 border-gray-300 rounded-lg focus:outline-none focus:border-sky-600 uppercase font-mono tracking-wider bg-white"
            />
          </div>

          {errorText && (
            <div
              role="alert"
              className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-sm flex flex-col gap-2"
            >
              <div className="flex items-start gap-2">
                <span aria-hidden="true" className="font-bold text-rose-600">!</span>
                <span>{errorText}</span>
              </div>

              {switchOffer && (
                <button
                  type="button"
                  onClick={handleAcceptSwitch}
                  className="mt-1 min-h-[48px] px-4 py-2 rounded-lg bg-sky-700 text-white text-sm font-semibold hover:bg-sky-800 active:scale-[0.99] transition cursor-pointer"
                >
                  {t('join.switchRole', { expectedRole: getRoleLabel(switchOffer.role) })}
                </button>
              )}

              {showTryAgain && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  className="mt-1 min-h-[48px] px-4 py-2 rounded-lg bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800 active:scale-[0.99] transition cursor-pointer"
                >
                  {t('join.tryAgain')}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] px-6 py-3 rounded-lg bg-sky-700 text-white text-base font-semibold shadow hover:bg-sky-800 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
          >
            {submitting ? t('join.submitting') : t('join.button')}
          </button>
        </form>
      )}
    </div>
  );
}
