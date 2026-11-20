// src/lib/observation.js
// Purpose: Road status and flood water level observation event builder and validation
// Owner: Person B

import { makeEvent } from './events.js';

export const ROAD_STATUSES = ['open', 'blocked', 'flooded', 'unknown'];
export const WATER_LEVELS = ['ankle', 'knee', 'waist', 'chest', 'above_chest'];
export const PHOTO_TAGS = ['road_flooded', 'road_blocked', 'camp_damaged', 'supplies_low'];

/**
 * Validates road status observation inputs.
 * Returns { valid: boolean, errors: string[] }
 */
export function validateRoadObservation({ roadId, status, tags = [] } = {}) {
  const errors = [];

  if (!roadId || typeof roadId !== 'string' || roadId.trim().length === 0) {
    errors.push('road_id_required');
  }

  if (!status || !ROAD_STATUSES.includes(status)) {
    errors.push('invalid_road_status');
  }

  if (tags && Array.isArray(tags)) {
    for (const tag of tags) {
      if (!PHOTO_TAGS.includes(tag)) {
        errors.push(`invalid_photo_tag:${tag}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validates water level observation inputs.
 * Returns { valid: boolean, errors: string[] }
 */
export function validateWaterObservation({ sectorId, level } = {}) {
  const errors = [];

  if (!sectorId || typeof sectorId !== 'string' || sectorId.trim().length === 0) {
    errors.push('sector_id_required');
  }

  if (!level || !WATER_LEVELS.includes(level)) {
    errors.push('invalid_water_level');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Builds a road_status event envelope per OpenAPI / Decision 22 & 23.
 * Subject is road_id.
 * Severity: 'blocked' or 'flooded' -> 'warning', else 'info'.
 */
export function buildRoadEvent({
  session,
  fix = null,
  roadId,
  status,
  tags = [],
  photoId = null,
  now = Date.now(),
  idGen,
}) {
  const validation = validateRoadObservation({ roadId, status, tags });
  if (!validation.valid) {
    throw new Error(`Invalid road observation: ${validation.errors.join(', ')}`);
  }

  const payload = {
    road_id: roadId.trim(),
    status,
  };

  if (Array.isArray(tags) && tags.length > 0) {
    const validUniqueTags = Array.from(new Set(tags.filter((t) => PHOTO_TAGS.includes(t))));
    if (validUniqueTags.length > 0) {
      payload.photo_tags = validUniqueTags;
    }
  }

  if (photoId) {
    payload.photo_ref = photoId;
  }

  // Decision 23: road_status blocked or flooded uses 'warning', otherwise 'info'
  const severity = status === 'blocked' || status === 'flooded' ? 'warning' : 'info';

  return makeEvent({
    session,
    fix,
    type: 'road_status',
    subject: payload.road_id,
    payload,
    severity,
    now,
    idGen,
  });
}

/**
 * Builds a water_level event envelope per OpenAPI / Decision 22 & 23.
 * Subject is sector_id.
 * Severity: 'chest' or 'above_chest' -> 'warning', else 'info'.
 * Note: WaterLevelPayload does NOT accept photo_tags.
 */
export function buildWaterEvent({
  session,
  fix = null,
  sectorId,
  level,
  photoId = null,
  now = Date.now(),
  idGen,
}) {
  const validation = validateWaterObservation({ sectorId, level });
  if (!validation.valid) {
    throw new Error(`Invalid water observation: ${validation.errors.join(', ')}`);
  }

  const payload = {
    sector_id: sectorId.trim(),
    level,
  };

  if (photoId) {
    payload.photo_ref = photoId;
  }

  // Decision 23: water_level chest or above_chest uses 'warning', otherwise 'info'
  const severity = level === 'chest' || level === 'above_chest' ? 'warning' : 'info';

  return makeEvent({
    session,
    fix,
    type: 'water_level',
    subject: payload.sector_id,
    payload,
    severity,
    now,
    idGen,
  });
}
