'use strict';
// To-dos over HTTP: every change names the version it saw, and can be undone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { app, SETTINGS } = require('./home');
const now = () => new Date('2026-12-30T12:00:00Z'), once = (name, owner = 'a', due = '2026-12-30') => ({ name, owner, due, repeat: { kind: 'none' } });

test('add, tick off, undo, change, delete, and the lists are never touched', async t => {
  const a = await app(t, { now }), post = b => a.api('POST', '/api/chores', b); await a.api('POST', '/api/household', { ops: [{ op: 'shopping.add', item: { id: 1, name: 'Milk' } }] });
  const add = (await post({ op: 'add', chore: { ...once('Bins', 'b'), repeat: { kind: 'every', days: 3 } } })).json; assert.equal(add.chore.rev, 1); assert.equal(add.top3.people.b.items[0].title, 'Bins');
  const done = (await post({ op: 'complete', id: add.chore.id, expectRev: 1, person: 'a' })).json; assert.equal(done.chore.due, '2027-01-02'); assert.equal(done.chore.lastDoneBy, 'a');
  assert.equal((await post({ op: 'complete', id: add.chore.id, expectRev: 1 })).status, 409, 'an old copy'); const back = (await post({ op: 'restore', id: add.chore.id, expectRev: done.chore.rev, chore: done.previous })).json; assert.equal(back.chore.due, '2026-12-30');
  const edit = (await post({ op: 'edit', id: add.chore.id, expectRev: back.chore.rev, chore: once('Bins out', 'either') })).json; assert.equal(edit.chore.name, 'Bins out'); assert.equal((await post({ op: 'delete', id: add.chore.id, expectRev: edit.chore.rev })).status, 200); assert.deepEqual((await a.api('GET', '/api/chores')).json.chores, []); assert.equal((await post({ op: 'delete', id: add.chore.id, expectRev: 1 })).status, 404);
  assert.deepEqual((await a.api('GET', '/api/state')).json.shopping.map(i => i.name), ['Milk']);
});
test('a one-off is done, and can come back', async t => {
  const a = await app(t, { now }), post = b => a.api('POST', '/api/chores', b), { chore } = (await post({ op: 'add', chore: once('Card') })).json;
  const done = (await post({ op: 'complete', id: chore.id, expectRev: 1, person: 'a' })).json; assert.equal(done.chore.completed, true); assert.equal(done.top3.people.a.open, 0); assert.equal((await post({ op: 'complete', id: chore.id, expectRev: 2 })).status, 409); assert.equal((await post({ op: 'reopen', id: chore.id, expectRev: 2 })).json.top3.people.a.open, 1);
});
test('what makes no sense is refused with a reason', async t => {
  const a = await app(t, { now }), post = b => a.api('POST', '/api/chores', b);
  for (const bad of [{}, { op: 'add' }, { op: 'add', chore: once('') }, { op: 'add', chore: once('x', 'nobody') }, { op: 'add', chore: once('x', 'a', 'soon') }, { op: 'add', chore: { ...once('x'), repeat: { kind: 'every', days: 1 } } }, { op: 'dance' }]) { const r = await post(bad); assert.equal(r.status, 400, JSON.stringify(bad)); assert.ok(r.json.error.length > 5); }
});
test('one adult: no owner needed, and "either" is theirs', async t => {
  const a = await app(t, { now, settings: { ...SETTINGS, people: [{ name: 'Maya', color: 'teal' }] } }), r = await a.api('POST', '/api/chores', { op: 'add', chore: { name: 'Bins', due: '2026-12-30' } }); assert.equal(r.json.chore.owner, 'a'); assert.deepEqual(Object.keys(r.json.top3.people), ['a']);
});
