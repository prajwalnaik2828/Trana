// src/screens/CampReport.jsx
// Purpose: Camp report entry screen for camp leads
// Owner: Person B

import React, { useState, useEffect, useRef } from 'react';
import Stepper from '../components/Stepper.jsx';
import { db } from '../db/db.js';
import { enqueueMany } from '../sync/outbox.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { t } from '../i18n/index.js';
import {
  validate,
  plausibilityWarnings,
  buildCampReportEvents,
  ITEMS,
} from '../lib/campReport.js';

// DEMO ASSUMPTION (client UX only)
export const DRAFT_SAVE_MS = 500;

function createEmptyForm() {
  return {
    headcount: null,
    capacity: null,
    vulnerable: { elderly: null, children: null, medical: null },
    stock: { water: null, food: null, medicine: null, blankets: null },
    requests: {
      water: { on: false, quantity_needed: null, urgency: 'medium', medical_flag: false, note: '' },
      food: { on: false, quantity_needed: null, urgency: 'medium', medical_flag: false, note: '' },
      medicine: { on: false, quantity_needed: null, urgency: 'medium', medical_flag: false, note: '' },
      blankets: { on: false, quantity_needed: null, urgency: 'medium', medical_flag: false, note: '' },
    },
  };
}

export default function CampReport({ session, onBack }) {
  const { fix } = useGeolocation();
  const { storageFull } = useOnlineStatus();

  // Role guard
  if (!session || session.role !== 'camp_lead' || !session.camp_id) {
    return (
      <div className="p-6 bg-white rounded-xl border border-gray-200 text-center space-y-4 max-w-md mx-auto">
        <p className="text-gray-700">{t('report.notCampLead')}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 bg-sky-700 text-white rounded font-medium min-h-[48px]"
        >
          {t('join.changeRole')}
        </button>
      </div>
    );
  }

  const [form, setForm] = useState(createEmptyForm);
  const [copiedFields, setCopiedFields] = useState({});
  const [lastReport, setLastReport] = useState(null);
  const [isLastUnsent, setIsLastUnsent] = useState(false);
  const [lastReportTime, setLastReportTime] = useState(null);
  const [hasEarlierReport, setHasEarlierReport] = useState(false);

  const [errors, setErrors] = useState({});
  const [showConfirmSheet, setShowConfirmSheet] = useState(false);
  const [activeWarnings, setActiveWarnings] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(null); // { time, eventIds, sent }
  const [isDirty, setIsDirty] = useState(false);

  // 1. Load draft and newest past report on mount
  useEffect(() => {
    let mounted = true;

    async function loadInitial() {
      try {
        // Load draft
        const draftRow = await db.meta.get('draft:camp_report');
        if (draftRow?.value && mounted) {
          setForm(draftRow.value);
          setIsDirty(true);
        }

        // Load newest camp_status for this camp
        const statusEvents = await db.eventLog
          .where('type')
          .equals('camp_status')
          .filter((e) => e.subject === session.camp_id)
          .reverse()
          .sortBy('createdAt');

        const latestStatus = statusEvents[0] || null;

        // Load newest stock_reports for this camp
        const stockEvents = await db.eventLog
          .where('type')
          .equals('stock_report')
          .filter((e) => e.subject === session.camp_id)
          .reverse()
          .sortBy('createdAt');

        const latestStockMap = {};
        for (const se of stockEvents) {
          const item = se.payload?.item;
          if (item && latestStockMap[item] === undefined) {
            latestStockMap[item] = se.payload.quantity;
          }
        }

        if (latestStatus && mounted) {
          setHasEarlierReport(true);
          const reportObj = {
            headcount: latestStatus.payload?.headcount,
            capacity: latestStatus.payload?.capacity ?? null,
            vulnerable: latestStatus.payload?.vulnerable_counts ?? {},
            stock: latestStockMap,
          };
          setLastReport(reportObj);

          // Check if latestStatus is still pending in outbox
          const inOutbox = await db.outbox.get(latestStatus.id);
          setIsLastUnsent(Boolean(inOutbox));

          const timeStr = latestStatus.createdAt
            ? new Date(latestStatus.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : null;
          setLastReportTime(timeStr);
        }
      } catch {
        // ignore db load errors
      }
    }

    loadInitial();
    return () => {
      mounted = false;
    };
  }, [session.camp_id]);

  // 2. Autosave draft to db.meta (debounced 500ms)
  useEffect(() => {
    if (!isDirty || savedNotice) return;

    const timer = setTimeout(() => {
      db.meta.put({ key: 'draft:camp_report', value: form }).catch(() => {});
    }, DRAFT_SAVE_MS);

    return () => clearTimeout(timer);
  }, [form, isDirty, savedNotice]);

  // 3. Monitor outbox for saved events to display "Sent" confirmation
  useEffect(() => {
    if (!savedNotice || savedNotice.sent) return;

    const interval = setInterval(async () => {
      try {
        const remaining = await db.outbox
          .where('id')
          .anyOf(savedNotice.eventIds)
          .count();

        if (remaining === 0) {
          setSavedNotice((prev) => (prev ? { ...prev, sent: true } : null));
          clearInterval(interval);
        }
      } catch {
        // ignore
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [savedNotice]);

  // Form field setters
  const updateField = (path, value) => {
    setIsDirty(true);
    setForm((prev) => {
      const next = JSON.parse(JSON.stringify(prev));
      const parts = path.split('.');
      let cur = next;
      for (let i = 0; i < parts.length - 1; i++) {
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = value;
      return next;
    });

    // Clear copied status for this field
    if (copiedFields[path]) {
      setCopiedFields((prev) => ({ ...prev, [path]: false }));
    }

    // Clear field-level error
    if (errors[path]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[path];
        return copy;
      });
    }
  };

  // "Same as last report" handler
  const handleSameAsLast = () => {
    if (!lastReport) return;

    setIsDirty(true);
    setForm((prev) => ({
      ...prev,
      headcount: lastReport.headcount ?? prev.headcount,
      capacity: lastReport.capacity ?? prev.capacity,
      vulnerable: {
        elderly: lastReport.vulnerable?.elderly ?? null,
        children: lastReport.vulnerable?.children ?? null,
        medical: lastReport.vulnerable?.medical ?? null,
      },
      stock: {
        water: lastReport.stock?.water ?? null,
        food: lastReport.stock?.food ?? null,
        medicine: lastReport.stock?.medicine ?? null,
        blankets: lastReport.stock?.blankets ?? null,
      },
    }));

    setCopiedFields({
      headcount: true,
      capacity: true,
      'vulnerable.elderly': true,
      'vulnerable.children': true,
      'vulnerable.medical': true,
      'stock.water': true,
      'stock.food': true,
      'stock.medicine': true,
      'stock.blankets': true,
    });
  };

  // Handle Save submission
  const handleSaveAttempt = (e) => {
    e.preventDefault();
    if (submitting) return;

    const validationErrors = validate(form);
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const warnings = plausibilityWarnings(form, lastReport);
    if (warnings.length > 0) {
      setActiveWarnings(warnings);
      setShowConfirmSheet(true);
      return;
    }

    executeSave();
  };

  const executeSave = async () => {
    setShowConfirmSheet(false);
    setSubmitting(true);

    try {
      const events = buildCampReportEvents({
        session,
        form,
        fix,
        now: Date.now(),
      });

      await enqueueMany(events);
      await db.meta.delete('draft:camp_report');

      setSavedNotice({
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        eventIds: events.map((e) => e.id),
        sent: false,
      });

      setIsDirty(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      alert(`Save error: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (isDirty && !savedNotice) {
      const confirmLeave = window.confirm(t('report.backConfirm'));
      if (!confirmLeave) return;
    }
    onBack();
  };

  // Live helper for stock days
  const getStockDaysHelper = (item) => {
    const hc = Number(form.headcount);
    const qty = form.stock[item];
    if (hc > 0 && qty !== null && qty !== undefined && qty !== '') {
      const days = (Number(qty) / hc).toFixed(1);
      return t('report.stockDaysHelper', { days, people: hc });
    }
    return null;
  };

  return (
    <div className="w-full max-w-lg mx-auto pb-12 space-y-6">
      {/* Header Bar */}
      <div className="flex items-center justify-between pb-3 border-b border-gray-200">
        <button
          type="button"
          onClick={handleBack}
          className="min-h-[48px] px-3 py-2 text-sky-800 hover:text-sky-950 font-bold flex items-center gap-1 cursor-pointer"
        >
          ← <span>{t('report.backToHome')}</span>
        </button>

        <div className="text-right">
          <h2 className="text-base font-bold text-gray-900">{t('report.title')}</h2>
          {lastReportTime && (
            <p className="text-[11px] text-gray-500">
              {t('report.lastReport', { time: lastReportTime })}{' '}
              {isLastUnsent && <span className="text-amber-700 font-semibold">{t('report.notSentYet')}</span>}
            </p>
          )}
        </div>
      </div>

      {/* Storage full alert */}
      {storageFull && (
        <div role="alert" className="p-3 bg-rose-100 text-rose-900 text-xs font-semibold rounded-lg">
          {t('report.storageFull')}
        </div>
      )}

      {/* Post-save notification */}
      {savedNotice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2 text-emerald-950 shadow-sm">
          <div className="flex items-center gap-2 font-bold text-sm">
            <span>✓</span>
            <span>{t('report.savedNotification', { time: savedNotice.time })}</span>
          </div>
          <p className="text-xs text-emerald-800">
            {savedNotice.sent
              ? t('report.allSent')
              : t('report.pendingCountNotice', { count: savedNotice.eventIds.length })}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-2 min-h-[44px] px-4 py-2 bg-emerald-700 text-white rounded font-semibold text-xs shadow hover:bg-emerald-800"
          >
            Done — Return Home
          </button>
        </div>
      )}

      {/* Same as last report button */}
      {!savedNotice && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
          <div className="text-xs">
            <span className="font-bold text-sky-950 block">{t('report.sameAsLast')}</span>
            <span className="text-sky-800 text-[11px]">{t('report.sameAsLastDesc')}</span>
          </div>
          <button
            type="button"
            onClick={handleSameAsLast}
            disabled={!hasEarlierReport}
            title={!hasEarlierReport ? t('report.noEarlierReport') : ''}
            className="min-h-[48px] px-4 py-2 bg-sky-700 text-white font-semibold text-xs rounded-lg shadow hover:bg-sky-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap self-stretch sm:self-auto cursor-pointer"
          >
            {t('report.sameAsLast')}
          </button>
        </div>
      )}

      {/* Main Report Form */}
      {!savedNotice && (
        <form onSubmit={handleSaveAttempt} className="space-y-6">
          {/* Section 1: Headcount & Capacity */}
          <section className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider border-b border-gray-100 pb-2">
              {t('report.headcountSection')}
            </h3>

            <Stepper
              id="field-headcount"
              label={t('report.headcountLabel')}
              unit={t('report.headcountUnit')}
              value={form.headcount}
              onChange={(val) => updateField('headcount', val)}
              isCopied={copiedFields.headcount}
              error={errors.headcount ? t(errors.headcount) : null}
            />

            <Stepper
              id="field-capacity"
              label={t('report.capacityLabel')}
              unit={t('report.capacityUnit')}
              value={form.capacity}
              onChange={(val) => updateField('capacity', val)}
              isCopied={copiedFields.capacity}
              error={errors.capacity ? t(errors.capacity) : null}
            />
          </section>

          {/* Section 2: People Who Need Extra Care */}
          <section className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
                {t('report.vulnerableSection')}
              </h3>
              {/* Privacy Warning */}
              <p className="text-xs text-amber-800 font-semibold bg-amber-50 p-2 rounded mt-1 border border-amber-200">
                🔒 {t('report.countsOnly')}
              </p>
            </div>

            <Stepper
              id="field-elderly"
              label={t('report.elderlyLabel')}
              value={form.vulnerable.elderly}
              onChange={(val) => updateField('vulnerable.elderly', val)}
              isCopied={copiedFields['vulnerable.elderly']}
              error={errors['vulnerable.elderly'] ? t(errors['vulnerable.elderly']) : null}
            />

            <Stepper
              id="field-children"
              label={t('report.childrenLabel')}
              value={form.vulnerable.children}
              onChange={(val) => updateField('vulnerable.children', val)}
              isCopied={copiedFields['vulnerable.children']}
              error={errors['vulnerable.children'] ? t(errors['vulnerable.children']) : null}
            />

            <Stepper
              id="field-medical"
              label={t('report.medicalLabel')}
              value={form.vulnerable.medical}
              onChange={(val) => updateField('vulnerable.medical', val)}
              isCopied={copiedFields['vulnerable.medical']}
              error={errors['vulnerable.medical'] ? t(errors['vulnerable.medical']) : null}
            />
          </section>

          {/* Section 3: Current Supplies On Hand */}
          <section className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider border-b border-gray-100 pb-2">
              {t('report.stockSection')}
            </h3>

            <Stepper
              id="stock-water"
              label={t('report.waterStockLabel')}
              unit={t('report.unitPersonDays')}
              value={form.stock.water}
              onChange={(val) => updateField('stock.water', val)}
              helperText={getStockDaysHelper('water')}
              isCopied={copiedFields['stock.water']}
              error={errors['stock.water'] ? t(errors['stock.water']) : null}
            />

            <Stepper
              id="stock-food"
              label={t('report.foodStockLabel')}
              unit={t('report.unitPersonDays')}
              value={form.stock.food}
              onChange={(val) => updateField('stock.food', val)}
              helperText={getStockDaysHelper('food')}
              isCopied={copiedFields['stock.food']}
              error={errors['stock.food'] ? t(errors['stock.food']) : null}
            />

            <Stepper
              id="stock-medicine"
              label={t('report.medicineStockLabel')}
              unit={t('report.unitKits')}
              value={form.stock.medicine}
              onChange={(val) => updateField('stock.medicine', val)}
              isCopied={copiedFields['stock.medicine']}
              error={errors['stock.medicine'] ? t(errors['stock.medicine']) : null}
            />

            <Stepper
              id="stock-blankets"
              label={t('report.blanketsStockLabel')}
              unit={t('report.unitPieces')}
              value={form.stock.blankets}
              onChange={(val) => updateField('stock.blankets', val)}
              isCopied={copiedFields['stock.blankets']}
              error={errors['stock.blankets'] ? t(errors['stock.blankets']) : null}
            />
          </section>

          {/* Section 4: Do You Need Supplies? */}
          <section className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider border-b border-gray-100 pb-2">
              {t('report.requestsSection')}
            </h3>

            {ITEMS.map((item) => {
              const req = form.requests[item] || {};
              const itemTitle = t(`report.${item}StockLabel`);

              return (
                <div
                  key={item}
                  className={`border rounded-xl p-3.5 transition space-y-3 ${
                    req.on ? 'border-sky-400 bg-sky-50/40' : 'border-gray-200 bg-gray-50/50'
                  }`}
                >
                  <label className="flex items-center justify-between cursor-pointer min-h-[40px]">
                    <span className="font-bold text-sm text-gray-800">
                      {t('report.requestToggle', { item: itemTitle })}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(req.on)}
                      onChange={(e) => updateField(`requests.${item}.on`, e.target.checked)}
                      className="w-5 h-5 accent-sky-700 rounded cursor-pointer"
                    />
                  </label>

                  {req.on && (
                    <div className="space-y-3 pt-2 border-t border-sky-100">
                      <Stepper
                        id={`request-qty-${item}`}
                        label={t('report.requestQty')}
                        value={req.quantity_needed}
                        min={1}
                        onChange={(val) => updateField(`requests.${item}.quantity_needed`, val)}
                        error={
                          errors[`requests.${item}.quantity_needed`]
                            ? t(errors[`requests.${item}.quantity_needed`])
                            : null
                        }
                      />

                      {/* Urgency Selector */}
                      <div>
                        <span className="block text-xs font-semibold text-gray-700 mb-1">
                          {t('report.urgencyLabel')}
                        </span>
                        <div className="grid grid-cols-4 gap-1">
                          {['low', 'medium', 'high', 'critical'].map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => updateField(`requests.${item}.urgency`, u)}
                              className={`min-h-[48px] py-2 px-1 text-xs font-bold rounded-lg border transition ${
                                req.urgency === u
                                  ? u === 'critical'
                                    ? 'bg-rose-700 text-white border-rose-700'
                                    : u === 'high'
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-sky-700 text-white border-sky-700'
                                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                              }`}
                            >
                              {t(`report.urgency${u.charAt(0).toUpperCase() + u.slice(1)}`)}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Medical emergency checkbox */}
                      <label className="flex items-center gap-2 cursor-pointer min-h-[48px] px-2 bg-white rounded-lg border border-gray-200">
                        <input
                          type="checkbox"
                          checked={Boolean(req.medical_flag)}
                          onChange={(e) => updateField(`requests.${item}.medical_flag`, e.target.checked)}
                          className="w-5 h-5 accent-rose-700 rounded cursor-pointer"
                        />
                        <span className="text-xs font-bold text-rose-800">
                          🚨 {t('report.medicalEmergency')}
                        </span>
                      </label>

                      {/* Note field with character counter */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-gray-600">
                          <label htmlFor={`req-note-${item}`}>{t('report.noteLabel')}</label>
                          <span>{t('report.noteCharCount', { current: (req.note || '').length })}</span>
                        </div>
                        <input
                          id={`req-note-${item}`}
                          type="text"
                          maxLength={280}
                          value={req.note || ''}
                          onChange={(e) => updateField(`requests.${item}.note`, e.target.value)}
                          placeholder={t('report.notePlaceholder')}
                          className="w-full min-h-[44px] px-3 py-1.5 text-xs border rounded-lg bg-white focus:outline-none focus:border-sky-600"
                        />
                        {errors[`requests.${item}.note`] && (
                          <span role="alert" className="text-xs text-rose-600 font-semibold block">
                            {t(errors[`requests.${item}.note`])}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* Save Button */}
          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[56px] px-6 py-4 rounded-xl bg-sky-700 text-white font-bold text-lg shadow-md hover:bg-sky-800 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{submitting ? t('report.savingBtn') : t('report.saveBtn')}</span>
          </button>
        </form>
      )}

      {/* Confirmation Sheet for Plausibility Warnings */}
      {showConfirmSheet && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div>
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <span className="text-amber-600">⚠️</span>
                <span>{t('report.saveConfirmTitle')}</span>
              </h3>
              <p className="text-xs text-gray-600 mt-1">{t('report.saveConfirmDesc')}</p>
            </div>

            <div className="space-y-2 bg-amber-50 p-3 rounded-xl border border-amber-200">
              {activeWarnings.map((w, idx) => (
                <div key={idx} className="text-xs text-amber-950 flex items-start gap-2">
                  <span className="font-bold">•</span>
                  <span>{t(`warn.${w.code}`, w.vars)}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={executeSave}
                disabled={submitting}
                className="w-full min-h-[48px] px-4 py-2 bg-sky-700 text-white font-bold text-sm rounded-xl shadow hover:bg-sky-800 cursor-pointer"
              >
                {t('report.saveAnyway')}
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmSheet(false)}
                className="w-full min-h-[48px] px-4 py-2 bg-gray-100 text-gray-800 font-semibold text-sm rounded-xl hover:bg-gray-200 cursor-pointer"
              >
                {t('report.goBack')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
