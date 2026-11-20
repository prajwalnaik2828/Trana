// src/screens/VerifyReport.jsx
// Purpose: Verification report screen matching mobile design target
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
import { plausibilityWarnings } from '../lib/campReport.js';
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

  useEffect(() => {
    async function loadCamp() {
      try {
        const campsRow = await db.stateCache.get('camps');
        if (campsRow?.data && Array.isArray(campsRow.data)) {
          const match = campsRow.data.find((c) => c.camp_id === task.camp_id);
          if (match) {
            setCachedCamp(match);
            if (headcount === null && match.headcount) {
              setHeadcount(match.headcount);
            }
          }
        }
      } catch {
        // ignore
      }
    }
    loadCamp();
  }, [task.camp_id]);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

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

  const reportedHeadcount = cachedCamp?.headcount ?? 300;
  const reportedWaterDays = cachedCamp?.stock?.water?.days_left ?? 1.0;

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 py-4">
      {/* 1. CAMP SUMMARY CARD */}
      <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary-container shrink-0 mt-0.5">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div className="flex flex-col min-w-0">
          <h3 className="font-bold text-base text-on-surface">
            {task.camp_name || task.camp_id}
          </h3>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Reported {reportedHeadcount} people and {reportedWaterDays} day of water
          </p>
          <span className="text-[11px] font-semibold text-primary-container mt-1">
            {task.reason || 'Verification assignment'}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* 2. WHAT DID YOU FIND? */}
        <div className="space-y-2">
          <span className="text-base font-extrabold text-on-surface block">
            What did you find?
          </span>

          <div className="space-y-2.5">
            {/* Confirmed */}
            <button
              type="button"
              onClick={() => {
                setOutcome('confirmed');
                setFormErrors({});
              }}
              className={`w-full p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between text-left ${
                outcome === 'confirmed'
                  ? 'border-emerald-600 bg-emerald-50/70 shadow-xs'
                  : 'border-surface-container-high bg-white hover:border-surface-container-highest'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-800 shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <span className="block font-bold text-on-surface text-sm">Confirmed</span>
                  <span className="block text-xs text-on-surface-variant">Report matches actual site</span>
                </div>
              </div>
              <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${outcome === 'confirmed' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-surface-container-highest'}`}>
                {outcome === 'confirmed' && <span>✓</span>}
              </div>
            </button>

            {/* Differs */}
            <button
              type="button"
              onClick={() => {
                setOutcome('differs');
                setFormErrors({});
              }}
              className={`w-full p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between text-left ${
                outcome === 'differs'
                  ? 'border-amber-600 bg-amber-50/70 shadow-xs'
                  : 'border-surface-container-high bg-white hover:border-surface-container-highest'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
                  <span className="font-bold text-base">≠</span>
                </div>
                <div>
                  <span className="block font-bold text-on-surface text-sm">Differs</span>
                  <span className="block text-xs text-on-surface-variant">Headcount or water needs adjust</span>
                </div>
              </div>
              <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${outcome === 'differs' ? 'border-amber-600 bg-amber-600 text-white' : 'border-surface-container-highest'}`}>
                {outcome === 'differs' && <span>✓</span>}
              </div>
            </button>

            {/* Could not reach */}
            <button
              type="button"
              onClick={() => {
                setOutcome('unreachable');
                setFormErrors({});
              }}
              className={`w-full p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between text-left ${
                outcome === 'unreachable'
                  ? 'border-rose-600 bg-rose-50/70 shadow-xs'
                  : 'border-surface-container-high bg-white hover:border-surface-container-highest'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-rose-100 flex items-center justify-center text-rose-800 shrink-0">
                  <span className="font-bold text-sm">✕</span>
                </div>
                <div>
                  <span className="block font-bold text-on-surface text-sm">Could not reach</span>
                  <span className="block text-xs text-on-surface-variant">Route blocked or submerged</span>
                </div>
              </div>
              <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${outcome === 'unreachable' ? 'border-rose-600 bg-rose-600 text-white' : 'border-surface-container-highest'}`}>
                {outcome === 'unreachable' && <span>✓</span>}
              </div>
            </button>
          </div>
        </div>

        {/* 3. DIFFERS SECTION */}
        {outcome === 'differs' && (
          <div className="space-y-4">
            {/* Total Headcount */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <Stepper
                id="diff-headcount"
                label="Total Headcount"
                reportedValue={reportedHeadcount}
                value={headcount}
                onChange={setHeadcount}
                unit="people"
              />
            </div>

            {/* Vulnerable Groups */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block">
                Vulnerable Groups
              </span>
              <Stepper
                id="diff-elderly"
                label="Elderly"
                reportedValue={cachedCamp?.vulnerable?.elderly ?? 25}
                value={vulnerable.elderly}
                onChange={(val) => setVulnerable((prev) => ({ ...prev, elderly: val }))}
              />
              <Stepper
                id="diff-children"
                label="Children"
                reportedValue={cachedCamp?.vulnerable?.children ?? 70}
                value={vulnerable.children}
                onChange={(val) => setVulnerable((prev) => ({ ...prev, children: val }))}
              />
              <Stepper
                id="diff-medical"
                label="Medical"
                reportedValue={cachedCamp?.vulnerable?.medical ?? 2}
                value={vulnerable.medical}
                onChange={(val) => setVulnerable((prev) => ({ ...prev, medical: val }))}
              />
            </div>

            {/* Essential Supplies */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block">
                Essential Supplies
              </span>
              <Stepper
                id="diff-water"
                label="Water (person-days)"
                reportedValue={cachedCamp?.stock?.water?.quantity ?? 300}
                value={stock.water}
                onChange={(val) => setStock((prev) => ({ ...prev, water: val }))}
              />
              <Stepper
                id="diff-food"
                label="Food (person-days)"
                reportedValue={cachedCamp?.stock?.food?.quantity ?? 300}
                value={stock.food}
                onChange={(val) => setStock((prev) => ({ ...prev, food: val }))}
              />
              <Stepper
                id="diff-medicine"
                label="Medicine (kits)"
                reportedValue={cachedCamp?.stock?.medicine?.quantity ?? 12}
                value={stock.medicine}
                onChange={(val) => setStock((prev) => ({ ...prev, medicine: val }))}
              />
              <Stepper
                id="diff-blankets"
                label="Blankets (pieces)"
                reportedValue={cachedCamp?.stock?.blankets?.quantity ?? 120}
                value={stock.blankets}
                onChange={(val) => setStock((prev) => ({ ...prev, blankets: val }))}
              />
            </div>

            {/* Field Evidence */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider block">
                Field Evidence
              </span>

              {!photoPreview ? (
                <div className="flex gap-2">
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={isProcessingPhoto}
                    className="w-full min-h-[96px] rounded-2xl border-2 border-dashed border-surface-container-highest bg-surface-container/30 hover:bg-surface-container flex flex-col items-center justify-center gap-1.5 text-on-surface-variant transition cursor-pointer"
                  >
                    <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                      <circle cx="12" cy="13" r="4" strokeWidth="2" />
                    </svg>
                    <span className="text-xs font-bold text-on-surface">Photo</span>
                  </button>
                </div>
              ) : (
                <div className="relative rounded-2xl overflow-hidden border border-surface-container-high bg-surface-container flex items-center justify-center max-h-56">
                  <img src={photoPreview} alt="Verification preview" className="w-full h-auto max-h-56 object-cover" />
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center font-bold text-sm hover:bg-black/80 cursor-pointer"
                  >
                    ✕
                  </button>
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-mono">
                    {photoSizeText}
                  </span>
                </div>
              )}

              {/* Tag chips */}
              <div className="flex flex-wrap gap-2 pt-1">
                {PHOTO_TAGS.map((tag) => {
                  const isSelected = photoTags.includes(tag);
                  const tagLabels = {
                    road_flooded: 'Road flooded',
                    road_blocked: 'Road blocked',
                    camp_damaged: 'Camp damaged',
                    supplies_low: 'Supplies low',
                  };
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleTag(tag)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      {isSelected && <span>✓</span>}
                      <span>{tagLabels[tag] || tag.replace('_', ' ')}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Note */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-1.5">
              <div className="flex items-center justify-between text-xs text-on-surface-variant">
                <label htmlFor="verify-note" className="font-bold">Note (optional)</label>
                <span>{note.length} / 280</span>
              </div>
              <textarea
                id="verify-note"
                maxLength={280}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add details..."
                className="w-full p-3 text-xs border border-surface-container-high rounded-xl bg-surface-container/30 focus:outline-none focus:border-primary-container"
              />
              {formErrors.note && (
                <span className="text-xs text-error font-medium block">{formErrors.note}</span>
              )}
            </div>
          </div>
        )}

        {/* 4. SUBMIT BUTTON */}
        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[50px] px-6 py-3.5 rounded-xl bg-primary-container text-white font-bold text-base shadow hover:opacity-95 active:scale-[0.99] disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{submitting ? 'Submitting...' : 'Submit verification'}</span>
          </button>
          <p className="text-[11px] text-center text-on-surface-variant">
            Saved on this phone. It will be sent when you have signal.
          </p>
        </div>
      </form>

      {/* Confirmation dialog for warnings */}
      {showConfirmSheet && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-2xl space-y-4">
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
                className="w-full min-h-[46px] px-4 py-2 bg-primary-container text-white font-bold text-sm rounded-xl shadow hover:opacity-95 cursor-pointer"
              >
                {t('report.saveAnyway')}
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmSheet(false)}
                className="w-full min-h-[46px] px-4 py-2 bg-surface-container text-on-surface font-semibold text-sm rounded-xl hover:bg-surface-container-high cursor-pointer"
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
