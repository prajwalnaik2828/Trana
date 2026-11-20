// src/lib/observation.test.js
// Purpose: Unit tests for observation event builders, validation, and contract compliance
// Owner: Person B

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROAD_STATUSES,
  WATER_LEVELS,
  PHOTO_TAGS,
  validateRoadObservation,
  validateWaterObservation,
  buildRoadEvent,
  buildWaterEvent,
} from './observation.js';

const mockSession = {
  user_id: 'usr-vol-01',
  role: 'volunteer',
  display_name: 'Volunteer Alice',
};

const mockFix = {
  lat: 12.9716,
  lng: 77.5946,
  accuracy_m: 10,
};

test('ROAD_STATUSES, WATER_LEVELS, and PHOTO_TAGS match contract enums', () => {
  assert.deepEqual(ROAD_STATUSES, ['open', 'blocked', 'flooded', 'unknown']);
  assert.deepEqual(WATER_LEVELS, ['ankle', 'knee', 'waist', 'chest', 'above_chest']);
  assert.deepEqual(PHOTO_TAGS, ['road_flooded', 'road_blocked', 'camp_damaged', 'supplies_low']);
});

test('validateRoadObservation: validates inputs correctly', () => {
  assert.equal(validateRoadObservation({ roadId: 'road-1', status: 'open' }).valid, true);
  assert.equal(validateRoadObservation({ roadId: '', status: 'open' }).valid, false);
  assert.equal(validateRoadObservation({ roadId: 'road-1', status: 'invalid_status' }).valid, false);
  assert.equal(validateRoadObservation({ roadId: 'road-1', status: 'blocked', tags: ['road_blocked'] }).valid, true);
  assert.equal(validateRoadObservation({ roadId: 'road-1', status: 'blocked', tags: ['bad_tag'] }).valid, false);
});

test('validateWaterObservation: validates inputs correctly', () => {
  assert.equal(validateWaterObservation({ sectorId: 'sector-1', level: 'knee' }).valid, true);
  assert.equal(validateWaterObservation({ sectorId: '', level: 'knee' }).valid, false);
  assert.equal(validateWaterObservation({ sectorId: 'sector-1', level: 'swimming' }).valid, false);
});

test('buildRoadEvent: creates valid road_status event for all statuses', () => {
  for (const status of ROAD_STATUSES) {
    const event = buildRoadEvent({
      session: mockSession,
      roadId: 'road-main',
      status,
      idGen: () => 'fixed-id',
      now: 1700000000000,
    });

    assert.equal(event.type, 'road_status');
    assert.equal(event.subject, 'road-main');
    assert.equal(event.payload.road_id, 'road-main');
    assert.equal(event.payload.status, status);
    assert.equal(event.source, 'volunteer');
    assert.equal(event.author_id, 'usr-vol-01');

    // Decision 23 severity rule
    if (status === 'blocked' || status === 'flooded') {
      assert.equal(event.severity, 'warning');
    } else {
      assert.equal(event.severity, 'info');
    }
  }
});

test('buildRoadEvent: photo_tags are unique and included when present, omitted when empty', () => {
  const withTags = buildRoadEvent({
    session: mockSession,
    roadId: 'road-main',
    status: 'flooded',
    tags: ['road_flooded', 'road_blocked', 'road_flooded'],
    photoId: 'photo-uuid-123',
    idGen: () => 'fixed-id',
  });
  assert.deepEqual(withTags.payload.photo_tags, ['road_flooded', 'road_blocked']);
  assert.equal(withTags.payload.photo_ref, 'photo-uuid-123');

  const withoutTags = buildRoadEvent({
    session: mockSession,
    roadId: 'road-main',
    status: 'open',
    tags: [],
    idGen: () => 'fixed-id',
  });
  assert.equal(withoutTags.payload.photo_tags, undefined);
  assert.equal(withoutTags.payload.photo_ref, undefined);
});

test('buildWaterEvent: creates valid water_level event for all levels', () => {
  for (const level of WATER_LEVELS) {
    const event = buildWaterEvent({
      session: mockSession,
      fix: mockFix,
      sectorId: 'sector-river',
      level,
      photoId: 'photo-uuid-456',
      idGen: () => 'fixed-id',
      now: 1700000000000,
    });

    assert.equal(event.type, 'water_level');
    assert.equal(event.subject, 'sector-river');
    assert.equal(event.payload.sector_id, 'sector-river');
    assert.equal(event.payload.level, level);
    assert.equal(event.payload.photo_ref, 'photo-uuid-456');
    assert.equal(event.payload.photo_tags, undefined, 'WaterLevelPayload MUST NOT have photo_tags');
    assert.deepEqual(event.location, { lat: 12.9716, lng: 77.5946, accuracy_m: 10 });

    // Decision 23 severity rule
    if (level === 'chest' || level === 'above_chest') {
      assert.equal(event.severity, 'warning');
    } else {
      assert.equal(event.severity, 'info');
    }
  }
});

test('buildRoadEvent & buildWaterEvent: throw on validation failure', () => {
  assert.throws(() => {
    buildRoadEvent({ session: mockSession, roadId: '', status: 'open' });
  }, /Invalid road observation/);

  assert.throws(() => {
    buildWaterEvent({ session: mockSession, sectorId: '', level: 'knee' });
  }, /Invalid water observation/);
});
