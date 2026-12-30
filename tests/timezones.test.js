'use strict';
/* Days, midnights and the forecast in three homes, across the changes to and from summer
   time, and in places where the clocks change at midnight itself. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { home, PLACES } = require('./home');
const H = require('../public/household'), B = require('../public/boardRules'), M = require('../public/calendarMonth'), T = require('../public/todoRules'), L = require('../public/lastLists');
const { dayKey, clock } = require('../server/routineState'), { addresses, createWeather, nextHours } = require('../server/weather'), { localTime } = require('../server/metNorway');
test.after(() => home());
const iso = d => d.toISOString().replace('.000Z', 'Z');

test('the same moment is another day in each home', () => {
  const at = new Date('2026-12-30T20:00:00Z');
  for (const [place, day, time] of [['dublin', '2026-12-30', '20:00'], ['kolkata', '2026-12-31', '01:30'], ['newYork', '2026-12-30', '15:00']]) {
    home(place);
    assert.equal(B.homeDay(at), day, place); assert.equal(dayKey(at), day); assert.equal(T.homeDateKey(at), day); assert.equal(L.day(at.getTime()), day, 'every file agrees on the day');
    assert.equal(B.clockLabel(at), time); assert.equal(clock(at), time); assert.equal(localTime(at), `${day}T${time}`);
  }
});
test('a day begins at the home’s midnight, also on the days the clocks change', () => {
  for (const [place, day, start] of [
    ['dublin', '2026-03-29', '2026-03-29T00:00:00Z'], ['dublin', '2026-03-30', '2026-03-29T23:00:00Z'], ['dublin', '2026-10-25', '2026-10-24T23:00:00Z'], ['dublin', '2026-10-26', '2026-10-26T00:00:00Z'],
    ['newYork', '2026-03-08', '2026-03-08T05:00:00Z'], ['newYork', '2026-03-09', '2026-03-09T04:00:00Z'], ['newYork', '2026-11-01', '2026-11-01T04:00:00Z'], ['newYork', '2026-11-02', '2026-11-02T05:00:00Z'],
    ['kolkata', '2026-03-29', '2026-03-28T18:30:00Z'], ['kolkata', '2026-10-25', '2026-10-24T18:30:00Z']]) { home(place); assert.equal(iso(B.homeMidnight(day)), start, `${place} ${day}`); }
});
test('where the clocks change at midnight, the day begins at the first minute there is', () => {
  for (const timeZone of ['Africa/Cairo', 'America/Santiago', 'Pacific/Apia', 'Australia/Lord_Howe', 'America/St_Johns', 'Asia/Kathmandu']) {
    home('dublin', { place: { ...PLACES.dublin, timeZone } });
    for (let d = '2026-01-01'; d < '2027-01-01'; d = B.addDays(d, 1)) { const at = B.homeMidnight(d).getTime(); if (B.homeDay(at) !== d || B.homeDay(at - 1000) >= d) assert.fail(`${timeZone} ${d}`); }
  }
});
test('a month covers exactly its own days, with the clock changes inside it', () => {
  for (const [place, hours] of [['dublin', 743], ['newYork', 743], ['kolkata', 744]]) { home(place); const { start, end } = M.monthRange('2026-03'); assert.equal((end - start) / 3600e3, hours, place); }
});
test('an event is on the right day in each home', () => {
  const event = { id: 'x', summary: 'Call', start: '2026-12-31T20:00:00Z', end: '2026-12-31T21:00:00Z', allDay: false, person: 'a' };
  for (const [place, day] of [['dublin', '2026-12-31'], ['kolkata', '2027-01-01'], ['newYork', '2026-12-31']]) { home(place); assert.deepEqual(M.eventSpan(event), { firstDay: day, lastDay: day }, place); }
});
test('night and the countdown go by the clock at home', () => {
  const at = new Date('2026-12-30T17:30:00Z');
  home('dublin'); assert.equal(B.isNight(at), false); home('kolkata'); assert.equal(B.isNight(at), true, '23:00 there'); home('newYork'); assert.equal(B.isNight(at), false);
  // One hour is skipped that night, and the countdown counts real time.
  home('dublin'); assert.equal(B.countdown({ start: '2026-03-29T01:30:00Z', end: '2026-03-29T02:00:00Z' }, new Date('2026-03-29T00:30:00Z')), 'in 1 h');
});

test('the forecast is asked for the home, a kilometre is close enough, and in its time zone', () => {
  for (const place of Object.keys(PLACES)) {
    const p = PLACES[place], urls = addresses({ ...p, latitude: p.latitude + 0.0012 });
    for (const u of [urls.weather, urls.pollen]) { const q = new URL(u).searchParams; assert.equal(q.get('latitude'), String(p.latitude)); assert.equal(q.get('longitude'), String(p.longitude)); assert.equal(q.get('timezone'), p.timeZone); }
  }
});
test('the hours begin with the one that is running, and cross midnight', () => {
  const time = Array.from({ length: 48 }, (_, i) => `2026-12-${30 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`), zero = time.map(() => 0);
  const w = { current: { time: '2026-12-30T22:45' }, hourly: { time, temperature_2m: time.map((_, i) => i), weather_code: zero, precipitation_probability: zero, wind_speed_10m: zero } };
  assert.deepEqual(nextHours(w).map(h => h.time.slice(11, 13)), ['22', '23', '00', '01', '02']); assert.equal(nextHours(w)[0].temperatureC, 22);
});
test('a home that moves never shows the weather of the old place', async () => {
  const asked = [], weather = createWeather({ get: async u => { asked.push(new URL(u).searchParams.get('latitude')); return u.includes('air-quality') ? {} : { current: { temperature_2m: 5, weather_code: 0, time: '2026-12-30T10:00' }, hourly: {} }; } });
  home('dublin'); assert.equal((await weather()).location, 'Dublin'); await weather(); assert.equal(asked.length, 2, 'kept for a while');
  home('kolkata'); assert.equal((await weather()).location, 'Kolkata'); assert.equal(asked.at(-1), '22.57');
});
test('no temperature is ever turned into 0: the backup answers, and pollen fails alone', async () => {
  home('dublin'); const err = console.error; console.error = () => {};
  try {
    const w = createWeather({ get: async u => { if (u.includes('air-quality')) throw Error('off'); return { current: {} }; }, backup: async () => ({ temperatureC: 7, source: 'met-norway' }) });
    const got = await w(); assert.equal(got.temperatureC, 7); assert.equal(got.pollen.indexText, 'Unknown');
    await assert.rejects(createWeather({ get: async () => { throw Error('off'); }, backup: async () => { throw Error('off too'); } })());
  } finally { console.error = err; }
});
