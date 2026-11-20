// src/screens/Home.jsx
// Purpose: Authenticated field worker Home screen
// Owner: Person B

import React from 'react';
import { clearSession } from '../lib/session.js';
import { t } from '../i18n/index.js';

export default function Home({ session, onChangeCode }) {
  const getRoleLabel = (role) => {
    if (role === 'camp_lead') return t('home.roleCampLead');
    if (role === 'volunteer') return t('home.roleVolunteer');
    if (role === 'coordinator') return t('home.roleCoordinator');
    return role;
  };

  const handleChangeCode = () => {
    // Phase 2 will add a guard against clearing while unsent events exist:
    // TODO(Phase 2): Add guard against clearing while unsent events exist in outbox
    const confirmed = window.confirm(t('home.confirmChangeCode'));
    if (!confirmed) return;

    clearSession();
    if (onChangeCode) {
      onChangeCode();
    }
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-6">
      <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900 truncate" title={session?.display_name}>
            {t('home.hello', { name: session?.display_name || '' })}
          </h2>
          <p className="text-sm font-medium text-sky-800 mt-1">
            {t('home.role', { role: getRoleLabel(session?.role) })}
          </p>
        </div>

        {session?.role === 'camp_lead' && session?.camp_id && (
          <div className="p-3 bg-sky-50 border border-sky-100 rounded-lg text-sm text-sky-950 font-mono">
            {t('home.campId', { campId: session.camp_id })}
          </div>
        )}

        <div className="pt-4 border-t border-gray-100 flex justify-end">
          <button
            type="button"
            onClick={handleChangeCode}
            className="min-h-[48px] px-4 py-2 text-sm text-rose-700 hover:text-rose-900 font-semibold underline flex items-center cursor-pointer"
          >
            {t('home.changeCode')}
          </button>
        </div>
      </div>
    </div>
  );
}
