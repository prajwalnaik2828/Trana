// src/screens/Observation.jsx
// Purpose: Field observation screen for reporting road blockage, flood water levels, and photo evidence
// Owner: Person B

import React, { useState, useEffect, useRef } from 'react';
import { db } from '../db/db.js';
import { enqueue } from '../sync/outbox.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { t } from '../i18n/index.js';
import { newId } from '../lib/uuid.js';
import { ROAD_IDS, SECTOR_IDS } from '../data/demoIds.js';
import {
  ROAD_STATUSES,
  WATER_LEVELS,
  PHOTO_TAGS,
  validateRoadObservation,
  validateWaterObservation,
  buildRoadEvent,
  buildWaterEvent,
} from '../lib/observation.js';
import { downscaleToJpeg } from '../lib/photo.js';

export default function Observation({ session, onBack }) {
  const { fix } = useGeolocation();
  const { storageFull } = useOnlineStatus();

  // Mode: 'road' | 'water'
  const [obsType, setObsType] = useState('road');

  // Road status state
  const [roadId, setRoadId] = useState(ROAD_IDS[0]?.id || '');
  const [roadStatus, setRoadStatus] = useState('');

  // Water level state
  const [sectorId, setSectorId] = useState(SECTOR_IDS[0]?.id || '');
  const [waterLevel, setWaterLevel] = useState('');

  // Photo state
  const [photoBlob, setPhotoBlob] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoSizeText, setPhotoSizeText] = useState('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [photoTags, setPhotoTags] = useState([]);

  // Form submission state
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState({});
  const [savedNotice, setSavedNotice] = useState(null);

  // File input refs
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  // Roads and sectors lists
  const [roadsList, setRoadsList] = useState(ROAD_IDS);
  const [sectorsList, setSectorsList] = useState(SECTOR_IDS);

  useEffect(() => {
    let cancelled = false;
    async function loadCachedLocations() {
      try {
        const cachedRoads = await db.stateCache.get('roads');
        if (!cancelled && cachedRoads?.data && Array.isArray(cachedRoads.data)) {
          setRoadsList(cachedRoads.data);
          if (cachedRoads.data[0]?.id) setRoadId(cachedRoads.data[0].id);
        }
        const cachedSectors = await db.stateCache.get('sectors');
        if (!cancelled && cachedSectors?.data && Array.isArray(cachedSectors.data)) {
          setSectorsList(cachedSectors.data);
          if (cachedSectors.data[0]?.id) setSectorId(cachedSectors.data[0].id);
        }
      } catch {
        // Fallback
      }
    }
    loadCachedLocations();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }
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
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }
      const previewUrl = URL.createObjectURL(downscaled);
      setPhotoBlob(downscaled);
      setPhotoPreview(previewUrl);
      const sizeKb = Math.round(downscaled.size / 1024);
      setPhotoSizeText(`${sizeKb} KB`);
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
    if (photoPreview) {
      URL.revokeObjectURL(photoPreview);
    }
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSavedNotice(null);

    if (obsType === 'road') {
      const validation = validateRoadObservation({
        roadId,
        status: roadStatus,
        tags: photoTags,
      });
      if (!validation.valid) {
        const newErrors = {};
        if (!roadId) newErrors.road = t('obs.roadRequired');
        if (!roadStatus) newErrors.status = t('obs.statusRequired');
        setErrors(newErrors);
        return;
      }
    } else {
      const validation = validateWaterObservation({
        sectorId,
        level: waterLevel,
      });
      if (!validation.valid) {
        const newErrors = {};
        if (!sectorId) newErrors.sector = t('obs.sectorRequired');
        if (!waterLevel) newErrors.level = t('obs.levelRequired');
        setErrors(newErrors);
        return;
      }
    }

    setSubmitting(true);
    try {
      const photoId = photoBlob ? newId() : null;
      let event;

      if (obsType === 'road') {
        event = buildRoadEvent({
          session,
          fix,
          roadId,
          status: roadStatus,
          tags: photoTags,
          photoId,
        });
      } else {
        event = buildWaterEvent({
          session,
          fix,
          sectorId,
          level: waterLevel,
          photoId,
        });
      }

      await enqueue(event, { photo: photoBlob });

      const pendingCount = await db.outbox.count();
      setSavedNotice({
        time: new Date().toLocaleTimeString(),
        count: pendingCount,
        hasPhoto: Boolean(photoBlob),
      });

      setRoadStatus('');
      setWaterLevel('');
      handleRemovePhoto();
    } catch (err) {
      setErrors({ submit: err.message || 'Failed to save observation' });
    } finally {
      setSubmitting(false);
    }
  };

  const depthDetails = {
    ankle: { label: 'Ankle', desc: 'Ground surface water', level: '10-15 cm' },
    knee: { label: 'Knee', desc: 'Lower leg submersion', level: '40-50 cm' },
    waist: { label: 'Waist', desc: 'Mid-body height', level: '90-100 cm' },
    chest: { label: 'Chest', desc: 'Deep body level', level: '130-140 cm' },
    above_chest: { label: 'Above chest', desc: 'High water mark', level: '> 150 cm' },
  };

  const roadConditions = [
    {
      key: 'open',
      title: 'Open',
      desc: 'Clear to pass',
      color: 'text-emerald-700 bg-emerald-500/10 border-emerald-500/30',
      icon: (
        <svg className="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
        </svg>
      ),
    },
    {
      key: 'blocked',
      title: 'Blocked',
      desc: 'Cannot pass',
      color: 'text-rose-700 bg-rose-500/10 border-rose-500/30',
      icon: (
        <svg className="w-5 h-5 text-rose-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
        </svg>
      ),
    },
    {
      key: 'flooded',
      title: 'Flooded',
      desc: 'Water on road',
      color: 'text-blue-700 bg-blue-500/10 border-blue-500/30',
      icon: (
        <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 15a4 4 0 004 4h10a4 4 0 004-4M3 9a4 4 0 014-4h10a4 4 0 014 4" />
        </svg>
      ),
    },
    {
      key: 'unknown',
      title: 'Unknown',
      desc: 'Not checked',
      color: 'text-stone-700 bg-stone-500/10 border-stone-500/30',
      icon: (
        <svg className="w-5 h-5 text-stone-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01" />
        </svg>
      ),
    },
  ];

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 py-4">
      {/* 1. SEGMENTED TAB SWITCHER */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-surface-container rounded-2xl border border-surface-container-high">
        <button
          type="button"
          onClick={() => {
            setObsType('road');
            setErrors({});
            setSavedNotice(null);
          }}
          className={`py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
            obsType === 'road'
              ? 'bg-primary-container text-white shadow-xs'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
          <span>Road</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setObsType('water');
            setErrors({});
            setSavedNotice(null);
          }}
          className={`py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
            obsType === 'water'
              ? 'bg-primary-container text-white shadow-xs'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          <span>Water level</span>
        </button>
      </div>

      {/* Storage full alert */}
      {storageFull && (
        <div role="alert" className="p-3 bg-error-container/40 text-error text-xs font-bold rounded-xl border border-error">
          {t('report.storageFull')}
        </div>
      )}

      {/* Post-save notification */}
      {savedNotice && (
        <div className="p-4 bg-white rounded-2xl border border-[#43ab68] space-y-2 shadow-xs text-center">
          <div className="w-10 h-10 rounded-full bg-[#90f8ad]/40 text-[#005228] flex items-center justify-center mx-auto font-bold text-lg">
            ✓
          </div>
          <h3 className="font-bold text-sm text-on-surface">
            {t('obs.savedTitle')}
          </h3>
          <p className="text-xs text-on-surface-variant">
            {t('obs.savedDesc', { time: savedNotice.time, count: savedNotice.count })}
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* ================= ROAD TAB ================= */}
        {obsType === 'road' && (
          <>
            {/* Which road? */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-2">
              <label htmlFor="select-road" className="text-xs font-bold text-on-surface-variant">
                Which road?
              </label>
              <select
                id="select-road"
                value={roadId}
                onChange={(e) => setRoadId(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-surface-container/60 border border-surface-container-high text-on-surface font-semibold text-sm focus:outline-none focus:border-primary-container cursor-pointer"
              >
                {roadsList.map((r) => (
                  <option key={r.id || r.road_id} value={r.id || r.road_id}>
                    {r.name || r.id || r.road_id}
                  </option>
                ))}
              </select>
              {errors.road && (
                <span className="text-xs text-error font-medium">{errors.road}</span>
              )}
            </div>

            {/* Road condition */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <span className="text-xs font-bold text-on-surface-variant block">
                Road condition
              </span>
              <div className="grid grid-cols-2 gap-3">
                {roadConditions.map((cond) => {
                  const isSelected = roadStatus === cond.key;
                  return (
                    <button
                      key={cond.key}
                      type="button"
                      onClick={() => setRoadStatus(cond.key)}
                      className={`p-3.5 rounded-2xl text-left border-2 transition cursor-pointer flex flex-col justify-between min-h-[96px] ${
                        isSelected
                          ? 'border-primary-container bg-surface-container/50 shadow-xs'
                          : 'border-surface-container-high bg-white hover:border-surface-container-highest'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full flex items-center justify-center bg-surface-container">
                        {cond.icon}
                      </div>
                      <div className="mt-2">
                        <span className="block font-bold text-on-surface text-sm">
                          {cond.title}
                        </span>
                        <span className="block text-[11px] text-on-surface-variant">
                          {cond.desc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {errors.status && (
                <span className="text-xs text-error font-medium">{errors.status}</span>
              )}
            </div>

            {/* Add a photo */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-on-surface-variant">
                  Add a photo
                </span>
                <span className="text-[11px] text-on-surface-variant">
                  {photoBlob ? '1 attached' : 'Optional'}
                </span>
              </div>

              {/* Photo notice */}
              <div className="p-3 bg-surface-container/60 rounded-xl text-xs text-on-surface-variant flex items-start gap-2">
                <svg className="w-4 h-4 shrink-0 text-on-surface-variant mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="10" strokeWidth="2" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 16v-4m0-4h.01" />
                </svg>
                <span>Photos are saved on the phone and sent after the report.</span>
              </div>

              {/* Photo Box */}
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
                    className="flex-1 min-h-[96px] rounded-2xl border-2 border-dashed border-surface-container-highest bg-surface-container/30 hover:bg-surface-container flex flex-col items-center justify-center gap-1.5 text-on-surface-variant transition cursor-pointer"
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
                  <img src={photoPreview} alt="Observation preview" className="w-full h-auto max-h-56 object-cover" />
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    aria-label="Remove photo"
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center font-bold text-sm hover:bg-black/80 cursor-pointer"
                  >
                    ✕
                  </button>
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-mono">
                    {photoSizeText}
                  </span>
                </div>
              )}

              {photoError && (
                <span className="text-xs text-error font-semibold block">{photoError}</span>
              )}

              {/* Tags */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-on-surface-variant">Tags</span>
                  <span className="text-[10px] text-on-surface-variant">Select all that apply</span>
                </div>
                <div className="flex flex-wrap gap-2">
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
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-primary-container text-white shadow-xs'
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
            </div>
          </>
        )}

        {/* ================= WATER LEVEL TAB ================= */}
        {obsType === 'water' && (
          <>
            {/* Sector */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-2">
              <label htmlFor="select-sector" className="text-xs font-bold text-on-surface-variant flex items-center gap-1">
                <svg className="w-3.5 h-3.5 text-on-surface-variant" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                </svg>
                <span>Sector</span>
              </label>
              <select
                id="select-sector"
                value={sectorId}
                onChange={(e) => setSectorId(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-surface-container/60 border border-surface-container-high text-on-surface font-semibold text-sm focus:outline-none focus:border-primary-container cursor-pointer"
              >
                {sectorsList.map((s) => (
                  <option key={s.id || s.sector_id} value={s.id || s.sector_id}>
                    {s.name || s.id || s.sector_id}
                  </option>
                ))}
              </select>
              {errors.sector && (
                <span className="text-xs text-error font-medium">{errors.sector}</span>
              )}
            </div>

            {/* Current water depth */}
            <div className="bg-white rounded-2xl p-4 border border-surface-container-high shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-on-surface-variant">
                  Current water depth
                </span>
                <span className="text-[10px] text-on-surface-variant font-medium">
                  Tap to select
                </span>
              </div>

              <div className="space-y-2.5">
                {WATER_LEVELS.map((lvl) => {
                  const isSelected = waterLevel === lvl;
                  const item = depthDetails[lvl] || { label: lvl, desc: '' };
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setWaterLevel(lvl)}
                      className={`w-full p-3.5 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between text-left ${
                        isSelected
                          ? 'bg-primary-container text-white border-primary-container shadow-xs'
                          : 'bg-white border-surface-container-high hover:border-surface-container-highest text-on-surface'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-surface-container text-primary-container'
                          }`}
                        >
                          💧
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-bold text-sm ${isSelected ? 'text-white' : 'text-on-surface'}`}>
                            {item.label}
                          </span>
                          <span className={`text-xs ${isSelected ? 'text-white/80' : 'text-on-surface-variant'}`}>
                            {item.desc}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          isSelected
                            ? 'border-white bg-amber-400 text-primary-container'
                            : 'border-surface-container-highest bg-surface-container/40'
                        }`}
                      >
                        {isSelected && (
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              {errors.level && (
                <span className="text-xs text-error font-medium">{errors.level}</span>
              )}
            </div>
          </>
        )}

        {/* SAVE OBSERVATION BUTTON */}
        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[50px] px-6 py-3.5 rounded-xl bg-primary-container text-white font-bold text-base shadow hover:opacity-95 active:scale-[0.99] disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{submitting ? 'Saving observation...' : 'Save observation'}</span>
          </button>
          <p className="text-[11px] text-center text-on-surface-variant">
            Saved on this phone. It will be sent when you have signal.
          </p>
        </div>
      </form>
    </div>
  );
}
