// src/lib/campReport.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validate,
  plausibilityWarnings,
  buildCampReportEvents,
  HEADCOUNT_JUMP_RATIO,
  HEADCOUNT_MAX_REASONABLE,
  STOCK_DAYS_PER_PERSON_MAX,
  REQUEST_UNNEEDED_DAYS,
} from './campReport.js';

const mockSession = {
  user_id: 'lead-a1',
  role: 'camp_lead',
  camp_id: 'camp-a',
};

test('validate blocks invalid headcount, negative counts, invalid requests, and long notes', () => {
  // Missing headcount
  assert.equal(Boolean(validate({ headcount: null }).headcount), true);
  assert.equal(Boolean(validate({ headcount: '' }).headcount), true);

  // Negative or non-integer headcount
  assert.equal(Boolean(validate({ headcount: -1 }).headcount), true);
  assert.equal(Boolean(validate({ headcount: 12.5 }).headcount), true);

  // Negative capacity or vulnerable counts
  assert.equal(Boolean(validate({ headcount: 100, capacity: -10 }).capacity), true);
  assert.equal(Boolean(validate({ headcount: 100, vulnerable: { elderly: -1 } })['vulnerable.elderly']), true);
  assert.equal(Boolean(validate({ headcount: 100, vulnerable: { children: 1.5 } })['vulnerable.children']), true);

  // Negative stock
  assert.equal(Boolean(validate({ headcount: 100, stock: { water: -5 } })['stock.water']), true);

  // Shortage request with on=true and quantity_needed <= 0
  assert.equal(Boolean(validate({
    headcount: 100,
    requests: { water: { on: true, quantity_needed: 0 } },
  })['requests.water.quantity_needed']), true);

  assert.equal(Boolean(validate({
    headcount: 100,
    requests: { water: { on: true, quantity_needed: -10 } },
  })['requests.water.quantity_needed']), true);

  // Note > 280 chars
  assert.equal(Boolean(validate({
    headcount: 100,
    requests: { water: { on: true, quantity_needed: 50, note: 'a'.repeat(281) } },
  })['requests.water.note']), true);

  // Valid form
  const valid = validate({
    headcount: 100,
    capacity: 120,
    vulnerable: { elderly: 10, children: 20, medical: 5 },
    stock: { water: 200, food: 0, medicine: null },
    requests: { water: { on: true, quantity_needed: 100, note: 'Safe note' } },
  });
  assert.deepEqual(valid, {});
});

test('plausibilityWarnings correctly flags and clears each condition', () => {
  // 1. Headcount jump (> 50% change from last)
  const jumpWarn = plausibilityWarnings({ headcount: 160 }, { headcount: 100 });
  assert.equal(jumpWarn.some((w) => w.code === 'headcount_jump'), true);

  const noJumpWarn = plausibilityWarnings({ headcount: 120 }, { headcount: 100 });
  assert.equal(noJumpWarn.some((w) => w.code === 'headcount_jump'), false);

  // 2. Headcount huge (> 5000)
  const hugeWarn = plausibilityWarnings({ headcount: 5001 });
  assert.equal(hugeWarn.some((w) => w.code === 'headcount_huge'), true);

  const normalHc = plausibilityWarnings({ headcount: 500 });
  assert.equal(normalHc.some((w) => w.code === 'headcount_huge'), false);

  // 3. Over capacity
  const overCap = plausibilityWarnings({ headcount: 150, capacity: 100 });
  assert.equal(overCap.some((w) => w.code === 'over_capacity'), true);

  const underCap = plausibilityWarnings({ headcount: 90, capacity: 100 });
  assert.equal(underCap.some((w) => w.code === 'over_capacity'), false);

  // 4. Vulnerable counts exceed headcount
  const vulExceed = plausibilityWarnings({
    headcount: 50,
    vulnerable: { elderly: 30, children: 25, medical: 0 },
  });
  assert.equal(vulExceed.some((w) => w.code === 'vulnerable_exceeds'), true);

  const vulOk = plausibilityWarnings({
    headcount: 50,
    vulnerable: { elderly: 10, children: 10, medical: 5 },
  });
  assert.equal(vulOk.some((w) => w.code === 'vulnerable_exceeds'), false);

  // 5. Stock implausible (> 14 days per person)
  const implausibleStock = plausibilityWarnings({
    headcount: 10,
    stock: { water: 150 }, // 15 days
  });
  assert.equal(implausibleStock.some((w) => w.code === 'stock_implausible'), true);

  const plausibleStock = plausibilityWarnings({
    headcount: 10,
    stock: { water: 50 }, // 5 days
  });
  assert.equal(plausibleStock.some((w) => w.code === 'stock_implausible'), false);

  // 6. Request unneeded (stock >= 3 days per person)
  const unneededReq = plausibilityWarnings({
    headcount: 10,
    stock: { food: 35 },
    requests: { food: { on: true, quantity_needed: 10 } },
  });
  assert.equal(unneededReq.some((w) => w.code === 'request_unneeded'), true);

  const neededReq = plausibilityWarnings({
    headcount: 10,
    stock: { food: 15 },
    requests: { food: { on: true, quantity_needed: 10 } },
  });
  assert.equal(neededReq.some((w) => w.code === 'request_unneeded'), false);
});

test('buildCampReportEvents builds correct event count, payload units, severity and omissions', () => {
  const form = {
    headcount: 120,
    capacity: null, // should be omitted
    vulnerable: { elderly: 10, children: null, medical: '' }, // only elderly set
    stock: {
      water: 240,
      food: 0, // 0 must be kept!
      medicine: null, // null omitted
      blankets: undefined, // undefined omitted
    },
    requests: {
      water: { on: true, quantity_needed: 100, urgency: 'critical', medical_flag: false, note: 'Urgent need' },
      medicine: { on: true, quantity_needed: 5, urgency: 'low', medical_flag: true }, // medical_flag true -> critical
      food: { on: true, quantity_needed: 50, urgency: 'high', medical_flag: false }, // high -> warning
      blankets: { on: true, quantity_needed: 20, urgency: 'medium', medical_flag: false, note: '' }, // medium -> info, empty note omitted
    },
  };

  const events = buildCampReportEvents({
    session: mockSession,
    form,
    now: 1700000000000,
  });

  // Expected counts: 1 camp_status + 2 stock_report (water, food) + 4 shortage_request = 7 events
  assert.equal(events.length, 7);

  // 1. camp_status
  const campStatus = events.find((e) => e.type === 'camp_status');
  assert.ok(campStatus);
  assert.equal(campStatus.subject, 'camp-a');
  assert.equal(campStatus.source, 'camp_lead');
  assert.equal(campStatus.payload.headcount, 120);
  assert.equal('capacity' in campStatus.payload, false, 'capacity should be omitted when null');
  assert.deepEqual(campStatus.payload.vulnerable_counts, { elderly: 10 });
  assert.equal('server_time' in campStatus, false);
  assert.equal('seq' in campStatus, false);

  // 2. stock_report checks
  const stockReports = events.filter((e) => e.type === 'stock_report');
  assert.equal(stockReports.length, 2);

  const waterStock = stockReports.find((e) => e.payload.item === 'water');
  assert.equal(waterStock.payload.quantity, 240);
  assert.equal(waterStock.payload.unit, 'person_days');

  const foodStock = stockReports.find((e) => e.payload.item === 'food');
  assert.equal(foodStock.payload.quantity, 0, 'stock of 0 must be reported');
  assert.equal(foodStock.payload.unit, 'person_days');

  // 3. shortage_request checks and severity mapping
  const requests = events.filter((e) => e.type === 'shortage_request');
  assert.equal(requests.length, 4);

  const waterReq = requests.find((e) => e.payload.item === 'water');
  assert.equal(waterReq.severity, 'critical');
  assert.equal(waterReq.payload.note, 'Urgent need');

  const medReq = requests.find((e) => e.payload.item === 'medicine');
  assert.equal(medReq.severity, 'critical', 'medical_flag true forces severity critical');
  assert.equal(medReq.payload.unit, undefined); // payload schema has no unit in shortage_request

  const foodReq = requests.find((e) => e.payload.item === 'food');
  assert.equal(foodReq.severity, 'warning', 'urgency high forces severity warning');

  const blankReq = requests.find((e) => e.payload.item === 'blankets');
  assert.equal(blankReq.severity, 'info', 'medium urgency with no medical_flag forces severity info');
  assert.equal('note' in blankReq.payload, false, 'empty note should be omitted');
});
