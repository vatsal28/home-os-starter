'use strict';
require('./home');
// Moving one to-do to another day, and handing it over.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const T = require('../public/todoRules');
const { createChoresApi } = require('../server/chores');
const { ingredientCovered, pantryTokenSets } = require('../server/pantryMatch');
const { servings, ingredients } = require('../server/recipeDetail');

const MON = '2026-12-28', at = { nowIso: 'now', today: MON };
const chore = (repeat, due = MON) => T.normalizeChore({ id: 1, name: 'x', owner: 'a', due, repeat, rev: 1 }, 'now');
const done = (c, today) => T.completeChore(c, { today, nowIso: 'now', by: 'a' }).due;

test('a moved chore goes back to its own schedule afterwards', () => {
  const every3 = { kind: 'every', days: 3 }, sat = { kind: 'weekly', weekday: 6 };
  const moved = T.moveChore(chore(every3), '2026-12-29', at);
  assert.equal(moved.due, '2026-12-29'); assert.equal(moved.movedFrom, MON);
  assert.equal(done(moved, '2026-12-29'), '2026-12-31', 'three days after Monday, not after Tuesday');
  assert.equal(done(chore(every3), MON), '2026-12-31', 'the same day as if it had never moved');
  assert.equal(done(T.moveChore(chore(sat, '2027-01-02'), '2027-01-03', at), '2027-01-03'), '2027-01-09', 'Saturdays stay Saturdays');
  assert.equal(done(T.moveChore(chore({ kind: 'daily' }), '2026-12-29', at), '2026-12-29'), '2026-12-30');
  assert.equal(done(moved, MON), '2026-12-31', 'done early after all');
});

test('a late chore has no dates to go back to: the next one counts from the day it is done', () => {
  const every3 = { kind: 'every', days: 3 };
  for (const late of ['2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24']) { const m = T.moveChore(chore(every3, late), '2026-12-29', at); assert.equal(m.movedFrom, undefined); assert.equal(done(m, '2026-12-29'), '2027-01-01', `${late}: three days, as without a move`); }
  const moved = T.moveChore(chore(every3), '2026-12-29', at);
  assert.equal(done(moved, '2026-12-30'), '2027-01-02', 'moved, then done a day late'); assert.equal(done(moved, '2027-01-05'), '2027-01-08');
  assert.equal(T.moveChore(moved, '2026-12-31', { nowIso: 'now', today: '2026-12-30' }).movedFrom, undefined, 'moved, late, moved again');
});

test('moving twice keeps the first day, moving back forgets it, one-offs just move', () => {
  const every3 = { kind: 'every', days: 3 }, twice = T.moveChore(T.moveChore(chore(every3), '2026-12-29', at), '2026-12-30', at);
  assert.equal(twice.movedFrom, MON); assert.equal(twice.rev, 3);
  assert.equal(T.moveChore(twice, MON, at).movedFrom, undefined);
  assert.equal(T.moveChore(chore({ kind: 'none' }), '2026-12-29', at).movedFrom, undefined);
  assert.equal(T.normalizeChore({ ...twice }, 'now').movedFrom, MON, 'survives a save');
  assert.equal(T.normalizeChore({ ...twice, movedFrom: 'soon' }, 'now').movedFrom, undefined);
});

test('API: move and assign check the revision, refuse the past, and can be undone', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json'); fs.writeFileSync(file, JSON.stringify({ meals: {}, shopping: [{ id: 9, name: 'Milk' }], pantry: [], chores: [{ ...chore({ kind: 'every', days: 3 }) }] }));
  const api = createChoresApi({ stateFile: file, now: () => new Date(`${MON}T12:00:00Z`) });
  const post = async body => { try { return { status: 200, ...(await api.change(body)) }; } catch (e) { if (!e.statusCode) throw e; return { status: e.statusCode, error: e.message, ...e.extra }; } };
  const m = await post({ op: 'move', id: 1, expectRev: 1, due: '2026-12-29' }); assert.equal(m.status, 200); assert.equal(m.chore.movedFrom, MON); assert.equal(m.previous.due, MON);
  assert.equal((await post({ op: 'move', id: 1, expectRev: 1, due: '2026-12-30' })).status, 409, 'an older screen');
  for (const due of ['2026-12-27', 'soon', undefined]) assert.equal((await post({ op: 'move', id: 1, expectRev: 2, due })).status, 400);
  const a = await post({ op: 'assign', id: 1, expectRev: 2, owner: 'b' }); assert.equal(a.chore.owner, 'b'); assert.equal(a.chore.movedFrom, MON, 'handing over keeps the move');
  assert.equal((await post({ op: 'assign', id: 1, expectRev: 3, owner: 'cat' })).status, 400);
  const u = await post({ op: 'restore', id: 1, expectRev: 3, chore: m.previous }); assert.equal(u.chore.due, MON); assert.equal(u.chore.owner, 'a'); assert.equal(u.chore.movedFrom, undefined);
  const e = await post({ op: 'move', id: 1, expectRev: u.chore.rev, due: '2026-12-30' }); const f = await post({ op: 'edit', id: 1, expectRev: e.chore.rev, chore: { name: 'x', owner: 'a', due: '2026-12-31', repeat: { kind: 'every', days: 3 } } }); assert.equal(f.chore.movedFrom, undefined, 'a new date from the form is the new schedule');
  const g = await post({ op: 'move', id: 1, expectRev: f.chore.rev, due: '2027-01-01' }), same = { name: 'renamed', owner: 'b', due: '2027-01-01', repeat: { kind: 'every', days: 3 } };
  const h = await post({ op: 'edit', id: 1, expectRev: g.chore.rev, chore: same }); assert.equal(h.chore.name, 'renamed'); assert.equal(h.chore.movedFrom, '2026-12-31', 'a new name or person is not a new schedule');
  const k = await post({ op: 'edit', id: 1, expectRev: h.chore.rev, chore: { ...same, repeat: { kind: 'every', days: 4 } } }); assert.equal(k.chore.movedFrom, undefined, 'a new repeat is');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).shopping, [{ id: 9, name: 'Milk' }]);
});

test('an oil is not the food it comes from, and advice is not a serving count', () => {
  const has = (pantry, text) => ingredientCovered(text, pantryTokenSets({ pantry: [{ name: pantry }] }));
  assert.equal(has('Mustard Salad Dressing', 'mustard oil'), false); assert.equal(has('Mustard Oil', '2 tbsp mustard oil'), true); assert.equal(has('Mustard Oil', 'mustard greens'), false); assert.equal(has('Olive Oil', 'black olives'), false);
  const why = (name, pantry) => { const [i] = ingredients([name], [{ name: pantry }]); return `${i.have}:${i.from}`; };
  assert.deepEqual([why('curry leaves', 'Curry Masala'), why('vegetable oil', 'Vegetable Mix'), why('extra virgin olive oil', 'Black Olives'), why('curry leaves', 'Curry Leaves'), why('olive oil', 'Olive Oil'), why('rapeseed oil', 'Onion')], ['staple:', 'staple:', 'staple:', 'pantry:', 'pantry:', 'staple:']);
  assert.deepEqual(servings('1+; use 2 eggs per person'), { text: '', known: false }); assert.equal(servings('2 rolls').text, 'makes 2 rolls');
});
