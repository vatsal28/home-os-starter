'use strict';
require('./home');
// Shopping, pantry and meals: one change at a time, safe to send twice, and meals carry a date.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createHouseholdApi, refreshMeals, nextDate } = require('../server/lists');
const { normalizeState } = require('../server/pantryState');

const SUNDAY = '2026-12-27';
function setup(t, extra = {}, start = `${SUNDAY}T12:00:00Z`) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'household-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, JSON.stringify({ meals: {}, chores: [{ id: 1, name: 'Bins' }], ownNote: 'keep me',
    shopping: [{ id: 1, name: 'Peas', checked: false }, { id: 2, name: 'Milk', checked: false }],
    pantry: [{ id: 'p1', name: 'Onion', quantity: '1 kg', createdAt: 'a', updatedAt: 'a' }, { id: 'p2', name: 'Rice', createdAt: 'a', updatedAt: 'a' }], ...extra }));
  let clock = new Date(start);
  const api = createHouseholdApi({ stateFile: file, ticksFile: path.join(dir, 'ticks.json'), now: () => clock });
  return { api, file, disk: () => JSON.parse(fs.readFileSync(file, 'utf8')), at: iso => { clock = new Date(iso); }, one: op => api.apply([op]).results[0] };
}
const names = l => l.map(i => i.name);

test('two phones: each change lands on what is saved now, and nothing else is touched', t => {
  const h = setup(t);
  h.one({ op: 'shopping.add', item: { id: 10, name: 'Birthday candles' } }); // phone B
  h.one({ op: 'shopping.remove', id: 1 });                                  // phone A, which never saw the candles
  assert.deepEqual(names(h.disk().shopping), ['Birthday candles', 'Milk']);
  assert.deepEqual(h.disk().chores, [{ id: 1, name: 'Bins' }]);
  assert.equal(h.disk().ownNote, 'keep me', 'unknown fields survive');
});

test('undo puts one item back in its place and keeps what the other phone added', t => {
  const h = setup(t), gone = h.one({ op: 'shopping.remove', id: 2 });
  h.one({ op: 'shopping.add', item: { id: 11, name: 'Tofu' }, at: 0 });
  h.one({ op: 'shopping.add', item: gone.item, at: 2 });
  assert.deepEqual(names(h.disk().shopping), ['Tofu', 'Peas', 'Milk']);
});

test('every op can be sent twice', t => {
  const h = setup(t);
  const twice = op => [h.one(op).status, h.one(op).status];
  assert.deepEqual(twice({ op: 'shopping.add', item: { id: 9, name: 'Eggs' } }), ['done', 'exists']);
  assert.equal(h.one({ op: 'shopping.add', item: { id: 99, name: ' eggs ' } }).status, 'exists', 'same name, other phone');
  assert.deepEqual(twice({ op: 'shopping.remove', id: 9 }), ['done', 'gone']);
  assert.deepEqual(twice({ op: 'pantry.tobuy', id: 'p1', shoppingId: 20 }), ['done', 'gone']);
  assert.deepEqual(names(h.disk().shopping), ['Onion', 'Peas', 'Milk']);
  assert.deepEqual(twice({ op: 'pantry.add', id: 'p9', name: 'Oats' }), ['done', 'exists']);
  assert.deepEqual(twice({ op: 'meal.set', day: 'Monday', mealType: 'dinner', slot: { title: 'Dal', recipeId: 4 }, expect: '' }), ['done', 'exists']);
});

test('pantry: move to shopping and Undo restore the exact row; a list item that was already there stays', t => {
  const h = setup(t, { shopping: [{ id: 5, name: 'Onion', checked: false }] });
  const r = h.one({ op: 'pantry.tobuy', id: 'p1', shoppingId: 21 });
  assert.equal(r.shoppingId, null, 'nothing was added, so Undo removes nothing');
  h.one({ op: 'pantry.restore', item: r.item, at: r.at });
  assert.equal(h.disk().pantry[0].id, 'p1'); assert.equal(h.disk().pantry[0].quantity, '1 kg');
  assert.deepEqual(names(h.disk().shopping), ['Onion']);
});

test('pantry edit keeps the amount, refuses a duplicate name and a missing row', t => {
  const h = setup(t);
  assert.equal(h.one({ op: 'pantry.update', id: 'p1', name: 'Red onion', categoryOverride: 'veggies' }).item.quantity, '1 kg');
  assert.throws(() => h.one({ op: 'pantry.update', id: 'p1', name: 'rice' }), { statusCode: 409 });
  assert.throws(() => h.one({ op: 'pantry.update', id: 'nope', name: 'x' }), { statusCode: 404 });
});

test('a bad change in a batch saves none of it', t => {
  const h = setup(t), before = fs.readFileSync(h.file, 'utf8');
  for (const bad of [{ op: 'nope' }, { op: 'constructor' }, { op: 'shopping.add', item: { id: 1.5, name: 'x' } }, { op: 'shopping.add', item: { id: 7, name: ' ' } }, { op: 'meal.set', day: 'Funday', mealType: 'dinner', slot: 'x' }, { op: 'meal.set', day: 'Monday', mealType: 'dinner', slot: {} }])
    assert.throws(() => h.api.apply([{ op: 'shopping.remove', id: 1 }, bad]), { statusCode: 400 }, JSON.stringify(bad));
  assert.throws(() => h.api.apply([]), { statusCode: 400 });
  assert.equal(fs.readFileSync(h.file, 'utf8'), before);
});

test('meals: a plan another phone just changed is refused, for planning and for Undo', t => {
  const h = setup(t), set = (slot, expect) => h.one({ op: 'meal.set', day: 'Tuesday', mealType: 'dinner', slot, expect });
  set({ title: 'Dal', recipeId: 4 }, '');
  assert.throws(() => set({ title: 'Pasta', recipeId: 5 }, ''), { statusCode: 409 });
  set({ title: 'Pasta', recipeId: 5 }, { title: 'Dal', recipeId: 4 });
  assert.throws(() => set('', { title: 'Dal', recipeId: 4 }), { statusCode: 409 });
  assert.equal(h.disk().meals.Tuesday.dinner.title, 'Pasta');
});

test('a planned meal is dated and does not come back next week', t => {
  const h = setup(t);
  h.one({ op: 'meal.set', day: 'Sunday', mealType: 'dinner', slot: { title: 'Paneer toast', recipeId: 2 } });
  h.one({ op: 'meal.set', day: 'Saturday', mealType: 'dinner', slot: 'Leftovers' });
  assert.equal(h.disk().meals.Sunday.dinner.date, SUNDAY);
  assert.equal(h.disk().meals.Saturday.dinner.date, '2027-01-02');
  h.at('2026-12-27T23:59:00Z'); h.api.sweep(); assert.equal(h.disk().meals.Sunday.dinner.title, 'Paneer toast', 'still tonight');
  h.at('2027-01-03T09:00:00Z'); h.api.sweep();
  assert.equal(h.disk().meals.Sunday.dinner, ''); assert.equal(h.disk().meals.Saturday.dinner, '');
});

test('meals written without a date get the next one, stay readable, and dates follow the home', () => {
  const s = { meals: { Sunday: { lunch: 'Soup', dinner: 'Open' }, Wednesday: { dinner: { mode: 'recipe', title: 'Dal', note: 'x' } }, Friday: { lunch: { mode: 'manual', manual: '', status: 'skip' } }, notes: 'hi' } };
  assert.equal(refreshMeals(s, SUNDAY), true);
  assert.deepEqual(s.meals.Sunday, { lunch: { mode: 'manual', title: 'Soup', manual: 'Soup', date: SUNDAY }, dinner: 'Open' });
  assert.deepEqual(s.meals.Wednesday.dinner, { mode: 'recipe', title: 'Dal', note: 'x', date: '2026-12-30' });
  assert.equal(s.meals.Friday.lunch.date, '2027-01-01'); assert.equal(s.meals.notes, 'hi');
  assert.equal(refreshMeals(s, SUNDAY), false, 'stable once dated');
  s.meals.Monday = { dinner: { title: 'Dal', date: '2026-12-30' } }; refreshMeals(s, SUNDAY);
  assert.equal(s.meals.Monday.dinner.date, '2026-12-28', 'a slot copied to another weekday is dated again');
  assert.equal(nextDate('Sunday', SUNDAY), SUNDAY); assert.equal(nextDate('Saturday', SUNDAY), '2027-01-02');
});

test('Thursday evening approval: next Thursday keeps its own date and survives the night', t => {
  const h = setup(t, {}, '2026-12-31T18:30:00Z');
  const plan = [['Friday', '2027-01-01'], ['Saturday', '2027-01-02'], ['Sunday', '2027-01-03'], ['Monday', '2027-01-04'], ['Tuesday', '2027-01-05'], ['Wednesday', '2027-01-06'], ['Thursday', '2027-01-07']];
  h.api.apply(plan.map(([day, date]) => ({ op: 'meal.set', day, mealType: 'dinner', slot: { title: `${day} dal`, date } })));
  const dates = () => plan.map(([day]) => h.disk().meals[day].dinner.date);
  assert.deepEqual(dates(), plan.map(p => p[1]));
  h.at('2027-01-01T00:05:00Z'); h.api.sweep();
  assert.deepEqual(dates(), plan.map(p => p[1]), 'nothing wiped overnight');
  h.at('2027-01-08T00:05:00Z'); h.api.sweep(); assert.equal(h.disk().meals.Thursday.dinner, '');
});

test('meal dates: the same dish can move to next week, Undo keeps the date, a wrong date is replaced', t => {
  const h = setup(t, {}, '2026-12-31T18:30:00Z');
  const set = (slot, expect) => h.one({ op: 'meal.set', day: 'Thursday', mealType: 'dinner', slot, expect });
  set({ title: 'Dal' }); assert.equal(h.disk().meals.Thursday.dinner.date, '2026-12-31');
  assert.equal(set({ title: 'Dal', date: '2027-01-07' }).status, 'done'); assert.equal(h.disk().meals.Thursday.dinner.date, '2027-01-07');
  assert.equal(set({ title: 'Dal' }).status, 'exists'); assert.equal(h.disk().meals.Thursday.dinner.date, '2027-01-07');
  const before = h.disk().meals.Thursday.dinner; set('', before); set(before, ''); assert.equal(h.disk().meals.Thursday.dinner.date, '2027-01-07');
  for (const date of ['2026-12-24', '2027-01-06', '2027-02-30', 'soon', 7, null]) { set(''); set({ title: 'Pasta', date }); assert.equal(h.disk().meals.Thursday.dinner.date, '2026-12-31', String(date)); }
});

test('shopping ids that are no ids are made usable, the same way on every read', () => {
  const read = () => normalizeState({ shopping: [{ id: 1, name: 'Peas' }, { id: 5.5, name: 'Milk' }, { name: 'Tofu' }, { id: null, name: 'Tofu' }, { id: 'agent-1', name: 'Rice' }, { id: { a: 1 }, name: 'Oats' }] }).shopping;
  const ids = read().map(i => i.id);
  assert.deepEqual([ids[0], ids[1], ids[4]], [1, 'item-milk', 'agent-1'], 'good ids are left alone');
  assert.ok(ids.every(id => Number.isSafeInteger(id) || (typeof id === 'string' && id))); assert.equal(new Set(ids).size, 6);
  assert.deepEqual(read().map(i => i.id), ids);
});

test('an item with a decimal id on disk can be ticked with the others', t => {
  const h = setup(t, { shopping: [{ id: 1, name: 'Peas' }, { id: 5.5, name: 'Milk' }, { id: 3, name: 'Tofu' }] });
  h.api.apply([1, 'item-milk', 3].map(id => ({ op: 'shopping.remove', id }))); assert.deepEqual(h.disk().shopping, []);
});

