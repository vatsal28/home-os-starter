'use strict';
require('./home');
// MET Norway, the backup weather.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { metNorway, fromMet, words, address } = require('../server/metNorway');
const { within } = require('../server/weatherKeep');
const T0 = Date.parse('2026-07-01T22:00:00Z'), HOUR = 3600e3;
const doc = (from = T0, hours = 8) => ({ properties: { timeseries: Array.from({ length: hours }, (_, i) => ({ time: new Date(from + i * HOUR).toISOString(), data: { instant: { details: { air_temperature: 12 + i, wind_speed: 5 } }, next_1_hours: { summary: { symbol_code: i % 2 ? 'lightrain' : 'partlycloudy_night' }, details: { precipitation_amount: i % 2 ? .4 : 0 } } } })) } });

test('the hour that is running now, in Dublin time, in the shape the app already reads', () => {
  const w = fromMet(doc(), T0 + 1.5 * HOUR);
  assert.equal(w.temperatureC, 13); assert.equal(w.windKph, 18); assert.equal(w.condition, 'Light rain'); assert.equal(w.observedAt, '2026-07-02T00:00', 'summer time'); assert.equal(w.source, 'met-norway');
  assert.deepEqual(w.hourly.map(h => h.time.slice(11)), ['00:00', '01:00', '02:00', '03:00', '04:00']); assert.deepEqual(w.hourly.map(h => h.precipitationMm), [.4, 0, .4, 0, .4]);
});
test('it gives millimetres, so no chance of rain is made up', () => { for (const h of fromMet(doc(), T0).hourly) assert.equal('precipitationProbability' in h, false); assert.equal('pollen' in fromMet(doc(), T0), false); });
test('an old, empty or broken forecast is an error, never a number', () => {
  for (const [d, at] of [[doc(), T0 - HOUR], [doc(T0, 2), T0 + 5 * HOUR], [{}, T0], [null, T0], [{ properties: { timeseries: [{ time: new Date(T0).toISOString(), data: {} }] } }, T0]]) assert.throws(() => fromMet(d, at), /no forecast for this hour/);
});
test('its symbols in the words the icons know', () => {
  assert.deepEqual(['clearsky_day', 'fair_night', 'cloudy', 'fog', 'heavyrain', 'lightrainshowers_day', 'heavyrainshowers_day', 'rainshowersandthunder_day', 'lightsleet', 'lightsnow', 'snowshowers_day', 'something_new', undefined].map(words),
    ['Clear', 'Mainly clear', 'Overcast', 'Fog', 'Heavy rain', 'Rain showers', 'Heavy showers', 'Thunderstorm', 'Rain and sleet', 'Light snow', 'Snow', 'Weather', 'Weather']);
});
test('their rules: asked once until Expires, said who we are, credit on the card', async () => {
  let t = T0, asked = 0; const w = metNorway({ now: () => t, get: async () => { asked++; return { doc: doc(), expires: T0 + 30 * 60e3 }; } });
  assert.equal((await w()).temperatureC, 12); t += 29 * 60e3; await w(); assert.equal(asked, 1); t += 40 * 60e3; assert.equal((await w()).temperatureC, 13, 'the hour moves on'); assert.equal(asked, 2);
  let n = 0; const bare = metNorway({ now: () => T0, get: async () => { n++; return { doc: doc(), expires: NaN }; } }); await bare(); await bare(); assert.equal(n, 1, 'without Expires: ten minutes at least');
  assert.match(address({ latitude: 53.3498, longitude: -6.2603 }), /lat=53\.35&lon=-6\.26$/, 'two decimals of the place are enough');
  await assert.rejects(metNorway({ contact: () => '' })(), /contact address/, 'nobody is asked without saying who asks');
});
test('a failed backup is not kept', async () => { let n = 0; const w = metNorway({ now: () => T0, get: async () => { if (!n++) throw new Error('down'); return { doc: doc(), expires: 0 }; } }); await assert.rejects(w(), /down/); assert.equal((await w()).temperatureC, 12); });
test('a service that hangs does not hold up the backup', async () => { await assert.rejects(within(20, new Promise(() => {})), /no answer in 0\.02 s/); assert.equal(await within(20, Promise.resolve(7)), 7); });
