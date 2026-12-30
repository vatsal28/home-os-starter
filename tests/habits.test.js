'use strict';
require('./home');
// The rules for habits, shared by the page and the server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../public/habitRules');

test('validateHabitInput: names 1 to 60, kinds, check 1 to 10, amount target/unit/step', () => {
  const ok = x => H.validateHabitInput(x);
  assert.deepEqual(ok({ name: '  Stretch   well ', kind: 'check', target: 1, schedule: { kind: 'daily' } }).value,
    { name: 'Stretch well', kind: 'check', target: 1, unit: null, step: null, schedule: { kind: 'daily' }, private: false });
  assert.equal(ok({ name: 'x'.repeat(60), kind: 'check', target: 10, schedule: { kind: 'daily' } }).ok, true);
  for (const bad of [
    { name: '', kind: 'check', target: 1, schedule: { kind: 'daily' } },
    { name: '   ', kind: 'check', target: 1, schedule: { kind: 'daily' } },
    { name: 'x'.repeat(61), kind: 'check', target: 1, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'tally', target: 1, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'check', target: 0, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'check', target: 11, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'check', target: 1.5, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 20, unit: '', step: 5, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 20, unit: 'x'.repeat(13), step: 5, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 20, unit: 'pages', step: 25, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 0, unit: 'pages', step: 1, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 1.234, unit: 'km', step: 1, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'amount', target: 100001, unit: 'km', step: 1, schedule: { kind: 'daily' } },
    { name: 'A', kind: 'check', target: 1, schedule: { kind: 'daily' }, private: 'yes' }
  ]) assert.equal(ok(bad).ok, false, JSON.stringify(bad));
  assert.deepEqual(ok({ name: 'Walk', kind: 'amount', target: 2.5, unit: ' km ', step: 0.5, schedule: { kind: 'daily' }, private: true }).value,
    { name: 'Walk', kind: 'amount', target: 2.5, unit: 'km', step: 0.5, schedule: { kind: 'daily' }, private: true });
});

test('schedules: every day or a weekday set (0 is Sunday), validated and filtered by day', () => {
  assert.deepEqual(H.normalizeSchedule({ kind: 'weekdays', days: [5, 1, 3] }), { kind: 'weekdays', days: [1, 3, 5] });
  for (const bad of [null, {}, { kind: 'weekly' }, { kind: 'weekdays', days: [] }, { kind: 'weekdays', days: [7] }, { kind: 'weekdays', days: [-1] }, { kind: 'weekdays', days: [1, 1] }, { kind: 'weekdays', days: [1.5] }, { kind: 'weekdays', days: '1' }, { kind: 'daily', days: [1] }])
    assert.equal(H.normalizeSchedule(bad), null, JSON.stringify(bad));
  const mwf = { schedule: { kind: 'weekdays', days: [1, 3, 5] } };
  assert.equal(H.scheduledOn(mwf, '2026-11-30'), true); // Monday
  assert.equal(H.scheduledOn(mwf, '2026-12-01'), false); // Tuesday
  assert.equal(H.scheduledOn({ schedule: { kind: 'weekdays', days: [0] } }, '2026-12-06'), true); // Sunday
  assert.equal(H.scheduledOn({ schedule: { kind: 'daily' } }, 'nope'), false);
  assert.equal(H.scheduleLabel({ kind: 'daily' }), 'Every day');
  assert.equal(H.scheduleLabel({ kind: 'weekdays', days: [1, 2, 3, 4, 5] }), 'Weekdays');
  assert.equal(H.scheduleLabel({ kind: 'weekdays', days: [0, 6] }), 'Weekends');
  assert.equal(H.scheduleLabel({ kind: 'weekdays', days: [0, 1, 3] }), 'Mon, Wed, Sun');
  assert.equal(H.scheduleLabel({ kind: 'weekdays', days: [2] }), 'Tuesdays');
});

test('progress text: sensible units, check counts only when the target is above 1', () => {
  assert.equal(H.amountText(1500, 3500, 'ml'), '1.5 of 3.5 L');
  assert.equal(H.amountText(0, 3500, 'ml'), '0 of 3.5 L');
  assert.equal(H.amountText(1250, 2000, 'ml'), '1.25 of 2 L');
  assert.equal(H.amountText(250, 750, 'ml'), '250 of 750 ml');
  assert.equal(H.amountText(5, 20, 'pages'), '5 of 20 pages');
  assert.equal(H.amountText(0.30000000000000004, 2.5, 'km'), '0.3 of 2.5 km');
  assert.equal(H.amountText(5, 20, null), '5 of 20');
  assert.equal(H.stepText(500, 'ml'), '500 ml');
  assert.equal(H.stepText(1000, 'ml'), '1 L');
  assert.equal(H.progressText({ kind: 'check', target: 2, done: 1 }), '1 of 2');
  assert.equal(H.progressText({ kind: 'check', target: 1, done: 0 }), '');
  assert.equal(H.fraction({ target: 2, done: 1 }), 0.5);
  assert.equal(H.fraction({ target: 2, done: 5 }), 1);
});

test('completed habits collapse: open ones keep their order, done ones fold away', () => {
  const list = [{ key: 'a', target: 2, done: 2 }, { key: 'b', target: 3500, done: 1500 }, { key: 'c', target: 1, done: 1 }, { key: 'd', target: 1, done: 0 }];
  const { open, done } = H.splitDone(list);
  assert.deepEqual(open.map(h => h.key), ['b', 'd']);
  assert.deepEqual(done.map(h => h.key), ['a', 'c']);
  assert.deepEqual(H.splitDone(undefined), { open: [], done: [] });
});
