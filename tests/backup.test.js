'use strict';
// One copy a day, 14 kept, and a restore that can itself be undone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { app } = require('./home');
const { backup, restore, list, KEEP } = require('../server/backup');
const add = (a, name) => a.lists.apply([{ op: 'shopping.add', item: { id: `x-${name}`, name } }]), shopping = a => a.lists.view().shopping.map(i => i.name);

test('the first start of a day makes a copy, a second one does not', async t => {
  let now = new Date('2026-12-30T09:00:00Z'); const a = await app(t, { now: () => now }); assert.deepEqual(list(a.folder), ['2026-12-30']); add(a, 'Milk');
  assert.equal(backup(a.folder, { day: '2026-12-30', recipes: a.recipes }).made, false);
  const at = path.join(a.folder.backups, '2026-12-30'); for (const f of ['settings.json', 'state.json', 'push.json', 'recipes.sqlite', 'routine/routine-config.json', 'complete']) assert.ok(fs.existsSync(path.join(at, f)), f);
  await a.stop(); now = new Date('2026-12-31T09:00:00Z'); const log = console.log; console.log = () => {}; try { const b = await app(t, { data: a.folder.dir, settings: null, now: () => now }); assert.deepEqual(list(b.folder), ['2026-12-30', '2026-12-31']); } finally { console.log = log; }
});
test('fourteen are kept, the oldest goes, and a half made one never counts', async t => {
  const a = await app(t, { now: () => new Date('2026-12-01T12:00:00Z') }); for (let i = 1; i <= 17; i++) backup(a.folder, { day: `2026-12-${String(i).padStart(2, '0')}`, recipes: a.recipes });
  assert.equal(KEEP, 14); assert.deepEqual([list(a.folder).length, list(a.folder)[0], list(a.folder).at(-1)], [14, '2026-12-04', '2026-12-17']);
  fs.mkdirSync(path.join(a.folder.backups, '2026-12-18')); fs.mkdirSync(path.join(a.folder.backups, 'making-1')); assert.equal(list(a.folder).at(-1), '2026-12-17'); assert.throws(() => restore(a.folder, '2026-12-18'), /no backup/); backup(a.folder, { day: '2026-12-18', recipes: a.recipes }); assert.equal(list(a.folder).at(-1), '2026-12-18'); assert.ok(!fs.existsSync(path.join(a.folder.backups, 'making-1')));
  for (const day of ['../x', '2026-12', '', 'before-restore']) assert.throws(() => backup(a.folder, { day }), /day like/); assert.throws(() => restore(a.folder, '../../etc'), /no backup/);
});
test('everything comes back, and back again', async t => {
  const a = await app(t); add(a, 'Milk'); a.routine.write({ id: require('node:crypto').randomUUID(), person: 'a', source: 'phone', type: 'water', amountMl: 500 }); backup(a.folder, { day: '2026-12-01', recipes: a.recipes });
  add(a, 'Eggs'); a.recipes.remove(1); a.settings.save({ theme: 'dark' }, 1); await a.stop();
  restore(a.folder, '2026-12-01'); let b = await app(t, { data: a.folder.dir, settings: null }); assert.deepEqual(shopping(b), ['Milk']); assert.equal(b.recipes.find({}, b.lists.view()).total, 8); assert.equal(b.settings.value.theme, 'auto'); assert.equal(b.routine.events.length, 1); await b.stop();
  restore(a.folder, 'before'); b = await app(t, { data: a.folder.dir, settings: null }); assert.deepEqual(shopping(b), ['Eggs', 'Milk']); assert.equal(b.recipes.find({}, b.lists.view()).total, 7); assert.equal(b.settings.value.theme, 'dark'); await b.stop();
  restore(a.folder, 'before'); b = await app(t, { data: a.folder.dir, settings: null }); assert.deepEqual(shopping(b), ['Milk'], 'before can be undone too');
});
test('a copy made by hand never replaces another one, and each kind keeps its own fourteen', async t => {
  const a = await app(t); add(a, 'Milk'); const day = list(a.folder)[0]; backup(a.folder, { day: `${day}-0900`, again: true, recipes: a.recipes }); add(a, 'Eggs'); backup(a.folder, { day: `${day}-0901`, again: true, recipes: a.recipes });
  assert.deepEqual(list(a.folder), [day, `${day}-0900`, `${day}-0901`]); for (let i = 10; i < 30; i++) backup(a.folder, { day: `${day}-12${i}`, again: true, recipes: a.recipes });
  assert.equal(list(a.folder).filter(n => n.length > 10).length, KEEP); assert.ok(list(a.folder).includes(day), 'the daily copy is not pushed out');
  await a.stop(); restore(a.folder, `${day}-1229`); const b = await app(t, { data: a.folder.dir, settings: null }); assert.deepEqual(shopping(b), ['Eggs', 'Milk']); assert.throws(() => backup(a.folder, { day: `${day}-9` }), /day like/);
});
