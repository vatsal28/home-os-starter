'use strict';
require('./home');
// The order of to-dos, repeats, and who gets what.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('../public/todoRules');

const TODAY = '2026-11-29'; // a Sunday
const NOW = '2026-11-29T12:00:00.000Z';
const chore = (o) => T.normalizeChore({ id: o.id, name: o.name || o.id, owner: o.owner || 'a', due: o.due, repeat: o.repeat || { kind: 'none' }, completed: o.completed, waitingSince: o.waitingSince || '2026-11-01T00:00:00.000Z', lastDoneDay: o.lastDoneDay, lastDoneBy: o.lastDoneBy, rev: 1 }, NOW);
const keys = (r, p) => r.people[p].top.map(i => i.id);

test('ranking: overdue first, then today, then soonest due, then undated', () => {
  const chores = [
    chore({ id: 'later', due: '2026-12-03' }),
    chore({ id: 'today', due: TODAY }),
    chore({ id: 'undated', due: '' }),
    chore({ id: 'old', due: '2026-11-20' }),
    chore({ id: 'tomorrow', due: '2026-11-30' }),
    chore({ id: 'recent-overdue', due: '2026-11-28' }),
  ];
  const r = T.buildTop3({ chores, today: TODAY, limit: 10 });
  assert.deepEqual(keys(r, 'a'), ['old', 'recent-overdue', 'today', 'tomorrow', 'later', 'undated']);
  assert.deepEqual(r.people.a.top.map(i => i.status), ['overdue', 'overdue', 'today', 'upcoming', 'upcoming', 'undated']);
  const top3 = T.buildTop3({ chores, today: TODAY });
  assert.deepEqual(keys(top3, 'a'), ['old', 'recent-overdue', 'today']);
  assert.equal(top3.people.a.open, 6);
});

test('ties go to the one waiting longest; the order never depends on input order', () => {
  const a = chore({ id: 'a', due: TODAY, waitingSince: '2026-11-25T08:00:00.000Z' });
  const b = chore({ id: 'b', due: TODAY, waitingSince: '2026-11-10T08:00:00.000Z' });
  const c = chore({ id: 'c', due: TODAY, waitingSince: '2026-11-27T08:00:00.000Z' });
  const d = chore({ id: 'd', name: 'c', due: TODAY, waitingSince: '2026-11-27T08:00:00.000Z' });
  const orders = [[a, b, c, d], [d, c, b, a], [c, a, d, b]];
  for (const o of orders) assert.deepEqual(keys(T.buildTop3({ chores: o, today: TODAY, limit: 4 }), 'a'), ['b', 'a', 'c', 'd']);
});

test('done one-offs never rank; repeating chores always have a next date', () => {
  const r = T.buildTop3({ chores: [chore({ id: 'x', due: TODAY, completed: true }), chore({ id: 'y', due: TODAY, repeat: { kind: 'daily' }, completed: true })], today: TODAY });
  assert.deepEqual(keys(r, 'a'), ['y']);
});

test('each person gets their own Top 3, built from chores only', () => {
  const chores = [chore({ id: 's1', owner: 'b', due: TODAY }), chore({ id: 'v1', owner: 'a', due: '2026-11-30' })];
  const r = T.buildTop3({ chores, today: TODAY });
  assert.deepEqual(keys(r, 'a'), ['v1']);
  assert.deepEqual(keys(r, 'b'), ['s1']);
  for (const p of ['a', 'b']) assert.ok(r.people[p].top.every(i => i.source === 'chore'));
  // A stray tasks input from an old caller is ignored: tasks never become candidates.
  const tasks = [{ id: 'list:t1', title: 'File tax return', due: '2026-11-27' }];
  const r2 = T.buildTop3({ chores, tasks, tasksDoneToday: 5, today: TODAY });
  assert.deepEqual(r2, r);
  assert.ok(!JSON.stringify(r2).includes('File tax return'));
});

test('"either" goes to whoever has fewer items that day', () => {
  // Maya has two things today, Theo one: the either chore due today goes to Theo.
  const base = [chore({ id: 'v1', owner: 'a', due: TODAY }), chore({ id: 'v2', owner: 'a', due: TODAY }), chore({ id: 's1', owner: 'b', due: TODAY })];
  let r = T.buildTop3({ chores: [...base, chore({ id: 'e1', owner: 'either', due: TODAY })], today: TODAY });
  assert.ok(keys(r, 'b').includes('e1')); assert.ok(!keys(r, 'a').includes('e1'));
  assert.equal(r.people.b.top.find(i => i.id === 'e1').fromEither, true);
  // Two either chores today: the first evens it up (2-2), the second breaks the tie by total load.
  r = T.buildTop3({ chores: [...base, chore({ id: 'e1', owner: 'either', due: TODAY, waitingSince: '2026-11-01T00:00:00.000Z' }), chore({ id: 'e2', owner: 'either', due: TODAY, waitingSince: '2026-11-02T00:00:00.000Z' }), chore({ id: 'vlater', owner: 'a', due: '2026-12-10' })], today: TODAY, limit: 10 });
  assert.ok(keys(r, 'b').includes('e1'));
  assert.ok(keys(r, 'b').includes('e2'), 'Maya has more items overall, so the 2-2 tie goes to Theo');
  // Overdue either items count as today; a future either item is judged on its own day.
  r = T.buildTop3({ chores: [...base, chore({ id: 'efuture', owner: 'either', due: '2026-12-01' }), chore({ id: 'sdec1', owner: 'b', due: '2026-12-01' })], today: TODAY, limit: 10 });
  assert.ok(keys(r, 'a').includes('efuture'), 'Theo already has one on 1 Dec, Maya none');
});

test('"either" stays put when someone ticks something off today', () => {
  // Maya ticked a daily chore today (it moved to tomorrow); that still counts as his item today.
  const chores = [
    chore({ id: 'vd', owner: 'a', due: '2026-11-30', repeat: { kind: 'daily' }, lastDoneDay: TODAY, lastDoneBy: 'a' }),
    chore({ id: 'e1', owner: 'either', due: TODAY }),
  ];
  const r = T.buildTop3({ chores, today: TODAY });
  assert.ok(keys(r, 'b').includes('e1'));
  // Same for a one-off he finished today.
  const r2 = T.buildTop3({ chores: [chore({ id: 'vo', owner: 'a', due: TODAY, completed: true, lastDoneDay: TODAY, lastDoneBy: 'a' }), chore({ id: 'e1', owner: 'either', due: TODAY })], today: TODAY });
  assert.deepEqual(keys(r2, 'b'), ['e1']);
});

test('equal days and equal totals: a stable, deterministic split', () => {
  const e = chore({ id: 'e1', owner: 'either', due: TODAY });
  const a = T.buildTop3({ chores: [e], today: TODAY }), b = T.buildTop3({ chores: [e], today: TODAY });
  assert.deepEqual(a, b);
  const who = T.hashParity(`e1|${TODAY}`) ? 'b' : 'a';
  assert.deepEqual(keys(a, who), ['e1']);
});

test('repeat rules: next date after ticking off (on time, late, early)', () => {
  const daily = { kind: 'daily' }, every3 = { kind: 'every', days: 3 }, sat = { kind: 'weekly', weekday: 6 };
  assert.equal(T.nextDue(daily, TODAY, TODAY), '2026-11-30');
  assert.equal(T.nextDue(daily, '2026-11-25', TODAY), '2026-11-30', 'late: from today');
  assert.equal(T.nextDue(daily, '2026-11-30', TODAY), '2026-12-01', 'early: from the due date');
  assert.equal(T.nextDue(every3, TODAY, TODAY), '2026-12-02');
  assert.equal(T.nextDue(sat, '2026-11-28', TODAY), '2026-12-05', 'overdue Saturday chore done Sunday: next Saturday');
  assert.equal(T.nextDue(sat, '2026-12-05', '2026-12-05'), '2026-12-12', 'done on the day: a week later');
  assert.equal(T.nextDue({ kind: 'weekly', weekday: 1 }, TODAY, TODAY), '2026-11-30');
  const c = chore({ id: 'r', due: TODAY, repeat: daily });
  const done = T.completeChore(c, { today: TODAY, nowIso: NOW, by: 'b' });
  assert.equal(done.due, '2026-11-30'); assert.equal(done.completed, false); assert.equal(done.lastDoneBy, 'b');
  assert.equal(done.lastDoneDay, TODAY); assert.equal(done.rev, 2); assert.equal(done.waitingSince, NOW);
  const one = T.completeChore(chore({ id: 'o', due: TODAY }), { today: TODAY, nowIso: NOW, by: 'a' });
  assert.equal(one.completed, true); assert.equal(one.completedAt, NOW); assert.equal(one.due, TODAY);
});

test('input validation', () => {
  const ok = { name: ' Bins  out ', owner: 'either', due: TODAY, repeat: { kind: 'weekly', weekday: 2 } };
  assert.deepEqual(T.validateChoreInput(ok).value, { name: 'Bins out', owner: 'either', due: TODAY, repeat: { kind: 'weekly', weekday: 2 } });
  for (const bad of [{ ...ok, name: '' }, { ...ok, owner: 'dara' }, { ...ok, due: '2026-02-30' }, { ...ok, repeat: { kind: 'every', days: 1 } }, { ...ok, repeat: { kind: 'weekly', weekday: 7 } }, { ...ok, repeat: { kind: 'hourly' } }])
    assert.equal(T.validateChoreInput(bad).ok, false, JSON.stringify(bad));
});

test('labels are short and British', () => {
  assert.equal(T.dueLabel(TODAY, TODAY), 'Today');
  assert.equal(T.dueLabel('2026-11-30', TODAY), 'Tomorrow');
  assert.equal(T.dueLabel('2026-11-28', TODAY), 'Overdue since yesterday');
  assert.equal(T.dueLabel('2026-11-26', TODAY), 'Overdue 3 days');
  assert.equal(T.dueLabel('2026-12-03', TODAY), 'Thursday');
  assert.equal(T.dueLabel('2026-12-10', TODAY), 'Thu 10 Dec');
  assert.equal(T.repeatLabel({ kind: 'weekly', weekday: 6 }), 'Every Saturday');
  assert.equal(T.repeatLabel({ kind: 'every', days: 3 }), 'Every 3 days');
  assert.equal(T.homeDateKey(new Date('2026-06-30T23:30:00Z')), '2026-07-01', 'Dublin summer time');
  assert.equal(T.homeDateKey(new Date('2026-12-31T23:30:00Z')), '2026-12-31');
});
