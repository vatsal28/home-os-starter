'use strict';
require('./home');
// A late supplement, and one notification to the phones that asked. Nothing here is really sent.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const Push = require('../server/webPush'), { Reminders } = require('../server/reminders'), { RoutineStore, dayKey, clock } = require('../server/routineState');
const SECRET = 'Zzsecret tablet', DAY = '2026-12-30';
const phone = (n = 1) => { const e = crypto.createECDH('prime256v1'); return { endpoint: `https://fcm.googleapis.com/fcm/send/phone-${n}`, keys: { p256dh: Push.b64(e.generateKeys()), auth: Push.b64(crypto.randomBytes(16)) } }; };
function home(t, { now = '10:00', supplements = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-remind-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const h = { dir, time: now, day: DAY, sent: [], answer: 'sent', contact: 'mailto:owner@example.test', now: () => new Date(`${h.day}T${h.time}:00Z`) }; // December: Dublin is UTC
  h.store = new RoutineStore({ dir, now: h.now });
  const people = structuredClone(h.store.config.people); people.b.supplements = Array.from({ length: supplements }, (_, i) => ({ id: `s${i}`, name: `${SECRET} ${i}`, dose: '1 mg' })); h.store.putConfig({ ifVersion: 0, people });
  h.make = () => new Reminders({ store: h.store, file: path.join(dir, 'push.json'), contact: () => h.contact, clock: () => ({ day: dayKey(h.now()), time: clock(h.now()) }), send: async (d, message, opt) => { h.sent.push({ to: d.endpoint.slice(-1), at: h.time, message, opt }); return typeof h.answer === 'function' ? h.answer(d) : h.answer; } });
  h.r = h.make(); h.at = async (time, day = h.day) => { h.time = time; h.day = day; h.sent = []; await h.r.tick(); return h.sent; };
  h.mark = status => h.store.write({ id: crypto.randomUUID(), person: 'b', source: 'phone', type: 'supplement', supplementId: 's0', status, expectedRevision: h.store.revision('b', h.day, 'supplementId', 's0'), expectedDay: h.day });
  return h;
}

test('the encryption is the standard’s: RFC 8291’s own example, byte for byte', () => {
  const body = Push.encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: Push.unb64('DGv6ra1nlYgDCS1FRnbzlw'), privateKey: Push.unb64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  assert.equal(Push.b64(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('each message is signed for that push service, for half a day, by this house’s key', async () => {
  const vapid = Push.newKeys(), sub = phone(); let got;
  assert.equal(await Push.send(sub, { title: 'x' }, { vapid, subject: 'https://example.test', topic: 'a', fetch: async (u, o) => { got = { u, ...o }; return { status: 201 }; } }), 'sent');
  const [, t, k] = got.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/), [h, c, s] = t.split('.'), claims = JSON.parse(Push.unb64(c)), raw = Push.unb64(k);
  assert.equal(k, vapid.publicKey); assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.equal(claims.sub, 'https://example.test'); assert.ok(claims.exp - Date.now() / 1000 < 86400 && claims.exp > Date.now() / 1000);
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: Push.b64(raw.subarray(1, 33)), y: Push.b64(raw.subarray(33)) } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Push.unb64(s))); assert.equal(got.headers['Content-Encoding'], 'aes128gcm');
  for (const [status, want] of [[410, 'gone'], [404, 'gone'], [429, 'failed'], [500, 'failed'], [302, 'failed']]) assert.equal(await Push.send(sub, {}, { vapid, subject: 'https://example.test', fetch: async () => ({ status }) }), want);
  assert.equal(await Push.send(sub, {}, { vapid, subject: 'https://example.test', fetch: async () => { throw Error('offline'); } }), 'failed');
});
test('a refusal is written down once for each reason, and never says which phone', async t => {
  const said = [], err = console.error; console.error = x => said.push(x); t.after(() => { console.error = err; });
  const send = fetch => Push.send(phone(7), {}, { vapid: Push.newKeys(), subject: 'https://example.test', fetch });
  for (const status of [403, 403, 201, 410, 403]) await send(async () => ({ status })); await send(async () => { throw Error('offline'); });
  console.error = err; assert.deepEqual(said, ['Reminder refused by fcm.googleapis.com: 403', 'Reminder not sent to fcm.googleapis.com: offline']);
});
test('the server only ever calls a browser’s own push service', () => {
  for (const u of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://db5p.notify.windows.com/w/?token=a']) assert.ok(Push.allowed(u), u);
  for (const u of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://a@fcm.googleapis.com/', 'https://127.0.0.1/a', 'https://evil-push.apple.com.example.org/a', 'https://evilpush.apple.com/a', 'https://example.org/fcm.googleapis.com', 'file:///etc/passwd', '', null]) assert.ok(!Push.allowed(u), String(u));
});

test('one message at the time, not before, not twice, and again the next day', async t => {
  const h = home(t); assert.equal((await h.r.device({ subscription: phone(), person: 'b', on: true })).test, 'sent'); assert.match(h.sent[0].message.body, /Theo’s supplement isn’t ticked by 11:00/);
  assert.equal((await h.at('10:59')).length, 0); const [m] = await h.at('11:00'); assert.deepEqual(m.message, { title: 'Theo’s supplement', body: 'Not ticked off yet today.', tag: 'supplement-b' }); assert.ok(!JSON.stringify(m.message).includes(SECRET));
  assert.equal((await h.at('11:01')).length, 0); h.r = h.make(); assert.equal((await h.at('11:02')).length, 0, 'nor after a restart'); assert.equal((await h.at('11:00', '2026-12-31')).length, 1);
});
test('ticked: silence. Ticked and undone: it asks', async t => {
  const h = home(t); await h.r.device({ subscription: phone(), person: 'b', on: true }); const { event } = h.mark('taken'); assert.equal((await h.at('11:00')).length, 0);
  h.store.write({ id: crypto.randomUUID(), person: 'b', source: 'phone', undoes: event.id, expectedRevision: event.id, expectedDay: DAY }, true); assert.equal((await h.at('11:05')).length, 1);
});
test('one of two taken still counts as waiting; none set up never does', async t => {
  const h = home(t, { supplements: 2 }); await h.r.device({ subscription: phone(), person: 'b', on: true }); h.mark('taken'); assert.equal((await h.at('11:00')).length, 1);
  const n = home(t, { supplements: 0 }); await n.r.device({ subscription: phone(), person: 'b', on: true }); assert.equal((await n.at('11:00')).length, 0); assert.equal(n.store.board(DAY).people.b.lateAt, null);
});
test('a failed send is tried again for an hour; a phone that is gone is forgotten', async t => {
  const h = home(t); await h.r.device({ subscription: phone(1), person: 'b', on: true }); await h.r.device({ subscription: phone(2), person: 'b', on: true });
  h.answer = d => (d.endpoint.endsWith('1') ? 'failed' : 'sent'); assert.equal((await h.at('11:00')).length, 2); assert.deepEqual((await h.at('11:01')).map(x => x.to), ['1']);
  h.answer = 'sent'; assert.equal((await h.at('11:59')).length, 1); h.answer = 'gone'; assert.equal((await h.at('11:00', '2026-12-31')).length, 2); assert.equal(h.r.data.devices.length, 0);
});
test('the server was off all morning: no stale reminder', async t => { const h = home(t); await h.r.device({ subscription: phone(), person: 'b', on: true }); assert.equal((await h.at('12:00')).length, 0); });
test('each phone chooses, for each person', async t => {
  const h = home(t), a = phone(1), b = phone(2); await h.r.device({ subscription: a, person: 'b', on: true }); await h.r.device({ subscription: b, person: 'b', on: true }); await h.r.device({ subscription: b, person: 'a', on: true });
  assert.deepEqual(await h.r.device({ subscription: b, person: 'b', on: false }), { people: ['a'] }); assert.deepEqual((await h.at('11:00')).map(x => x.to), ['1']); assert.deepEqual(await h.r.device({ endpoint: a.endpoint }), { people: ['b'] });
  await h.r.device({ subscription: a, person: 'b', on: false }); assert.deepEqual(h.r.data.devices.map(d => d.people), [['a']], 'nothing is kept about a phone with none on');
});
test('the time is one setting for the person: kept, checked, and shown on the board without a name', async t => {
  const h = home(t); assert.equal(h.store.board(DAY).people.b.lateAt, '11:00'); const v = h.store.config.version;
  assert.equal(h.r.setTime({ person: 'b', time: '09:30' }).times.b, '09:30'); assert.equal(h.store.config.version, v + 1); assert.equal(new RoutineStore({ dir: h.dir, now: h.now }).remindAt('b'), '09:30');
  h.r.setTime({ person: 'b', time: '09:30' }); assert.equal(h.store.config.version, v + 1, 'the same time again changes nothing');
  for (const bad of [{ person: 'b', time: '25:00' }, { person: 'b', time: '9:30' }, { person: 'b' }, { person: 'nobody', time: '10:00' }, null]) assert.throws(() => h.r.setTime(bad)); assert.ok(!JSON.stringify(h.store.board(DAY)).includes(SECRET));
});
test('the key and the phones are in their own private file, kept from the first start', async t => {
  const h = home(t), f = path.join(h.dir, 'push.json'), key = h.r.data.vapid.publicKey, secret = () => process.platform === 'win32' || (fs.statSync(f).mode & 0o777) === 0o600;
  assert.ok(secret(), 'saved at the first start, before any phone'); assert.equal(h.make().data.vapid.publicKey, key, 'an open page keeps a key that works');
  await h.r.device({ subscription: phone(), person: 'b', on: true }); assert.ok(secret()); assert.equal(h.make().data.vapid.publicKey, key, 'the same key after a restart');
  fs.writeFileSync(f, '{'); assert.throws(() => h.make(), /push\.json is damaged/);
});
test('without a contact address nothing is sent, and turning it on says why', async t => {
  const h = home(t); h.contact = '';
  await assert.rejects(h.r.device({ subscription: phone(), person: 'b', on: true }), /contact address in Settings/); assert.equal(h.r.view().contact, false); assert.equal(h.r.data.devices.length, 0);
  h.contact = 'mailto:owner@example.test'; await h.r.device({ subscription: phone(), person: 'b', on: true }); assert.equal(h.sent[0].opt.subject, 'mailto:owner@example.test');
  h.contact = ''; assert.equal((await h.at('11:00')).length, 0); assert.deepEqual(await h.r.device({ subscription: phone(), person: 'b', on: false }), { people: [] }, 'turning it off always works');
});
test('the home hides supplements: no reminder about something nobody can see', async t => {
  const h = home(t); await h.r.device({ subscription: phone(), person: 'b', on: true }); t.after(() => require('./home').home());
  require('./home').home('dublin', { tiles: { water: true, supplement: false, walks: false } }); assert.equal((await h.at('11:00')).length, 0);
});
