'use strict';
// The one settings file: what it takes, what it refuses, and what a page may see of it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { app, folder, PLACES, PEOPLE, SETTINGS } = require('./home');
const { check, calendarUrl, contact, origin, Settings } = require('../server/settings'), { calendarText } = require('../server/demoHome');
const LINK = 'https://calendar.example.test/private-0123456789abcdef/basic.ics';
const first = (input, before) => check(input, before).errors?.[0] || 'fine';

test('the smallest home: a name and a place', () => {
  const r = check({ people: [{ name: '  Maya  ' }], place: PLACES.kolkata }); assert.ok(r.ok);
  assert.deepEqual(r.value.people, [{ name: 'Maya', color: 'green' }]); assert.deepEqual(r.value.tiles, { water: true, supplement: true, walks: false }); assert.deepEqual([r.value.theme, r.value.contact, r.value.calendars, r.value.network.allowed], ['auto', '', [], []]);
  assert.ok(check(JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '..', 'home.example.json'), 'utf8'))).ok, 'the example file works as it is');
});
test('what is wrong is said in words', () => {
  const s = extra => first({ ...SETTINGS, ...extra }), place = extra => s({ place: { ...PLACES.dublin, ...extra } });
  assert.match(s({ people: [] }), /one or two adults/); assert.match(s({ people: [...PEOPLE, { name: 'Kim' }] }), /one or two adults/); assert.match(s({ people: [{ name: ' ' }] }), /adult 1 a name/); assert.match(s({ people: [{ name: 'x'.repeat(25) }] }), /too long/);
  assert.match(s({ people: [{ name: 'Maya', color: 'green' }, { name: 'maya', color: 'pink' }] }), /different names/); assert.match(s({ people: [{ name: 'Maya', color: 'green' }, { name: 'Theo', color: 'green' }] }), /different colours/); assert.match(s({ people: [{ name: 'Maya', color: '#ff0000' }] }), /one of these colours/);
  assert.match(place({ city: '' }), /city/); assert.match(place({ latitude: '' }), /latitude/); assert.match(place({ latitude: 91 }), /latitude/); assert.match(place({ longitude: 'west' }), /longitude/); assert.match(place({ timeZone: 'Dublin' }), /time zone/); assert.match(place({ timeZone: 'Europe/Nowhere' }), /time zone/); assert.match(place({ locale: 'english please' }), /locale/);
  assert.match(s({ food: { avoid: ['cheese'] } }), /avoid/); assert.match(s({ food: { without: 'nuts' } }), /without/); assert.match(s({ tiles: { steps: true } }), /tiles/); assert.match(s({ tiles: { water: 'yes' } }), /tiles/); assert.match(s({ theme: 'blue' }), /theme/); assert.match(s({ contact: 'me' }), /contact/); assert.match(s({ network: { allowed: ['home.example.ts.net'] } }), /allowed address/); assert.match(s({ poeple: [] }), /"poeple" is not a setting/);
  for (const bad of [null, 'x', [], 5]) assert.match(first(bad), /JSON object/);
});
test('links: https only, webcal is the same thing, and nothing odd', () => {
  assert.equal(calendarUrl('webcal://p01.example.test/a.ics'), 'https://p01.example.test/a.ics'); assert.equal(calendarUrl(` ${LINK}#x `), LINK);
  for (const bad of ['http://calendar.example.test/a.ics', 'ftp://x.test/a', 'file:///etc/passwd', 'https://user:pass@x.test/a', 'https://x.test:8443/a', 'javascript:alert(1)', 'calendar', '', null, `https://x.test/${'a'.repeat(2000)}`]) assert.equal(calendarUrl(bad), '', String(bad).slice(0, 40));
  assert.equal(contact('me@example.test'), 'mailto:me@example.test'); assert.equal(contact('https://example.test'), 'https://example.test'); assert.equal(contact(''), ''); assert.equal(contact('http://example.test'), null);
  assert.equal(origin('https://home.example.ts.net/'), 'https://home.example.ts.net'); assert.equal(origin('https://home.example.ts.net/page'), ''); assert.equal(origin('http://10.0.0.20:4646'), 'http://10.0.0.20:4646');
});
test('a change keeps what it leaves out, and a calendar keeps its link', t => {
  const s = new Settings(`${folder(t)}/settings.json`); assert.equal(s.ready, false);
  assert.ok(s.save({ ...SETTINGS, contact: 'me@example.test', calendars: [{ name: 'Family', url: LINK }] }).ok);
  assert.ok(s.save({ theme: 'dark' }, 1).ok); assert.equal(s.value.contact, 'mailto:me@example.test'); assert.equal(s.value.calendars[0].url, LINK); assert.equal(s.value.version, 2);
  const [{ id }] = s.value.calendars; assert.ok(s.save({ calendars: [{ id, name: 'Home', person: 'a' }] }, 2).ok); assert.deepEqual(s.value.calendars, [{ id, name: 'Home', person: 'a', url: LINK }]);
  assert.match(s.save({ calendars: [{ name: 'New one' }] }, 3).errors[0], /https/, 'a new one needs a link'); assert.match(s.save({ calendars: [{ id, name: 'x' }, { name: 'y', url: LINK }] }, 3).errors[0], /already here/);
  const again = new Settings(s.file); assert.deepEqual(again.value, s.value, 'the same after a restart');
  assert.ok(s.save({ people: [PEOPLE[0]] }, 3).ok); assert.equal(s.value.calendars[0].person, 'a', 'with one adult everything is theirs');
});
test('two people who save at once: the second is told, nothing is lost', t => {
  const s = new Settings(`${folder(t)}/settings.json`); s.save(SETTINGS); assert.ok(s.save({ theme: 'dark' }, 1).ok);
  const r = s.save({ theme: 'light' }, 1); assert.equal(r.status, 409); assert.equal(s.value.theme, 'dark'); assert.equal(s.save({ theme: 'light' }).status, 409, 'also without a version');
});
test('a damaged settings file is said and left alone', t => {
  const file = `${folder(t)}/settings.json`; fs.writeFileSync(file, '{"people": "Maya secret'); assert.throws(() => new Settings(file), e => /damaged/.test(e.message) && !/secret/.test(e.message)); assert.match(fs.readFileSync(file, 'utf8'), /secret/);
  fs.writeFileSync(file, '{"people":[]}'); assert.throws(() => new Settings(file), /settings\.json has a problem/);
});

test('the first open: everything leads to the setup page, and one save starts the home', async t => {
  const a = await app(t, { settings: null });
  for (const where of ['/', '/index.html', '/settings', '/?tab=food']) { const r = await a.api('GET', where); assert.equal(r.status, 302, where); assert.equal(r.headers.get('location'), '/setup'); }
  assert.equal((await a.api('GET', '/setup')).status, 200); assert.equal((await a.api('GET', '/api/state')).status, 409); assert.deepEqual((await a.api('GET', '/api/settings')).json.ready, false);
  assert.equal((await a.api('PUT', '/api/settings', { settings: { people: [{ name: '' }] } })).status, 400);
  const r = await a.api('PUT', '/api/settings', { settings: SETTINGS }); assert.equal(r.status, 200); assert.equal(r.json.settings.version, 1);
  assert.equal((await a.api('GET', '/')).status, 200); assert.equal((await a.api('GET', '/setup')).headers.get('location'), '/settings'); assert.equal((await a.api('GET', '/api/state')).status, 200);
});
test('a calendar link goes in once and never comes out, by any address or in any log', async t => {
  const said = [], err = console.error, log = console.log; console.error = console.log = (...x) => said.push(x.join(' ')); t.after(() => { console.error = err; console.log = log; });
  let works = true; const a = await app(t, { fetchCalendar: async () => { if (!works) throw Object.assign(new Error('The calendar service refused the link. Make a new link and paste it again.'), { code: 'gone' }); return calendarText('family'); } });
  const r = await a.api('POST', '/api/calendars', { name: 'Family', person: 'together', url: LINK }); assert.equal(r.status, 200); assert.ok(r.json.found > 10); assert.equal(r.json.settings.calendars[0].name, 'Family');
  const secret = /private-0123456789abcdef|calendar\.example/;
  for (const where of ['/api/settings', '/api/board/month', '/api/board/upcoming', '/api/board/places', '/api/state', '/', '/settings', '/sw.js', '/api/health']) assert.doesNotMatch((await a.api('GET', where)).text, secret, where);
  assert.doesNotMatch(r.text, secret); assert.ok(fs.readFileSync(a.folder.settings, 'utf8').includes(LINK), 'it is only in the file');
  works = false; a.calendars.kept.clear(); const m = await a.api('GET', '/api/board/month'); assert.deepEqual(m.json.failed, ['Family']); assert.match((await a.api('GET', '/api/settings')).json.status[r.json.settings.calendars[0].id].message, /refused the link/);
  assert.doesNotMatch(said.join('\n'), secret); assert.doesNotMatch(said.join('\n'), /Family/, 'nor its name');
});
test('a link that can not be read is not saved', async t => {
  const a = await app(t, { fetchCalendar: async () => { throw new Error('ENOTFOUND calendar.example.test'); } });
  const r = await a.api('POST', '/api/calendars', { name: 'Family', url: LINK }); assert.equal(r.status, 422); assert.doesNotMatch(r.text, /example/, 'the reason names no address'); assert.deepEqual(a.settings.value.calendars, []);
  assert.equal((await a.api('POST', '/api/calendars', { name: 'Family', url: 'http://x.test/a.ics' })).status, 400); assert.equal((await a.api('POST', '/api/calendars', { url: LINK })).status, 400);
});
test('names go into the page as text, whatever someone calls themselves', async t => {
  const a = await app(t, { settings: { ...SETTINGS, people: [{ name: '</script><b>x', color: 'green' }] } }), { text } = await a.api('GET', '/');
  assert.ok(!text.includes('</script><b>x')); assert.ok(text.includes('\\u003c/script\\u003e\\u003cb\\u003ex')); assert.equal(text.includes('__SETTINGS__') || text.includes('__RELEASE__') || text.includes('__PEOPLE__'), false);
});
