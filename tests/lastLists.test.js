'use strict';
require('./home');
// The kept lists: whole, dated, dropped in time, and only ever shown.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../public/lastLists');
const box = (full = false) => { const m = new Map(); return { m, full, getItem: k => m.has(k) ? m.get(k) : null, setItem(k, v) { if (this.full) throw new Error('full'); m.set(k, String(v)); }, removeItem: k => { m.delete(k); } }; };
const T = Date.parse('2026-12-29T10:42:00Z'), DAY = 864e5, TEXT = JSON.stringify({ shopping: [{ id: 1, name: 'Milk' }], pantry: [], meals: {} });

test('kept byte for byte; the time moves on also when nothing changed', () => { const s = box(); L.save(s, TEXT, T); assert.deepEqual(L.load(s, T + 5), { text: TEXT, at: T }); L.save(s, TEXT, T + 60000); assert.equal(L.load(s, T + 70000).at, T + 60000); });
test('dropped after seven days, from another version, from the future, or damaged; and then really gone', () => {
  const s = box(), keep = () => { s.full = false; L.save(s, TEXT, T); };
  keep(); assert.ok(L.load(s, T + 7 * DAY - 1)); keep(); assert.equal(L.load(s, T + 7 * DAY), null); assert.equal(s.m.size, 0); keep(); assert.equal(L.load(s, T - DAY), null);
  for (const bad of [`v0\n${TEXT}`, TEXT, 'v1\n{"shop', 'v1\n[]', 'v1\nnull', 'v1\n{"shopping":[],"pantry":[]}']) { keep(); s.m.set('home-last-lists', bad); assert.equal(L.load(s, T), null, bad); assert.equal(s.m.size, 0); }
  keep(); s.m.set('home-last-lists-at', 'soon'); assert.equal(L.load(s, T), null);
});
test('a full device keeps nothing rather than old lists with a new time', () => { const s = box(); L.save(s, TEXT, T); s.full = true; L.save(s, TEXT.replace('Milk', 'Eggs'), T + 1); assert.equal(L.load(s, T + 2), null); });
test('a private window that refuses storage is not an error', () => { const no = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } }; L.save(no, TEXT, T); assert.equal(L.load(no, T), null); });
test('10:42 today, Sunday 10:42 before; Dublin’s day and clock, summer too', () => {
  assert.equal(L.when(T, T + 3600e3), '10:42'); assert.equal(L.when(T - 2 * DAY, T), 'Sunday 10:42'); assert.equal(L.when(Date.parse('2026-12-28T23:59:00Z'), Date.parse('2026-12-29T00:01:00Z')), 'Monday 23:59'); assert.equal(L.when(Date.parse('2026-07-01T23:30:00Z'), Date.parse('2026-07-02T09:00:00Z')), '00:30');
});
test('only meals whose date has passed go', () => {
  const s = { meals: { Monday: { lunch: 'typed', dinner: { title: 'a', date: '2026-12-28' } }, Tuesday: { dinner: { title: 'b', date: '2026-12-29' } }, Friday: { dinner: { title: 'c' }, lunch: { title: 'd', date: 'soon' } }, Sunday: null } };
  assert.equal(L.dropPassedMeals(s, '2026-12-29'), true); assert.equal(s.meals.Monday.dinner, ''); assert.equal(s.meals.Monday.lunch, 'typed'); assert.equal(s.meals.Tuesday.dinner.title, 'b'); assert.equal(s.meals.Friday.dinner.title, 'c'); assert.equal(s.meals.Friday.lunch.title, 'd'); assert.equal(L.dropPassedMeals(s, '2026-12-29'), false); assert.equal(L.dropPassedMeals({}, 'x'), false);
});
test('no signal, Home OS not answering, and signed out are three things', () => {
  const r = (o, type = 'application/json') => ({ ok: true, status: 200, type: 'basic', headers: { get: () => type }, ...o });
  assert.equal(L.reason({ online: false }), 'signal'); assert.equal(L.reason({ online: true }), 'server'); assert.equal(L.reason({ response: r({ ok: false, status: 502 }, 'text/html') }), 'server');
  for (const x of [r({ type: 'opaqueredirect', status: 0, ok: false }), r({ redirected: true }), r({ ok: false, status: 401 }), r({}, 'text/html')]) assert.equal(L.reason({ response: x }), 'signin');
});
test('one message says why, how old, and what waits', () => {
  const m = o => L.message({ now: T, ...o }); assert.equal(m({ why: 'signal', at: T }), 'No signal. Lists from 10:42.'); assert.equal(m({ why: 'server', at: T, waiting: 2 }), 'Home OS isn’t answering. Lists from 10:42. 2 ticks waiting to be sent.'); assert.equal(m({ why: 'signin', at: T, waiting: 1, changes: true }), 'Signed out. Lists from 10:42. 1 change waiting to be sent.');
  assert.equal(m({ why: 'signal' }), 'No signal. Your lists couldn’t load.'); assert.equal(m({ at: T }), ''); assert.equal(m({ at: T, late: true }), 'Lists from 10:42. Checking for changes…');
});

const page = () => ['index.html', ...fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.js') && read('index.html').includes(`src="/${f}?`))];
