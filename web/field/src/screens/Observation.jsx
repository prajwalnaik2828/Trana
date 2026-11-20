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

  // Roads and sectors lists (with stateCache fallback)
  const [roadsList, setRoadsList] = useState(ROAD_IDS);
  const [sectorsList, setSectorsList] = useState(SECTOR_IDS);

  // Load cached roads / sectors if available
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
        // Fallback to demoIds
      }
    }
    loadCachedLocations();
    return () => {
      cancelled = true;
    };
  }, []);

  // Revoke preview URL on unmount or photo change
  useEffect(() => {
    return () => {
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  // Handle photo file selection
  const handlePhotoSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset inputs so same file can be re-selected if desired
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

  // Submit observation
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

      // Reset form fields
      setRoadStatus('');
      setWaterLevel('');
      handleRemovePhoto();
    } catch (err) {
      setErrors({ submit: err.message || 'Failed to save observation' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    const hasUnsavedWork = roadStatus !== '' || waterLevel !== '' || photoBlob !== null;
    if (hasUnsavedWork) {
      if (!window.confirm(t('report.backConfirm'))) {
        return;
      }
    }
    onBack();
  };

  return (
    <div className="w-full max-w-md mx-auto p-4 flex flex-col gap-5 pb-16">
      {/* Top Bar with Back and Title */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="min-h-[48px] px-3 py-2 text-sm text-sky-800 font-semibold flex items-center gap-1 cursor-pointer"
        >
          <span>←</span>
          <span>{t('obs.backToHome')}</span>
        </button>
        <span className="text-xs font-mono text-gray-500">
          {session?.role === 'volunteer' ? t('home.roleVolunteer') : t('home.roleCampLead')}
        </span>
      </div>

      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t('obs.title')}</h2>
        <p className="text-sm text-gray-600 mt-1">{t('obs.subtitle')}</p>
      </div>

      {storageFull && (
        <div role="alert" className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-sm">
          {t('report.storageFull')}
        </div>
      )}

      {/* Observation Type Selector (Tabs) */}
      <div className="grid grid-cols-2 gap-2 p-1 bg-gray-200 rounded-xl">
        <button
          type="button"
          onClick={() => {
            setObsType('road');
            setSavedNotice(null);
          }}
          className={`min-h-[48px] rounded-lg font-bold text-sm transition cursor-pointer flex items-center justify-center gap-2 ${
            obsType === 'road'
              ? 'bg-white text-sky-900 shadow-sm'
              : 'text-gray-700 hover:text-gray-900'
          }`}
        >
          <span>🛣️</span>
          <span>{t('obs.typeRoad')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setObsType('water');
            setSavedNotice(null);
          }}
          className={`min-h-[48px] rounded-lg font-bold text-sm transition cursor-pointer flex items-center justify-center gap-2 ${
            obsType === 'water'
              ? 'bg-white text-sky-900 shadow-sm'
              : 'text-gray-700 hover:text-gray-900'
          }`}
        >
          <span>🌊</span>
          <span>{t('obs.typeWater')}</span>
        </button>
      </div>

      {/* Success Notification Banner */}
      {savedNotice && (
        <div role="status" className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
          <div className="text-sm font-bold text-emerald-900 flex items-center gap-2">
            <span>✅</span>
            <span>{t('obs.savedNotification', { time: savedNotice.time })}</span>
          </div>
          <div className="text-xs text-emerald-800">
            {t('obs.pendingCountNotice', { count: savedNotice.count })}
          </div>
          {savedNotice.hasPhoto && (
            <div className="text-xs text-emerald-700 flex items-center gap-1 font-medium">
              <span>📷</span>
              <span>{t('obs.photoQueued')}</span>
            </div>
          )}
        </div>
      )}

      {/* Main Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* ROAD OBSERVATION SECTION */}
        {obsType === 'road' && (
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-5">
            <div>
              <label htmlFor="road-select" className="block text-sm font-bold text-gray-800 mb-1">
                {t('obs.roadSection')}
              </label>
              <select
                id="road-select"
                value={roadId}
                onChange={(e) => setRoadId(e.target.value)}
                className="w-full min-h-[48px] p-3 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-sky-500 font-medium"
              >
                {roadsList.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label || r.id}
                  </option>
                ))}
              </select>
              {errors.road && <p className="text-xs text-rose-600 mt-1">{errors.road}</p>}
            </div>

            <div>
              <span className="block text-sm font-bold text-gray-800 mb-2">
                {t('obs.statusSelect')}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {ROAD_STATUSES.map((status) => {
                  const isSelected = roadStatus === status;
                  let colorClass = 'border-gray-200 bg-gray-50 text-gray-800';
                  if (isSelected) {
                    if (status === 'blocked' || status === 'flooded') {
                      colorClass = 'border-rose-600 bg-rose-50 text-rose-950 font-bold ring-2 ring-rose-500';
                    } else if (status === 'open') {
                      colorClass = 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold ring-2 ring-emerald-500';
                    } else {
                      colorClass = 'border-sky-600 bg-sky-50 text-sky-950 font-bold ring-2 ring-sky-500';
                    }
                  }

                  const getStatusLabel = (s) => {
                    if (s === 'open') return t('obs.statusOpen');
                    if (s === 'blocked') return t('obs.statusBlocked');
                    if (s === 'flooded') return t('obs.statusFlooded');
                    return t('obs.statusUnknown');
                  };

                  const getStatusIcon = (s) => {
                    if (s === 'open') return '🟢';
                    if (s === 'blocked') return '⛔';
                    if (s === 'flooded') return '🌊';
                    return '❓';
                  };

                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setRoadStatus(status)}
                      className={`min-h-[54px] p-3 border rounded-xl flex items-center gap-2.5 text-left text-sm transition cursor-pointer ${colorClass}`}
                    >
                      <span className="text-base" aria-hidden="true">
                        {getStatusIcon(status)}
                      </span>
                      <span className="leading-tight">{getStatusLabel(status)}</span>
                    </button>
                  );
                })}
              </div>
              {errors.status && <p className="text-xs text-rose-600 mt-1.5">{errors.status}</p>}
            </div>
          </div>
        )}

        {/* WATER OBSERVATION SECTION */}
        {obsType === 'water' && (
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-5">
            <div>
              <label htmlFor="sector-select" className="block text-sm font-bold text-gray-800 mb-1">
                {t('obs.waterSection')}
              </label>
              <select
                id="sector-select"
                value={sectorId}
                onChange={(e) => setSectorId(e.target.value)}
                className="w-full min-h-[48px] p-3 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-sky-500 font-medium"
              >
                {sectorsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label || s.id}
                  </option>
                ))}
              </select>
              {errors.sector && <p className="text-xs text-rose-600 mt-1">{errors.sector}</p>}
            </div>

            <div>
              <span className="block text-sm font-bold text-gray-800 mb-2">
                {t('obs.levelSelect')}
              </span>
              <div className="flex flex-col gap-2">
                {WATER_LEVELS.map((level) => {
                  const isSelected = waterLevel === level;
                  let colorClass = 'border-gray-200 bg-gray-50 text-gray-800';
                  if (isSelected) {
                    if (level === 'chest' || level === 'above_chest') {
                      colorClass = 'border-rose-600 bg-rose-50 text-rose-950 font-bold ring-2 ring-rose-500';
                    } else {
                      colorClass = 'border-sky-600 bg-sky-50 text-sky-950 font-bold ring-2 ring-sky-500';
                    }
                  }

                  const getLevelLabel = (l) => {
                    if (l === 'ankle') return t('obs.levelAnkle');
                    if (l === 'knee') return t('obs.levelKnee');
                    if (l === 'waist') return t('obs.levelWaist');
                    if (l === 'chest') return t('obs.levelChest');
                    return t('obs.levelAboveChest');
                  };

                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setWaterLevel(level)}
                      className={`min-h-[50px] px-4 py-3 border rounded-xl flex items-center justify-between text-left text-sm transition cursor-pointer ${colorClass}`}
                    >
                      <span>{getLevelLabel(level)}</span>
                      {isSelected && <span className="font-bold">✓</span>}
                    </button>
                  );
                })}
              </div>
              {errors.level && <p className="text-xs text-rose-600 mt-1.5">{errors.level}</p>}
            </div>
          </div>
        )}

        {/* PHOTO ATTACHMENT SECTION */}
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
              <span>📷</span>
              <span>{t('obs.photoSection')}</span>
            </h3>
            {photoBlob && (
              <span className="text-xs font-mono font-medium text-sky-800">
                {t('obs.photoAttached', { size: photoSizeText })}
              </span>
            )}
          </div>

          {/* Privacy Reminder */}
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
            <span className="text-base leading-none">🛡️</span>
            <span>{t('obs.noFaces')}</span>
          </div>

          {/* Hidden file inputs */}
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

          {/* Photo Buttons or Preview */}
          {!photoBlob ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isProcessingPhoto}
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2 border border-gray-300 rounded-xl bg-gray-50 hover:bg-gray-100 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2 text-sm font-semibold text-gray-800"
              >
                <span>📸</span>
                <span>{t('obs.photoCamera')}</span>
              </button>

              <button
                type="button"
                disabled={isProcessingPhoto}
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2 border border-gray-300 rounded-xl bg-gray-50 hover:bg-gray-100 active:scale-[0.98] transition cursor-pointer flex items-center justify-center gap-2 text-sm font-semibold text-gray-800"
              >
                <span>🖼️</span>
                <span>{t('obs.photoGallery')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative rounded-lg overflow-hidden border border-gray-200 bg-gray-100 aspect-video max-h-56 flex items-center justify-center">
                <img
                  src={photoPreview}
                  alt="Observation evidence preview"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  className="min-h-[48px] px-3 py-2 text-xs font-semibold text-rose-700 hover:text-rose-900 cursor-pointer flex items-center gap-1"
                >
                  <span>🗑️</span>
                  <span>{t('obs.removePhoto')}</span>
                </button>
              </div>
            </div>
          )}

          {isProcessingPhoto && (
            <div className="p-3 bg-sky-50 border border-sky-200 text-sky-900 rounded-lg text-xs flex items-center gap-2">
              <span className="animate-spin">⏳</span>
              <span>{t('obs.downscaling')}</span>
            </div>
          )}

          {photoError && (
            <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded border border-rose-200">
              {photoError}
            </p>
          )}

          {/* Photo Tag Chips (ONLY for road observation per contract) */}
          {obsType === 'road' && (
            <div className="pt-2 border-t border-gray-100 space-y-2">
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
                      className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer flex items-center gap-1.5 ${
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
          )}
        </div>

        {errors.submit && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg">
            {errors.submit}
          </div>
        )}

        {/* Save Button */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting || isProcessingPhoto}
            className="w-full min-h-[54px] px-4 py-3 rounded-xl bg-gradient-to-r from-sky-700 to-sky-800 text-white font-bold text-base shadow-md hover:from-sky-800 hover:to-sky-900 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>{t('obs.savingBtn')}</span>
              </>
            ) : (
              <span>{t('obs.saveBtn')}</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
