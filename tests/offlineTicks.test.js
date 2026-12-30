'use strict';
require('./home');
// Ticks without a signal: an Undo gives back what that tick took, and nothing else.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createHouseholdApi } = require('../server/lists');
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticks-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json'); let clock = new Date('2026-12-29T12:00:00Z');
  fs.writeFileSync(file, JSON.stringify({ meals: {}, chores: [], pantry: [{ id: 'p1', name: 'Rice' }], shopping: ['Peas', 'Milk', 'Eggs'].map((name, i) => ({ id: i + 1, name, checked: false })) }));
  const ticks = path.join(dir, 'ticks.json'), fresh = () => createHouseholdApi({ stateFile: file, ticksFile: ticks, now: () => clock }); let api = fresh();
  return { file, ticks, list: () => JSON.parse(fs.readFileSync(file, 'utf8')).shopping.map(i => i.name), restart: () => { api = fresh(); }, at: iso => { clock = new Date(iso); }, all: ops => api.apply(ops).results.map(r => r.status), one: op => api.apply([op]).results[0].status };
}
const tick = (n, id = 2, who = 'phone') => ({ op: 'shopping.remove', id, tick: `${who}:${id}`, n }), untick = (n, id = 2, who = 'phone', at = 1) => ({ op: 'shopping.untick', id, tick: `${who}:${id}`, n, at });
const ALL = ['Peas', 'Milk', 'Eggs'];

test('tick and Undo: back in its place, even when each is sent twice and the server restarts', t => {
  const h = setup(t); assert.equal(h.one(tick(1)), 'done'); assert.equal(h.one(tick(1)), 'seen'); h.restart(); assert.deepEqual(h.list(), ['Peas', 'Eggs']);
  assert.equal(h.one(untick(2)), 'done'); assert.deepEqual(h.list(), ALL); assert.equal(h.one(untick(2)), 'exists'); assert.deepEqual(h.list(), ALL);
});

test('the review’s case: ticked and undone with no signal, while someone else really bought it', t => {
  const h = setup(t); h.one(tick(5, 2, 'b')); assert.equal(h.one(untick(9)), 'gone'); assert.deepEqual(h.list(), ['Peas', 'Eggs'], 'it stays bought');
  assert.equal(h.one(tick(11)), 'gone'); assert.equal(h.one(untick(12)), 'gone', 'a tick that took nothing gives nothing back'); assert.deepEqual(h.list(), ['Peas', 'Eggs']);
});

test('a page that sends no tick is someone else too', t => { const h = setup(t); assert.equal(h.one({ op: 'shopping.remove', id: 2 }), 'done'); assert.equal(h.one(untick(3)), 'gone'); assert.ok(!h.list().includes('Milk')); });

test('a tick that arrives after its own Undo does nothing', t => { const h = setup(t); assert.equal(h.one(untick(2)), 'exists'); assert.equal(h.one(tick(1)), 'seen'); assert.deepEqual(h.list(), ALL); });

test('tick, a lost Undo, tick again, Undo: still ours to give back', t => { const h = setup(t); h.one(tick(1)); assert.equal(h.one(tick(3)), 'gone'); assert.equal(h.one(untick(4)), 'done'); assert.deepEqual(h.list(), ALL); });

test('once it is back any other way, an old tick can’t bring it back again', t => {
  const h = setup(t); h.one(tick(1)); h.one({ op: 'shopping.add', item: { id: 2, name: 'Milk' } }); h.one(tick(1, 2, 'b')); assert.equal(h.one(untick(2)), 'gone'); assert.ok(!h.list().includes('Milk'));
});

test('someone wrote it down again meanwhile: one Milk, not two', t => { const h = setup(t); h.one(tick(1)); h.one({ op: 'shopping.add', item: { id: 77, name: 'milk' } }); assert.equal(h.one(untick(2)), 'exists'); assert.equal(h.list().filter(n => /milk/i.test(n)).length, 1); });

test('the list could not be saved after the note: the same tick again takes the item off', t => {
  const h = setup(t), real = fs.renameSync; fs.renameSync = (a, b) => { if (b === h.file) throw new Error('disk full'); return real(a, b); };
  try { assert.throws(() => h.one(tick(1)), /disk full/); } finally { fs.renameSync = real; }
  assert.deepEqual(h.list(), ALL); assert.equal(h.one(tick(1)), 'done'); assert.deepEqual(h.list(), ['Peas', 'Eggs']); assert.equal(h.one(tick(1)), 'seen'); assert.equal(h.one(untick(2)), 'done'); assert.deepEqual(h.list(), ALL);
  h.one(tick(3)); h.one({ op: 'shopping.add', item: { id: 2, name: 'Milk' }, at: 1 }); assert.equal(h.one(tick(3)), 'seen', 'written down again since: a repeat leaves it alone'); assert.deepEqual(h.list(), ALL);
});

test('one bad change saves none of them, and leaves no note', t => {
  const h = setup(t); assert.throws(() => h.all([tick(1), { op: 'nope' }]), { statusCode: 400 }); assert.deepEqual(h.list(), ALL); assert.equal(fs.existsSync(h.ticks), false);
  for (const bad of [{ tick: 'a' }, { tick: '', n: 1 }, { tick: 5, n: 1 }, { tick: 'a', n: 1.5 }, { tick: 'a', n: -1 }, { tick: '__proto__', n: 1 }, { tick: 'x'.repeat(201), n: 1 }, { n: 1 }]) assert.throws(() => h.one({ op: 'shopping.remove', id: 2, ...bad }), { statusCode: 400 }, JSON.stringify(bad));
  assert.throws(() => h.one({ op: 'shopping.untick', id: 2 }), { statusCode: 400 }); assert.deepEqual(h.list(), ALL);
});

test('the notes are only notes: unreadable or gone, ticks still work and nothing comes back by mistake', t => {
  const h = setup(t); h.one(tick(1)); fs.writeFileSync(h.ticks, '{oops'); assert.equal(h.one(untick(2)), 'gone'); assert.equal(h.one(tick(1, 1)), 'done'); fs.rmSync(h.ticks); assert.equal(h.one(tick(1, 3)), 'done'); assert.deepEqual(h.list(), []);
});

test('they are kept a month, apart from the lists', t => {
  const h = setup(t); h.one(tick(1)); assert.ok(!fs.readFileSync(h.file, 'utf8').includes('phone:2')); h.at('2027-02-15T12:00:00Z'); h.one(tick(1, 1)); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(h.ticks, 'utf8')).ticks), ['phone:1']);
});
