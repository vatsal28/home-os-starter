'use strict';
/* Water, supplements, walks and habits: one tap counts once, Undo gives it back, and the
   kitchen screen never learns a name. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto');
const { app, folder, home, SETTINGS } = require('./home');
const { RoutineStore } = require('../server/routineState');
const DAY = '2026-12-30', SECRETS = ['Zorblax', '37mg', 'Quixotic', 'zinc-x', '08:15', 'Therapy'];
function store(t, { tiles = { water: true, supplement: true, walks: true }, dir = folder(t) } = {}) {
  home('dublin', { tiles }); t.after(() => home());
  const h = { dir, time: new Date(`${DAY}T10:00:00Z`) }; h.open = () => { h.s = new RoutineStore({ dir, now: () => h.time }); return h.s; };
  if (!h.open().config.version) { const c = h.s.getConfig(); c.people.a.supplements = [{ id: 'zinc-x', name: 'Zorblax', dose: '37mg', notes: 'Quixotic', time: '08:15', withFood: true }, { id: 'plain', name: 'Iron', dose: '', notes: '', time: null, withFood: null }]; c.people.a.habits = [{ id: 'h1', name: 'Therapy', kind: 'check', target: 2, schedule: { kind: 'daily' }, private: true }, { id: 'h2', name: 'Read', kind: 'amount', target: 20, unit: 'pages', step: 5, schedule: { kind: 'daily' }, private: false }]; h.s.putConfig({ ifVersion: 0, people: c.people }); }
  h.log = (fields, undo = false, person = 'a') => h.s.write({ id: randomUUID(), person, source: 'phone', ...fields }, undo);
  h.habit = (source, person = 'a') => h.s.board().people[person].habits.filter(x => x.source === source);
  return h;
}
const status = c => e => { assert.equal(e.statusCode, c, e.message); return true; };

test('a new home: water with a goal, no supplements, nobody hidden', t => {
  home('dublin', { tiles: { water: true, supplement: true, walks: false } }); const s = new RoutineStore({ dir: folder(t) }), b = s.board();
  assert.deepEqual(Object.keys(b.people), ['a', 'b']); assert.deepEqual(b.people.a.habits.map(h => [h.key, h.target, h.done]), [['water', 2000, 0]]); assert.equal(b.people.a.lateAt, null);
});
test('the shared screens get counts and handles, never a name, a dose, a time or an id', t => {
  const h = store(t); h.log({ type: 'supplement', supplementId: 'zinc-x', status: 'taken', expectedRevision: null, expectedDay: DAY }); h.log({ type: 'habit', habitId: 'h1', expectedDay: DAY });
  for (const shared of [h.s.board(), h.s.today('a', DAY, true), h.s.getConfig(true), h.s.summary(DAY, DAY, 'a', true)]) for (const word of SECRETS) assert.ok(!JSON.stringify(shared).includes(word), word);
  assert.match(JSON.stringify(h.s.today('a')), /Zorblax.*37mg/, 'their own page has it'); assert.equal(h.habit('custom')[0].name, 'Private habit');
});
test('a tap from the kitchen uses a handle, and the answer never says more', t => {
  const h = store(t), [first] = h.habit('supplement'); assert.match(first.handle, /^sa-[0-9a-f]{24}$/);
  const r = h.log({ type: 'supplement', supplementId: first.handle, status: 'taken', expectedRevision: first.revision, expectedDay: DAY }); assert.equal(r.event.supplementId, first.handle); assert.equal(h.s.events.at(-1).supplementId, 'zinc-x', 'the earliest time comes first');
  const p = h.habit('custom')[0], q = h.log({ type: 'habit', habitId: p.handle, expectedDay: DAY }); assert.equal(q.event.habitId, p.handle); assert.equal(h.habit('custom')[0].done, 1);
});
test('the same tap sent twice counts once, also after a restart', t => {
  const h = store(t), body = { id: randomUUID(), person: 'a', source: 'phone', type: 'water', amountMl: 500 };
  assert.equal(h.s.write(body).deduped, undefined); assert.equal(h.s.write(body).deduped, true); h.open(); assert.equal(h.s.write(body).deduped, true); assert.equal(h.habit('water')[0].done, 500);
  assert.throws(() => h.s.write({ ...body, amountMl: 250 }), status(409), 'the same id for something else');
});
test('Undo gives back exactly that, once', t => {
  const h = store(t), one = h.log({ type: 'water', amountMl: 500 }).event; h.log({ type: 'water', amountMl: 250 });
  assert.equal(h.log({ undoes: one.id }, true).noop, false); assert.equal(h.habit('water')[0].done, 250); assert.equal(h.log({ undoes: one.id }, true).noop, true); assert.equal(h.habit('water')[0].done, 250);
  assert.throws(() => h.log({ undoes: one.id }, true, 'b'), status(400), 'not someone else’s'); assert.throws(() => h.log({ undoes: randomUUID() }, true), status(400));
});
test('a supplement: two phones, one tablet', t => {
  const h = store(t), take = rev => h.log({ type: 'supplement', supplementId: 'plain', status: 'taken', expectedRevision: rev, expectedDay: DAY });
  const { event } = take(null); assert.equal(take(null).noop, true, 'the second phone changes nothing'); h.log({ undoes: event.id, expectedRevision: event.id, expectedDay: DAY }, true);
  assert.throws(() => take(null), status(409), 'a phone that saw neither'); const s = h.s.today('a').supplements.find(x => x.id === 'plain'); assert.equal(s.status, 'not_logged'); assert.equal(take(s.revision).noop, false);
});
test('walks after meals: next one first, counted, undone', t => {
  const h = store(t); let [w] = h.habit('walks'); assert.deepEqual([w.target, w.done, w.next.meal], [3, 0, 'breakfast']);
  const { event } = h.log({ type: 'walk', meal: 'breakfast', expectedRevision: null, expectedDay: DAY }); [w] = h.habit('walks'); assert.deepEqual([w.done, w.next.meal], [1, 'lunch']); assert.equal(h.log({ type: 'walk', meal: 'breakfast', expectedRevision: event.id, expectedDay: DAY }).noop, true);
  h.log({ undoes: event.id, expectedRevision: event.id, expectedDay: DAY }, true); assert.equal(h.habit('walks')[0].done, 0);
  const c = h.s.getConfig(); c.people.a.walkAfter = ['dinner']; h.s.putConfig({ ifVersion: c.version, people: c.people }); assert.equal(h.habit('walks')[0].next.meal, 'dinner'); assert.throws(() => h.log({ type: 'walk', meal: 'lunch', expectedRevision: null, expectedDay: DAY }), status(400));
});
test('the tiles in Settings decide what the board carries; the log keeps everything', t => {
  const h = store(t); h.log({ type: 'water', amountMl: 500 }); const seen = tiles => { home('dublin', { tiles: { water: false, supplement: false, walks: false, ...tiles } }); return [...new Set(h.s.board().people.a.habits.map(x => x.source))]; };
  assert.deepEqual(seen({}), ['custom']); assert.deepEqual(seen({ walks: true }), ['walks', 'custom']); assert.deepEqual(seen({ water: true }), ['water', 'custom']); assert.equal(h.habit('water')[0].done, 500);
});
test('a day that has turned is refused, and midnight is the home’s', t => {
  const h = store(t); h.time = new Date('2026-12-31T00:05:00Z'); assert.throws(() => h.log({ type: 'habit', habitId: 'h2', amount: 5, expectedDay: DAY }), status(409)); assert.equal(h.s.board().day, '2026-12-31');
  home('kolkata', { tiles: { water: true, supplement: true, walks: false } }); h.time = new Date('2026-12-30T19:00:00Z'); assert.equal(h.s.board().day, '2026-12-31'); assert.equal(h.log({ type: 'water', amountMl: 250 }).event.day, '2026-12-31');
});
test('someone who hides their routine is not on the shared screens', t => {
  const h = store(t), c = h.s.getConfig(); c.people.a.visible = false; h.s.putConfig({ ifVersion: c.version, people: c.people }); assert.equal(h.s.board().people.a, null); assert.deepEqual(h.s.today('a', DAY, true).supplements, []); assert.equal(h.s.today('a').supplements.length, 2);
});
test('one adult: only theirs, and the other one’s records are kept for later', t => {
  const h = store(t); h.log({ type: 'water', amountMl: 500 }, false, 'b'); home('dublin', { people: [{ name: 'Maya', color: 'green' }] });
  assert.deepEqual(Object.keys(h.s.board().people), ['a']); assert.throws(() => h.log({ type: 'water', amountMl: 1 }, false, 'b'), status(400)); const c = h.s.getConfig(); assert.deepEqual(Object.keys(c.people), ['a']); assert.doesNotThrow(() => h.s.putConfig({ ifVersion: c.version, people: c.people }));
  home('dublin'); assert.equal(h.habit('water', 'b')[0].done, 500);
});
test('settings: an old copy is refused, a habit is archived and never deleted', t => {
  const h = store(t), c = h.s.getConfig(); assert.throws(() => h.s.putConfig({ ifVersion: 0, people: c.people }), status(409));
  const less = structuredClone(c.people); less.a.habits = []; assert.throws(() => h.s.putConfig({ ifVersion: c.version, people: less }), status(400)); c.people.a.habits[0].archived = true; h.s.putConfig({ ifVersion: c.version, people: c.people }); assert.deepEqual(h.habit('custom').map(x => x.name), ['Read']);
  for (const [k, v] of [['waterPresetsMl', []], ['waterPresetsMl', [0]], ['waterTargetMl', -1], ['remindAt', '9:00'], ['walkAfter', ['tea']], ['supplements', [{ id: 'x', name: '' }]], ['supplements', [{ id: 'x y', name: 'x' }]]]) { const p = structuredClone(h.s.getConfig().people); p.a[k] = v; assert.throws(() => h.s.putConfig({ ifVersion: h.s.config.version, people: p }), status(400), k); }
});
test('nonsense is refused and nothing is written', t => {
  const h = store(t), n = h.s.events.length;
  for (const bad of [{ type: 'water', amountMl: 0 }, { type: 'water', amountMl: 5001 }, { type: 'water', amountMl: 1.5 }, { type: 'steps', totalSteps: 1 }, { type: 'constructor' }, { type: 'water', amountMl: 1, note: 'x' }, { type: 'habit', habitId: 'h2', amount: 0.001, expectedDay: DAY }, { type: 'habit', habitId: 'nope', expectedDay: DAY }, { type: 'supplement', supplementId: 'plain', status: 'skipped', expectedRevision: null, expectedDay: DAY }, { type: 'water', amountMl: 1, source: 'elsewhere' }]) assert.throws(() => h.log(bad), status(400), JSON.stringify(bad));
  assert.throws(() => h.s.write({ id: 'x', person: 'a', source: 'phone', type: 'water', amountMl: 1 }), status(400)); assert.equal(h.s.events.length, n);
});
test('the power went in the middle of a line: that line is put aside, the rest is there', t => {
  const h = store(t); h.log({ type: 'water', amountMl: 500 }); h.log({ type: 'water', amountMl: 250 }); const raw = fs.readFileSync(h.s.logFile, 'utf8'); fs.writeFileSync(h.s.logFile, raw.slice(0, -20));
  const err = console.error; console.error = () => {}; try { h.open(); } finally { console.error = err; } assert.equal(h.habit('water')[0].done, 500); h.log({ type: 'water', amountMl: 100 }); h.open(); assert.equal(h.habit('water')[0].done, 600); assert.ok(fs.existsSync(`${h.s.logFile}.unfinished`));
});
test('a damaged log stops water and habits, not the shopping list', async t => {
  const dir = folder(t); fs.mkdirSync(path.join(dir, 'routine'), { recursive: true }); fs.writeFileSync(path.join(dir, 'routine', 'routine-events.jsonl'), '{"oops": 1}\n');
  const err = console.error; console.error = () => {}; let a; try { a = await app(t, { data: dir, settings: SETTINGS }); } finally { console.error = err; }
  assert.equal((await a.api('GET', '/api/routine/board')).status, 503); assert.equal((await a.api('GET', '/api/state')).status, 200); assert.equal((await a.api('POST', '/api/household', { ops: [{ op: 'shopping.add', item: { id: 1, name: 'Milk' } }] })).status, 200);
});
test('over HTTP: the addresses the page uses', async t => {
  const a = await app(t), id = randomUUID(); assert.equal((await a.api('POST', '/api/routine/events', { id, person: 'a', source: 'phone', type: 'water', amountMl: 500 })).status, 200); assert.equal((await a.api('GET', '/api/routine/board')).json.people.a.habits[0].done, 500);
  assert.equal((await a.api('POST', '/api/routine/events/undo', { id: randomUUID(), person: 'a', source: 'phone', undoes: id })).status, 200); const today = (await a.api('GET', '/api/routine/today?person=b')).json; assert.equal(today.displayName, 'Theo'); assert.equal((await a.api('GET', '/api/routine/today?person=c')).status, 400);
  const s = await a.api('GET', `/api/routine/summary?person=a&from=${today.day}&to=${today.day}&view=shared`); assert.equal(s.json.days.length, 1); assert.equal((await a.api('GET', '/api/routine/summary?person=a&from=2026-01-01&to=2026-12-31')).status, 400);
  assert.deepEqual(Object.keys((await a.api('GET', '/api/routine/reminders')).json).sort(), ['contact', 'publicKey', 'times'], 'never the private key');
});
