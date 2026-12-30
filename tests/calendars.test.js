'use strict';
// The home's calendars together: whose is whose, how often they are read, and what a failure says.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { app, home, SETTINGS, PLACES } = require('./home');
const { Calendars, FRESH_MS, KEEP_MS } = require('../server/calendar');
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap(([uid, start, end, title, place]) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${start}`, `DTEND:${end}`, `SUMMARY:${title}`, ...(place ? [`LOCATION:${place}`] : []), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
function calendars(t, list, start = '2026-12-30T12:00:00Z') {
  home(); const h = { time: new Date(start), asked: [], off: new Set(), text: {}, said: [] };
  h.c = new Calendars({ settings: { value: { calendars: list.map(([id, person]) => ({ id, person, name: `${id} name`, url: `https://${id}.example.test/x.ics` })) } }, now: () => h.time, log: m => h.said.push(m), fetch: async url => { const id = new URL(url).hostname.split('.')[0]; h.asked.push(id); if (h.off.has(id)) throw Object.assign(new Error('The calendar could not be reached.'), { code: 'broken' }); return h.text[id]; } });
  h.later = ms => { h.time = new Date(h.time.getTime() + ms); }; t.after(() => home());
  return h;
}

test('each event belongs to its person, and one both have is together', async t => {
  const h = calendars(t, [['maya', 'a'], ['theo', 'b'], ['family', 'together']]);
  h.text = { maya: ics(['1', '20261230T180000Z', '20261230T190000Z', 'Yoga'], ['2', '20261231T190000Z', '20261231T200000Z', 'Dinner']), theo: ics(['x', '20261231T190000Z', '20261231T200000Z', 'dinner']), family: ics(['f', '20270103T100000Z', '20270103T110000Z', 'Market']) };
  const u = await h.c.upcoming(); assert.deepEqual(u.events.map(e => [e.title, e.person]), [['Yoga', 'a'], ['Dinner', 'together']]); assert.equal(u.nextLater.title, 'Market'); assert.equal(u.calendars, 3);
  const m = await h.c.month('2027-01'); assert.deepEqual(m.events.map(e => e.title), ['Market']); assert.equal(m.today, '2026-12-30'); assert.equal(m.tz, 'Europe/Dublin');
});
test('one answer for every screen, read again after ten minutes', async t => {
  const h = calendars(t, [['maya', 'a']]); h.text.maya = ics(['1', '20261230T180000Z', '20261230T190000Z', 'Yoga']);
  await Promise.all([h.c.upcoming(), h.c.month('2026-12'), h.c.month('2027-01'), h.c.places()]); assert.equal(h.asked.length, 1);
  h.later(FRESH_MS - 1000); await h.c.upcoming(); assert.equal(h.asked.length, 1); h.later(2000); await h.c.upcoming(); assert.equal(h.asked.length, 2);
});
test('a failure is bridged for an hour, then named, and the others go on', async t => {
  const h = calendars(t, [['maya', 'a'], ['theo', 'b']]); h.text = { maya: ics(['1', '20261230T180000Z', '20261230T190000Z', 'Yoga']), theo: ics(['2', '20261230T200000Z', '20261230T210000Z', 'Match']) };
  await h.c.upcoming(); h.off.add('maya'); h.later(FRESH_MS + 1000);
  let u = await h.c.upcoming(); assert.deepEqual([u.events.length, u.failed], [2, []], 'the last good copy'); const n = h.asked.length; await h.c.upcoming(); assert.equal(h.asked.length, n, 'and nobody asks again at once');
  h.later(KEEP_MS); u = await h.c.upcoming(); assert.deepEqual(u.events.map(e => e.title), ['Match']); assert.deepEqual(u.failed, ['maya name']); assert.deepEqual((await h.c.month('2026-12')).failed, ['maya name']);
  assert.equal(h.c.status().maya.state, 'failed'); assert.equal(h.c.status().theo.state, 'ok'); h.off.clear(); h.later(3 * 60e3); assert.deepEqual((await h.c.upcoming()).failed, []);
  assert.equal(h.said.length, 1, 'said once'); assert.doesNotMatch(h.said[0], /example|name/, 'without its name or its link');
});
test('no calendar is not the same as nothing planned', async t => { const h = calendars(t, []); const m = await h.c.month('2026-12'); assert.equal(m.calendars, 0); assert.deepEqual(m.events, []); assert.deepEqual(m.failed, []); });
test('the month has titles and times only; places are asked for separately', async t => {
  const h = calendars(t, [['maya', 'a']]); h.text.maya = ics(['1', '20261230T180000Z', '20261230T190000Z', 'Yoga', 'Secret street 5']);
  assert.doesNotMatch(JSON.stringify([await h.c.month('2026-12'), await h.c.upcoming()]), /Secret street/); assert.deepEqual((await h.c.places()).places, [{ title: 'Yoga', start: '2026-12-30T18:00:00.000Z', place: 'Secret street 5' }]);
});
test('another time zone in Settings moves the days at once', async t => {
  const a = await app(t, { settings: { ...SETTINGS, calendars: [{ name: 'Family', url: 'https://x.example.test/a.ics' }] }, now: () => new Date('2026-12-30T12:00:00Z'), fetchCalendar: async () => ics(['1', '20261230T200000Z', '20261230T210000Z', 'Call']) });
  const days = async () => Object.keys((await a.api('GET', '/api/board/month?month=2026-12')).json.days); assert.deepEqual(await days(), ['2026-12-30']);
  assert.equal((await a.api('PUT', '/api/settings', { version: 1, settings: { place: PLACES.kolkata } })).status, 200); assert.deepEqual(await days(), ['2026-12-31']);
  for (const bad of ['2026-13', 'soon', '2020-01', '2030-01']) assert.equal((await a.api('GET', `/api/board/month?month=${bad}`)).status, 400, bad);
});
