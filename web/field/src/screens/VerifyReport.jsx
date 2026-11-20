// src/screens/VerifyReport.jsx
// Purpose: Verification report screen for volunteer reporting camp status outcomes
// Owner: Person B

import React, { useState, useEffect, useRef } from 'react';
import Stepper from '../components/Stepper.jsx';
import { db } from '../db/db.js';
import { enqueue } from '../sync/outbox.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { t } from '../i18n/index.js';
import { newId } from '../lib/uuid.js';
import { PHOTO_TAGS } from '../lib/observation.js';
import { downscaleToJpeg } from '../lib/photo.js';
import { plausibilityWarnings, UNIT_FOR_ITEM, ITEMS } from '../lib/campReport.js';
import {
  validateVerification,
  buildVerificationEvent,
} from '../lib/tasks.js';

export default function VerifyReport({ session, task, onBack, onComplete }) {
  const { fix } = useGeolocation();

  // Form state
  const [outcome, setOutcome] = useState('confirmed'); // 'confirmed' | 'differs' | 'unreachable'

  // Observed state for 'differs'
  const [headcount, setHeadcount] = useState(null);
  const [vulnerable, setVulnerable] = useState({ elderly: null, children: null, medical: null });
  const [stock, setStock] = useState({ water: null, food: null, medicine: null, blankets: null });

  // Photo & Note state
  const [photoBlob, setPhotoBlob] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoSizeText, setPhotoSizeText] = useState('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [photoTags, setPhotoTags] = useState([]);
  const [note, setNote] = useState('');

  // Cached camp record for plausibility checks
  const [cachedCamp, setCachedCamp] = useState(null);

  // Plausibility confirmation dialog
  const [activeWarnings, setActiveWarnings] = useState([]);
  const [showConfirmSheet, setShowConfirmSheet] = useState(false);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState({});

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  // Load cached camp from stateCache for plausibility comparisons
  useEffect(() => {
    async function loadCamp() {
      try {
        const campsRow = await db.stateCache.get('camps');
        if (campsRow?.data && Array.isArray(campsRow.data)) {
          const match = campsRow.data.find((c) => c.camp_id === task.camp_id);
          if (match) setCachedCamp(match);
        }
      } catch {
        // Ignore read errors
      }
    }
    loadCamp();
  }, [task.camp_id]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  // Photo handlers
  const handlePhotoSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setIsProcessingPhoto(true);
    setPhotoError(null);

    try {
      const downscaled = await downscaleToJpeg(file);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      const url = URL.createObjectURL(downscaled);
      setPhotoBlob(downscaled);
      setPhotoPreview(url);
      setPhotoSizeText(`${Math.round(downscaled.size / 1024)} KB`);
    } catch (err) {
      if (err.message === 'photo_too_large') {
        setPhotoError(t('obs.photoTooLarge'));
      } else {
        setPhotoError(t('obs.photoUnreadable'));
      }
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoBlob(null);
    setPhotoPreview(null);
    setPhotoSizeText('');
    setPhotoError(null);
    setPhotoTags([]);
  };

  const handleToggleTag = (tag) => {
    setPhotoTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Build form object for validation and event creation
  const buildCurrentForm = () => {
    return {
      outcome,
      observed:
        outcome === 'differs'
          ? {
              headcount,
              vulnerable_counts: vulnerable,
              stock,
            }
          : undefined,
      photo_tags: photoTags,
      note,
    };
  };

  const executeSave = async () => {
    setSubmitting(true);
    try {
      const form = buildCurrentForm();
      const photoId = photoBlob ? newId() : null;
      const event = buildVerificationEvent({
        session,
        fix,
        task,
        form,
        photoId,
      });

      await enqueue(event, { photo: photoBlob });
      onComplete();
    } catch (err) {
      setFormErrors({ submit: err.message || 'Failed to save verification' });
      setSubmitting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setFormErrors({});

    const form = buildCurrentForm();
    const validation = validateVerification(form);
    if (!validation.valid) {
      const errors = {};
      if (validation.errors.includes('outcome_required')) {
        errors.outcome = t('verify.outcomeRequired');
      }
      if (validation.errors.includes('observed_values_required')) {
        errors.observed = t('verify.observedRequired');
      }
      if (validation.errors.includes('note_too_long')) {
        errors.note = t('errors.note_too_long');
      }
      setFormErrors(errors);
      return;
    }

    // For outcome 'differs', check plausibility warnings against cached camp record
    if (outcome === 'differs') {
      const syntheticForm = {
        headcount,
        capacity: cachedCamp?.capacity || null,
        vulnerable,
        stock,
        requests: {},
      };
      const warnings = plausibilityWarnings(syntheticForm, cachedCamp);
      if (warnings.length > 0) {
        setActiveWarnings(warnings);
        setShowConfirmSheet(true);
        return;
      }
    }

    executeSave();
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 pb-20">
      {/* Top Bar */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('tasks.title')}</span>
        </button>
        <span className="text-xs font-mono text-gray-500">{task.task_id}</span>
      </div>

      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t('verify.title')}</h2>
        <p className="text-sm font-semibold text-sky-900 mt-0.5">
          {task.camp_name || task.camp_id}
        </p>
        {task.reason && (
          <p className="text-xs text-gray-600 bg-gray-50 p-2 rounded border border-gray-200 mt-2">
            <span className="font-semibold block text-gray-700">{t('verify.reasonHeading')}:</span>
            {task.reason}
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* OUTCOME SELECTION */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
          <label className="block text-sm font-bold text-gray-800">
            {t('verify.selectOutcome')}
          </label>

          <div className="space-y-2">
            {/* 1. Confirmed */}
            <button
              type="button"
              onClick={() => {
                setOutcome('confirmed');
                setFormErrors({});
              }}
              className={`w-full min-h-[56px] p-3 text-left rounded-xl border transition cursor-pointer flex items-start gap-3 ${
                outcome === 'confirmed'
                  ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-400 text-emerald-950 font-semibold'
                  : 'border-gray-200 bg-gray-50 text-gray-800'
              }`}
            >
              <span className="text-xl">✅</span>
              <div>
                <div className="text-sm font-bold">{t('verify.confirmed')}</div>
                <div className="text-xs text-gray-600 mt-0.5">{t('verify.confirmedDesc')}</div>
              </div>
            </button>

            {/* 2. Differs */}
            <button
              type="button"
              onClick={() => {
                setOutcome('differs');
                setFormErrors({});
              }}
              className={`w-full min-h-[56px] p-3 text-left rounded-xl border transition cursor-pointer flex items-start gap-3 ${
                outcome === 'differs'
                  ? 'border-amber-600 bg-amber-50 ring-2 ring-amber-400 text-amber-950 font-semibold'
                  : 'border-gray-200 bg-gray-50 text-gray-800'
              }`}
            >
              <span className="text-xl">⚠️</span>
              <div>
                <div className="text-sm font-bold">{t('verify.differs')}</div>
                <div className="text-xs text-gray-600 mt-0.5">{t('verify.differsDesc')}</div>
              </div>
            </button>

            {/* 3. Unreachable */}
            <button
              type="button"
              onClick={() => {
                setOutcome('unreachable');
                setFormErrors({});
              }}
              className={`w-full min-h-[56px] p-3 text-left rounded-xl border transition cursor-pointer flex items-start gap-3 ${
                outcome === 'unreachable'
                  ? 'border-rose-600 bg-rose-50 ring-2 ring-rose-400 text-rose-950 font-semibold'
                  : 'border-gray-200 bg-gray-50 text-gray-800'
              }`}
            >
              <span className="text-xl">⛔</span>
              <div>
                <div className="text-sm font-bold">{t('verify.unreachable')}</div>
                <div className="text-xs text-gray-600 mt-0.5">{t('verify.unreachableDesc')}</div>
              </div>
            </button>
          </div>
          {formErrors.outcome && <p className="text-xs text-rose-600">{formErrors.outcome}</p>}
        </div>

        {/* OBSERVED VALUES (Only for outcome 'differs') */}
        {outcome === 'differs' && (
          <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-5">
            <div>
              <h3 className="text-sm font-bold text-gray-800">{t('verify.observedSection')}</h3>
              <p className="text-xs text-gray-500 mt-0.5">{t('verify.observedBlankHint')}</p>
            </div>

            {/* Privacy notice */}
            <div className="p-3 bg-amber-50 border border-amber-200 text-xs text-amber-900 rounded-lg">
              🛡️ {t('report.countsOnly')}
            </div>

            {formErrors.observed && (
              <p className="text-xs text-rose-600 font-bold bg-rose-50 p-2 rounded border border-rose-200">
                {formErrors.observed}
              </p>
            )}

            {/* Headcount */}
            <div className="space-y-1">
              <label className="block text-xs font-bold text-gray-700">
                {t('report.headcountLabel')}
              </label>
              <Stepper
                value={headcount}
                onChange={setHeadcount}
                min={0}
                max={10000}
                unit="people"
                placeholder={t('verify.notObserved')}
              />
            </div>

            {/* Vulnerable Counts */}
            <div className="space-y-3 pt-2 border-t border-gray-100">
              <span className="block text-xs font-bold text-gray-700">
                {t('report.vulnerableSection')}
              </span>
              <div className="space-y-2">
                <Stepper
                  value={vulnerable.elderly}
                  onChange={(v) => setVulnerable((prev) => ({ ...prev, elderly: v }))}
                  min={0}
                  unit={t('report.elderlyLabel')}
                  placeholder={t('verify.notObserved')}
                />
                <Stepper
                  value={vulnerable.children}
                  onChange={(v) => setVulnerable((prev) => ({ ...prev, children: v }))}
                  min={0}
                  unit={t('report.childrenLabel')}
                  placeholder={t('verify.notObserved')}
                />
                <Stepper
                  value={vulnerable.medical}
                  onChange={(v) => setVulnerable((prev) => ({ ...prev, medical: v }))}
                  min={0}
                  unit={t('report.medicalLabel')}
                  placeholder={t('verify.notObserved')}
                />
              </div>
            </div>

            {/* Stock per item */}
            <div className="space-y-3 pt-2 border-t border-gray-100">
              <span className="block text-xs font-bold text-gray-700">
                {t('report.stockSection')}
              </span>
              <div className="space-y-2">
                {ITEMS.map((item) => {
                  const getUnitLabel = (i) => {
                    if (i === 'water' || i === 'food') return 'person-days';
                    if (i === 'medicine') return 'kits';
                    return 'pieces';
                  };
                  return (
                    <div key={item} className="space-y-1">
                      <span className="text-xs font-medium text-gray-600 capitalize">
                        {item} ({getUnitLabel(item)})
                      </span>
                      <Stepper
                        value={stock[item]}
                        onChange={(v) => setStock((prev) => ({ ...prev, [item]: v }))}
                        min={0}
                        unit={getUnitLabel(item)}
                        placeholder={t('verify.notObserved')}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PHOTO EVIDENCE */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
              <span>📷</span>
              <span>{t('verify.photoSection')}</span>
            </h3>
            {photoBlob && (
              <span className="text-xs font-mono font-medium text-sky-800">
                {photoSizeText}
              </span>
            )}
          </div>

          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            🛡️ {t('obs.noFaces')}
          </div>

          <input
            type="file"
            ref={cameraInputRef}
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handlePhotoSelected}
          />
          <input
            type="file"
            ref={galleryInputRef}
            accept="image/*"
            className="hidden"
            onChange={handlePhotoSelected}
          />

          {!photoBlob ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isProcessingPhoto}
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2 border border-gray-300 rounded-xl bg-gray-50 hover:bg-gray-100 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2 text-xs font-semibold text-gray-800"
              >
                <span>📸</span>
                <span>{t('obs.photoCamera')}</span>
              </button>

              <button
                type="button"
                disabled={isProcessingPhoto}
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2 border border-gray-300 rounded-xl bg-gray-50 hover:bg-gray-100 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2 text-xs font-semibold text-gray-800"
              >
                <span>🖼️</span>
                <span>{t('obs.photoGallery')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="rounded-lg overflow-hidden border border-gray-200 bg-gray-100 aspect-video max-h-48 flex items-center justify-center">
                <img
                  src={photoPreview}
                  alt="Verification evidence"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-rose-700 hover:text-rose-900 cursor-pointer flex items-center gap-1"
                >
                  <span>🗑️</span>
                  <span>{t('obs.removePhoto')}</span>
                </button>
              </div>
            </div>
          )}

          {isProcessingPhoto && (
            <div className="p-2.5 bg-sky-50 border border-sky-200 text-sky-900 rounded-lg text-xs flex items-center gap-2">
              <span className="animate-spin">⏳</span>
              <span>{t('obs.downscaling')}</span>
            </div>
          )}

          {photoError && (
            <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded border border-rose-200">
              {photoError}
            </p>
          )}

          {/* Photo tag chips (allowed for all verification outcomes) */}
          <div className="pt-2 border-t border-gray-100 space-y-1.5">
            <span className="block text-xs font-bold text-gray-700">
              {t('obs.tagsSection')}
            </span>
            <div className="flex flex-wrap gap-2">
              {PHOTO_TAGS.map((tag) => {
                const isChecked = photoTags.includes(tag);
                const getTagLabel = (tg) => {
                  if (tg === 'road_flooded') return t('obs.tagRoadFlooded');
                  if (tg === 'road_blocked') return t('obs.tagRoadBlocked');
                  if (tg === 'camp_damaged') return t('obs.tagCampDamaged');
                  return t('obs.tagSuppliesLow');
                };

                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer flex items-center gap-1.5 ${
                      isChecked
                        ? 'border-sky-600 bg-sky-600 text-white shadow-sm'
                        : 'border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {isChecked && <span>✓</span>}
                    <span>{getTagLabel(tag)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* OPTIONAL FIELD NOTE */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-2">
          <label htmlFor="verify-note" className="block text-xs font-bold text-gray-700">
            {t('verify.noteLabel')}
          </label>
          <textarea
            id="verify-note"
            rows={3}
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('verify.notePlaceholder')}
            className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-sky-500 font-sans"
          />
          <div className="text-right text-[11px] text-gray-400">
            {note.length}/280
          </div>
          {formErrors.note && <p className="text-xs text-rose-600">{formErrors.note}</p>}
        </div>

        {formErrors.submit && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg">
            {formErrors.submit}
          </div>
        )}

        {/* SUBMIT BUTTON */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting || isProcessingPhoto}
            className="w-full min-h-[54px] px-4 py-3 rounded-xl bg-gradient-to-r from-sky-700 to-sky-800 text-white font-bold text-base shadow-md hover:from-sky-800 hover:to-sky-900 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>{t('verify.savingBtn')}</span>
              </>
            ) : (
              <span>{t('verify.saveBtn')}</span>
            )}
          </button>
        </div>
      </form>

      {/* PLAUSIBILITY CONFIRMATION MODAL / SHEET */}
      {showConfirmSheet && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-xs"
        >
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-4 shadow-xl border border-gray-200">
            <div>
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <span>⚠️</span>
                <span>{t('verify.confirmSheetTitle')}</span>
              </h3>
              <p className="text-xs text-gray-600 mt-1">{t('verify.confirmSheetDesc')}</p>
            </div>

            <div className="max-h-48 overflow-y-auto space-y-2 p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-950">
              {activeWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <span className="text-amber-700">•</span>
                  <span>{w.text || w.code}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmSheet(false)}
                className="min-h-[48px] px-3 py-2 border border-gray-300 rounded-xl font-semibold text-xs text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                {t('verify.goBack')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmSheet(false);
                  executeSave();
                }}
                className="min-h-[48px] px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow cursor-pointer"
              >
                {t('verify.saveAnyway')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
