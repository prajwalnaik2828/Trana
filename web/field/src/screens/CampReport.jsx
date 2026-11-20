// src/screens/CampReport.jsx
// Purpose: Camp report entry screen matching mobile design target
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
      <div className="p-6 bg-white rounded-2xl border border-surface-container-high text-center space-y-4 max-w-md mx-auto my-6">
        <p className="text-on-surface font-medium">{t('report.notCampLead')}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2.5 bg-primary-container text-white rounded-xl font-bold min-h-[48px] cursor-pointer"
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

  const [selectedReqItem, setSelectedReqItem] = useState('water');
  const [errors, setErrors] = useState({});
  const [showConfirmSheet, setShowConfirmSheet] = useState(false);
  const [activeWarnings, setActiveWarnings] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  // 1. Load draft and newest past report on mount
  useEffect(() => {
    let mounted = true;

    async function loadInitial() {
      try {
        const draftRow = await db.meta.get('draft:camp_report');
        if (draftRow?.value && mounted) {
          setForm(draftRow.value);
          setIsDirty(true);
        }

        const statusEvents = await db.eventLog
          .where('type')
          .equals('camp_status')
          .filter((e) => e.subject === session.camp_id)
          .reverse()
          .sortBy('createdAt');

        const latestStatus = statusEvents[0] || null;

        const stockEvents = await db.eventLog
          .where('type')
          .equals('stock_report')
          .filter((e) => e.subject === session.camp_id)
          .reverse()
          .sortBy('createdAt');

        const latestStock = stockEvents[0] || null;

        if (latestStatus || latestStock) {
          setHasEarlierReport(true);
          const combined = {
            headcount: latestStatus?.payload?.headcount ?? null,
            capacity: latestStatus?.payload?.capacity ?? null,
            vulnerable: latestStatus?.payload?.vulnerable_counts ?? {},
            stock: {
              water: latestStock?.payload?.stock?.water?.quantity ?? null,
              food: latestStock?.payload?.stock?.food?.quantity ?? null,
              medicine: latestStock?.payload?.stock?.medicine?.quantity ?? null,
              blankets: latestStock?.payload?.stock?.blankets?.quantity ?? null,
            },
          };
          setLastReport(combined);

          const time = latestStatus?.device_time || latestStock?.device_time;
          if (time) {
            setLastReportTime(new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
          }

          const unsentCount = await db.outbox
            .where('type')
            .anyOf('camp_status', 'stock_report')
            .filter((e) => e.subject === session.camp_id)
            .count();
          setIsLastUnsent(unsentCount > 0);
        }
      } catch {
        // ignore
      }
    }

    loadInitial();
    return () => {
      mounted = false;
    };
  }, [session.camp_id]);

  // 2. Autosave draft with 500ms debounce
  const debounceTimer = useRef(null);
  useEffect(() => {
    if (!isDirty || savedNotice) return;

    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(async () => {
      try {
        await db.meta.put({ key: 'draft:camp_report', value: form });
      } catch {
        // ignore
      }
    }, DRAFT_SAVE_MS);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [form, isDirty, savedNotice]);

  const updateField = (path, value) => {
    setIsDirty(true);
    setCopiedFields((prev) => ({ ...prev, [path]: false }));

    setForm((prev) => {
      const next = { ...prev };
      const parts = path.split('.');
      if (parts.length === 1) {
        next[parts[0]] = value;
      } else if (parts.length === 2) {
        next[parts[0]] = { ...next[parts[0]], [parts[1]]: value };
      } else if (parts.length === 3) {
        next[parts[0]] = {
          ...next[parts[0]],
          [parts[1]]: { ...next[parts[0]][parts[1]], [parts[2]]: value },
        };
      }
      return next;
    });

    if (errors[path]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[path];
        return copy;
      });
    }
  };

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

  const getDaysLeft = (item) => {
    const hc = Number(form.headcount);
    const qty = form.stock[item];
    if (hc > 0 && qty !== null && qty !== undefined && qty !== '') {
      const days = (Number(qty) / hc).toFixed(1);
      return `about ${days} days left`;
    }
    return null;
  };

  const currentReq = form.requests[selectedReqItem] || {
    on: false,
    quantity_needed: null,
    urgency: 'medium',
    medical_flag: false,
    note: '',
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 py-4">
      {/* 1. ATTENTION REQUIRED WARNING BANNER */}
      {activeWarnings.length > 0 && (
        <div className="w-full bg-[#fff4e5] border-l-4 border-amber-500 p-3.5 rounded-xl shadow-xs flex items-start gap-3">
          <svg className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div className="flex flex-col text-xs text-amber-950">
            <span className="font-bold uppercase tracking-wider text-[11px] text-amber-900">
              Attention Required
            </span>
            {activeWarnings.map((w, idx) => (
              <span key={idx} className="font-medium mt-0.5">
                {t(`warn.${w.code}`, w.vars)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Storage full alert */}
      {storageFull && (
        <div role="alert" className="p-3 bg-error-container/40 text-error text-xs font-bold rounded-xl border border-error">
          {t('report.storageFull')}
        </div>
      )}

      {/* Post-save notification */}
      {savedNotice && (
        <div className="p-4 bg-white rounded-2xl border border-[#43ab68] space-y-2 shadow-sm text-center">
          <div className="w-10 h-10 rounded-full bg-[#90f8ad]/40 text-[#005228] flex items-center justify-center mx-auto font-bold text-lg">
            ✓
          </div>
          <h3 className="font-bold text-sm text-on-surface">
            {t('report.savedNotification', { time: savedNotice.time })}
          </h3>
          <p className="text-xs text-on-surface-variant">
            {t('report.pendingCountNotice', { count: savedNotice.eventIds.length })}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-2 min-h-[44px] px-6 py-2 bg-primary-container text-white rounded-xl font-bold text-xs shadow hover:opacity-95 cursor-pointer"
          >
            Done — Return Home
          </button>
        </div>
      )}

      {!savedNotice && (
        <form onSubmit={handleSaveAttempt} className="space-y-5">
          {/* SECTION 1: HEADCOUNT */}
          <section className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                {t('report.headcountSection')}
              </h2>
            </div>

            <div className="flex flex-col items-center py-2 text-center">
              <span className="text-xs font-semibold text-on-surface-variant mb-2">
                Total Registered Evacuees
              </span>
              <div className="w-full">
                <Stepper
                  id="field-headcount"
                  label=""
                  unit="people"
                  value={form.headcount}
                  onChange={(val) => updateField('headcount', val)}
                  isCopied={copiedFields.headcount}
                  error={errors.headcount ? t(errors.headcount) : null}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-surface-container">
              <Stepper
                id="field-capacity"
                label={t('report.capacityLabel')}
                unit={t('report.capacityUnit')}
                value={form.capacity}
                onChange={(val) => updateField('capacity', val)}
                isCopied={copiedFields.capacity}
                error={errors.capacity ? t(errors.capacity) : null}
              />
            </div>
          </section>

          {/* SECTION 2: VULNERABLE GROUPS */}
          <section className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                {t('report.vulnerableSection')}
              </h2>
              <span className="text-[11px] font-semibold text-on-surface-variant">
                Counts only, no names
              </span>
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

          {/* SECTION 3: STOCK */}
          <section className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-4">
            <h2 className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
              {t('report.stockSection')}
            </h2>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold text-on-surface flex items-center gap-1.5">
                  <span className="text-blue-600">💧</span> {t('report.waterStockLabel')}
                </span>
                {getDaysLeft('water') && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    {getDaysLeft('water')}
                  </span>
                )}
              </div>
              <Stepper
                id="stock-water"
                label=""
                unit={t('report.unitPersonDays')}
                value={form.stock.water}
                onChange={(val) => updateField('stock.water', val)}
                isCopied={copiedFields['stock.water']}
                error={errors['stock.water'] ? t(errors['stock.water']) : null}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold text-on-surface flex items-center gap-1.5">
                  <span className="text-amber-600">🍲</span> {t('report.foodStockLabel')}
                </span>
                {getDaysLeft('food') && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    {getDaysLeft('food')}
                  </span>
                )}
              </div>
              <Stepper
                id="stock-food"
                label=""
                unit={t('report.unitPersonDays')}
                value={form.stock.food}
                onChange={(val) => updateField('stock.food', val)}
                isCopied={copiedFields['stock.food']}
                error={errors['stock.food'] ? t(errors['stock.food']) : null}
              />
            </div>

            <Stepper
              id="stock-medicine"
              label={`💊 ${t('report.medicineStockLabel')}`}
              unit={t('report.unitKits')}
              value={form.stock.medicine}
              onChange={(val) => updateField('stock.medicine', val)}
              isCopied={copiedFields['stock.medicine']}
              error={errors['stock.medicine'] ? t(errors['stock.medicine']) : null}
            />

            <Stepper
              id="stock-blankets"
              label={`🛏️ ${t('report.blanketsStockLabel')}`}
              unit={t('report.unitPieces')}
              value={form.stock.blankets}
              onChange={(val) => updateField('stock.blankets', val)}
              isCopied={copiedFields['stock.blankets']}
              error={errors['stock.blankets'] ? t(errors['stock.blankets']) : null}
            />
          </section>

          {/* SECTION 4: REQUEST SUPPLIES */}
          <section className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-4">
            <h2 className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">
              {t('report.requestsSection')}
            </h2>

            {/* Select Item Chips */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-on-surface-variant">
                Select Item
              </span>
              <div className="flex flex-wrap gap-2">
                {ITEMS.map((item) => {
                  const isSelected = selectedReqItem === item;
                  const isRequested = Boolean(form.requests[item]?.on);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setSelectedReqItem(item);
                        if (!form.requests[item]?.on) {
                          updateField(`requests.${item}.on`, true);
                        }
                      }}
                      className={`px-4 py-2 rounded-full text-xs font-bold transition cursor-pointer capitalize flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-primary-container text-white shadow-xs'
                          : isRequested
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      <span>{item}</span>
                      {isRequested && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-600"></span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected item controls */}
            <div className="pt-2 border-t border-surface-container space-y-4">
              <Stepper
                id={`request-qty-${selectedReqItem}`}
                label={`Quantity Requested (${selectedReqItem})`}
                value={currentReq.quantity_needed}
                min={1}
                onChange={(val) => updateField(`requests.${selectedReqItem}.quantity_needed`, val)}
                error={
                  errors[`requests.${selectedReqItem}.quantity_needed`]
                    ? t(errors[`requests.${selectedReqItem}.quantity_needed`])
                    : null
                }
              />

              {/* Urgency Level */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  Urgency Level
                </span>
                <div className="grid grid-cols-4 gap-1.5 p-1 bg-surface-container rounded-xl">
                  {['low', 'medium', 'high', 'critical'].map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => updateField(`requests.${selectedReqItem}.urgency`, u)}
                      className={`py-2 text-xs font-bold rounded-lg transition capitalize cursor-pointer ${
                        currentReq.urgency === u
                          ? u === 'critical'
                            ? 'bg-error text-white shadow-xs'
                            : u === 'high'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-white text-primary-container shadow-xs'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              {/* Medical emergency toggle */}
              <label className="flex items-center justify-between p-3 rounded-xl bg-surface-container/60 cursor-pointer">
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-on-surface">
                    Medical emergency
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    Alert field dispatch clinic
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(currentReq.medical_flag)}
                  onChange={(e) => updateField(`requests.${selectedReqItem}.medical_flag`, e.target.checked)}
                  className="w-5 h-5 accent-primary cursor-pointer"
                />
              </label>
            </div>
          </section>

          {/* 5. BOTTOM ACTIONS */}
          <div className="flex flex-col gap-3 pt-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSameAsLast}
                disabled={!hasEarlierReport}
                className="flex-1 min-h-[48px] px-3 py-2.5 rounded-xl border border-surface-container-high bg-white text-primary-container font-semibold text-xs hover:bg-surface-container disabled:opacity-40 transition cursor-pointer"
              >
                Same as last report
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="flex-[2] min-h-[48px] px-6 py-2.5 rounded-xl bg-primary-container text-white font-bold text-sm shadow hover:opacity-95 active:scale-[0.99] disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                </svg>
                <span>{submitting ? t('report.savingBtn') : t('report.saveBtn')}</span>
              </button>
            </div>

            <p className="text-[11px] text-center text-on-surface-variant">
              Saved on this phone. It will be sent when you have signal.
            </p>
          </div>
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
              <h3 className="text-base font-bold text-on-surface flex items-center gap-2">
                <span className="text-amber-600">⚠️</span>
                <span>{t('report.saveConfirmTitle')}</span>
              </h3>
              <p className="text-xs text-on-surface-variant mt-1">{t('report.saveConfirmDesc')}</p>
            </div>

            <div className="space-y-2 bg-[#fff4e5] p-3 rounded-xl border border-amber-200">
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
                className="w-full min-h-[48px] px-4 py-2 bg-primary-container text-white font-bold text-sm rounded-xl shadow hover:opacity-95 cursor-pointer"
              >
                {t('report.saveAnyway')}
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmSheet(false)}
                className="w-full min-h-[48px] px-4 py-2 bg-surface-container text-on-surface font-semibold text-sm rounded-xl hover:bg-surface-container-high cursor-pointer"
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
