'use strict';
require('./home');
// The month calendar: the grid, the days an event covers, and the labels.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../public/calendarMonth');
const R = require('../public/boardRules');

const ev = (id, person, start, end, allDay = false, summary = id) => ({ id, summary, start, end, allDay, person: person });

test('grid: Monday first, only the rows the month needs', () => {
  const nov = M.monthGrid('2026-11');
  assert.equal(nov.length, 6, 'November 2026 starts on a Sunday');
  assert.deepEqual(nov[0], [null, null, null, null, null, null, '2026-11-01']);
  assert.equal(nov[5][0], '2026-11-30');
  assert.equal(M.monthGrid('2026-12').length, 5);
  const feb = M.monthGrid('2027-02');
  assert.equal(feb.length, 4, 'February 2027 starts on a Monday');
  assert.equal(feb[0][0], '2027-02-01');
  const leap = M.monthGrid('2028-02');
  assert.equal(leap.length, 5);
  assert.equal(M.monthInfo('2028-02').days, 29);
  for (const m of ['2026-11', '2026-12', '2027-02', '2028-02']) assert.ok(M.monthGrid(m).every(w => w.length === 7));
  assert.equal(M.monthInfo('2026-12').next, '2027-01');
  assert.equal(M.monthInfo('2026-01').prev, '2025-12');
  assert.equal(M.addMonths('2026-11', 14), '2028-01');
  assert.equal(M.addMonths('2026-01', -13), '2024-12');
});

test('month range is Dublin midnight on both edges, across DST', () => {
  assert.equal(M.monthRange('2026-03').start.toISOString(), '2026-03-01T00:00:00.000Z');
  assert.equal(M.monthRange('2026-03').end.toISOString(), '2026-03-31T23:00:00.000Z');
  assert.equal(M.monthRange('2026-10').start.toISOString(), '2026-09-30T23:00:00.000Z');
  assert.equal(M.monthRange('2026-10').end.toISOString(), '2026-11-01T00:00:00.000Z');
});

test('bucketing at the clock changes uses Dublin days', () => {
  const day = at => M.eventSpan({ start: at, end: at, allDay: false }).firstDay;
  assert.equal(day('2026-03-29T00:30:00Z'), '2026-03-29');
  assert.equal(day('2026-03-29T23:30:00Z'), '2026-03-30');
  assert.equal(day('2026-10-24T23:30:00Z'), '2026-10-25');
  assert.equal(day('2026-10-25T23:30:00Z'), '2026-10-25', '25-hour day');
  assert.equal(day('2026-10-26T00:10:00Z'), '2026-10-26');
});

test('all-day events: exclusive end, multi-day, across a month edge', () => {
  assert.deepEqual(M.eventSpan({ start: '2026-12-05', end: '2026-12-06', allDay: true }), { firstDay: '2026-12-05', lastDay: '2026-12-05' });
  assert.deepEqual(M.eventSpan({ start: '2026-12-05', end: '2026-12-09', allDay: true }), { firstDay: '2026-12-05', lastDay: '2026-12-08' });
  assert.deepEqual(M.eventSpan({ start: '2026-12-05', end: '2026-12-05', allDay: true }), { firstDay: '2026-12-05', lastDay: '2026-12-05' });
  const raw = { events: [ev('edge', 'together', '2026-11-30', '2026-12-03', true, 'Trip')] };
  const nov = M.shapeMonth(raw, '2026-11'), dec = M.shapeMonth(raw, '2026-12');
  assert.equal(nov.events.length, 1);
  assert.equal(dec.events.length, 1);
  assert.deepEqual(Object.keys(nov.days), ['2026-11-30']);
  assert.deepEqual(Object.keys(dec.days), ['2026-12-01', '2026-12-02']);
  const a = M.dayEvents(nov, '2026-11-30')[0], b = M.dayEvents(dec, '2026-12-02')[0];
  assert.equal(a.dayIndex, 1); assert.equal(a.dayCount, 3);
  assert.equal(b.dayIndex, 3); assert.equal(b.dayCount, 3);
  assert.equal(M.timeLabel(b, '2026-12-02'), 'All day, day 3 of 3 (Mon 30 Nov to Wed 2 Dec)');
});

test('timed events: overnight, ending at midnight, two days, across months', () => {
  const night = M.eventSpan({ start: '2026-12-12T22:00:00Z', end: '2026-12-13T01:30:00Z' });
  assert.deepEqual(night, { firstDay: '2026-12-12', lastDay: '2026-12-13' });
  assert.deepEqual(M.eventSpan({ start: '2026-12-12T22:00:00Z', end: '2026-12-13T00:00:00Z' }), { firstDay: '2026-12-12', lastDay: '2026-12-12' }, 'ends exactly at midnight');
  assert.deepEqual(M.eventSpan({ start: '2026-12-12T10:00:00Z', end: '2026-12-12T10:00:00Z' }), { firstDay: '2026-12-12', lastDay: '2026-12-12' }, 'zero length');
  assert.deepEqual(M.eventSpan({ start: '2026-12-12T10:00:00Z', end: '2026-12-14T09:00:00Z' }), { firstDay: '2026-12-12', lastDay: '2026-12-14' });
  const raw = { events: [ev('nye', 'a', '2026-12-31T23:30:00Z', '2027-01-01T00:30:00Z')] };
  assert.equal(M.shapeMonth(raw, '2026-12').events.length, 1);
  assert.equal(M.shapeMonth(raw, '2027-01').events.length, 1);
  assert.deepEqual(Object.keys(M.shapeMonth(raw, '2027-01').days), ['2027-01-01']);
});

test('merge: copies on two household calendars become one "together" event', () => {
  const s = '2026-12-10T18:00:00Z', e = '2026-12-10T19:00:00Z';
  const both = M.shapeMonth({ events: [ev('a', 'a', s, e, false, 'Dinner'), ev('b', 'b', s, e, false, 'dinner')] }, '2026-12');
  assert.equal(both.events.length, 1); assert.equal(both.events[0].person, 'together');
  const home = M.shapeMonth({ events: [ev('a', 'together', s, e, false, 'Dinner'), ev('b', 'a', s, e, false, 'Dinner')] }, '2026-12');
  assert.equal(home.events.length, 1); assert.equal(home.events[0].person, 'together');
  const diff = M.shapeMonth({ events: [ev('a', 'a', s, e, false, 'Dinner'), ev('b', 'b', s, '2026-12-10T20:00:00Z', false, 'Dinner')] }, '2026-12');
  assert.equal(diff.events.length, 2, 'different end times stay separate');
});

test('only household calendars count; payload keys are a whitelist', () => {
  const shaped = M.shapeMonth({ events: [ev('x', null, '2026-12-10T18:00:00Z', '2026-12-10T19:00:00Z'), ev('y', 'family', '2026-12-10', '2026-12-11', true), ev('z', 'b', '2026-12-10T08:00:00Z', '2026-12-10T09:00:00Z')], failed: ['Theo', 'Theo'] }, '2026-12');
  assert.deepEqual(shaped.events.map(e => e.id), ['z']);
  assert.deepEqual(Object.keys(shaped.events[0]).sort(), ['allDay', 'end', 'firstDay', 'id', 'lastDay', 'person', 'start', 'title']);
  assert.deepEqual(shaped.failed, ['Theo']);
});

test('days map: counts, people in a fixed order, clamped to the month', () => {
  const shaped = M.shapeMonth({ events: [
    ev('1', 'b', '2026-12-10T08:00:00Z', '2026-12-10T09:00:00Z'),
    ev('2', 'a', '2026-12-10T10:00:00Z', '2026-12-10T11:00:00Z'),
    ev('3', 'together', '2026-12-10', '2026-12-11', true),
    ev('4', 'a', '2026-12-30', '2027-01-03', true)
  ] }, '2026-12');
  assert.deepEqual(shaped.days['2026-12-10'], { count: 3, people: ['together', 'a', 'b'] });
  assert.deepEqual(Object.keys(shaped.days), ['2026-12-10', '2026-12-30', '2026-12-31']);
  assert.deepEqual(shaped.events.map(e => e.id), ['3', '1', '2', '4'], 'start order, all-day first on its day');
});

test('day order: all-day, continuing, then the day in start order', () => {
  const shaped = M.shapeMonth({ events: [
    ev('late', 'a', '2026-12-13T15:00:00Z', '2026-12-13T16:00:00Z'),
    ev('night', 'a', '2026-12-12T22:00:00Z', '2026-12-13T01:30:00Z'),
    ev('trip', 'together', '2026-12-11', '2026-12-15', true)
  ] }, '2026-12');
  const list = M.dayEvents(shaped, '2026-12-13');
  assert.deepEqual(list.map(e => e.id), ['trip', 'night', 'late']);
  assert.equal(list[1].continues, true);
  assert.equal(M.timeLabel(list[1], '2026-12-13'), 'Until 01:30');
  assert.equal(M.timeLabel(list[1], '2026-12-12'), '22:00 to 01:30 Sun');
  assert.equal(M.timeLabel(list[0], '2026-12-13'), 'All day, day 3 of 4 (Fri 11 to Mon 14 Dec)');
  assert.equal(M.timeLabel(list[2], '2026-12-13'), '15:00 to 16:00');
  assert.equal(M.timeLabel({ allDay: true, start: '2026-12-13', end: '2026-12-14', firstDay: '2026-12-13', lastDay: '2026-12-13' }, '2026-12-13'), 'All day');
});

test('today agenda: unfinished only, next is the first unfinished timed event, parity with Up next', () => {
  const now = new Date('2026-12-10T12:30:00Z');
  const raw = { events: [
    ev('done', 'a', '2026-12-10T08:00:00Z', '2026-12-10T09:00:00Z', false, 'Breakfast'),
    ev('gym', 'a', '2026-12-10T18:00:00Z', '2026-12-10T19:00:00Z', false, 'Gym'),
    ev('shop1', 'a', '2026-12-10T19:30:00Z', '2026-12-10T20:15:00Z', false, 'Shop'),
    ev('shop2', 'b', '2026-12-10T19:30:00Z', '2026-12-10T20:15:00Z', false, 'Shop'),
    ev('bins', 'together', '2026-12-10', '2026-12-11', true, 'Bins'),
    ev('tomorrow', 'b', '2026-12-11T09:00:00Z', '2026-12-11T10:00:00Z', false, 'Dentist')
  ] };
  const agenda = M.todayAgenda(M.shapeMonth(raw, '2026-12'), now);
  assert.deepEqual(agenda.allDay.map(e => e.id), ['bins']);
  assert.deepEqual(agenda.timed.map(e => e.id), ['gym', 'shop1']);
  assert.equal(agenda.nextId, 'gym');
  assert.equal(agenda.finishedCount, 1);
  const up = R.shapeUpcoming(raw, now);
  const upToday = up.events.filter(e => e.day === up.today);
  assert.deepEqual([...agenda.allDay, ...agenda.timed].map(e => [e.id, e.person]), upToday.map(e => [e.id, e.person]));
  assert.equal(up.nextId, agenda.nextId);
});

test('nextAfterToday skips today, crosses into the next month, null when nothing', () => {
  const now = new Date('2026-11-30T20:00:00Z');
  const nov = M.shapeMonth({ events: [ev('t', 'a', '2026-11-30T21:00:00Z', '2026-11-30T22:00:00Z')] }, '2026-11');
  const dec = M.shapeMonth({ events: [ev('d2', 'b', '2026-12-03T19:00:00Z', '2026-12-03T20:00:00Z'), ev('d1', 'together', '2026-12-02', '2026-12-03', true)] }, '2026-12');
  assert.equal(M.nextAfterToday([nov, dec], now).id, 'd1');
  assert.equal(M.nextAfterToday([nov], now), null);
  assert.equal(M.nextAfterToday([], now), null);
});

test('labels: relative days and accessible cell names in every state', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  assert.equal(M.relativeLabel('2026-11-30', now), 'Today');
  assert.equal(M.relativeLabel('2026-12-01', now), 'Tomorrow');
  assert.equal(M.relativeLabel('2026-12-12', now), 'In 12 days');
  assert.equal(M.relativeLabel('2026-11-29', now), 'Yesterday');
  assert.equal(M.relativeLabel('2026-11-27', now), '3 days ago');
  assert.equal(M.monthTitle('2026-11'), 'November 2026');
  assert.equal(M.dayTitle('2026-12-12'), 'Saturday 12 December');
  const info = { count: 2, people: ['together', 'a'] };
  assert.equal(M.cellLabel('2026-11-30', info, { today: true }), 'Today, Monday 30 November, 2 events: together, Maya');
  assert.equal(M.cellLabel('2026-12-01', { count: 1, people: ['b'] }), 'Tuesday 1 December, 1 event: Theo');
  assert.equal(M.cellLabel('2026-12-01', null), 'Tuesday 1 December, no events');
  assert.equal(M.cellLabel('2026-12-01', null, { failed: ['Theo'] }), 'Tuesday 1 December, no events in the calendars that loaded');
  assert.equal(M.cellLabel('2026-12-01', null, { state: 'loading' }), 'Tuesday 1 December, events loading');
  assert.equal(M.cellLabel('2026-12-01', info, { state: 'error' }), 'Tuesday 1 December, events unavailable');
});

test('keyboard: arrows, Home/End, PageUp/PageDown across month and year edges', () => {
  assert.equal(M.moveDay('2026-12-01', 'ArrowLeft'), '2026-11-30');
  assert.equal(M.moveDay('2026-12-31', 'ArrowRight'), '2027-01-01');
  assert.equal(M.moveDay('2026-12-03', 'ArrowUp'), '2026-11-26');
  assert.equal(M.moveDay('2026-12-28', 'ArrowDown'), '2027-01-04');
  assert.equal(M.moveDay('2026-12-03', 'Home'), '2026-11-30', 'Monday');
  assert.equal(M.moveDay('2026-12-03', 'End'), '2026-12-06', 'Sunday');
  assert.equal(M.moveDay('2026-12-31', 'PageDown'), '2027-01-31');
  assert.equal(M.moveDay('2027-01-31', 'PageDown'), '2027-02-28', 'clamped to the last day');
  assert.equal(M.moveDay('2027-03-31', 'PageUp'), '2027-02-28');
  assert.equal(M.moveDay('2026-01-15', 'PageUp'), '2025-12-15');
  assert.equal(M.moveDay('2026-01-15', 'a'), null);
});

test('month validation: format and the 12 back / 24 ahead window', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  for (const bad of ['2026-13', 'abc', '2026-1', '', null]) assert.equal(M.isMonth(bad), false);
  assert.equal(M.monthAllowed('2026-11', now), true);
  assert.equal(M.monthAllowed('2025-11', now), true);
  assert.equal(M.monthAllowed('2025-10', now), false);
  assert.equal(M.monthAllowed('2028-11', now), true);
  assert.equal(M.monthAllowed('2028-12', now), false);
  assert.equal(M.monthAllowed('2029-11', now), false);
});

