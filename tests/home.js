'use strict';
/* The made-up homes the tests live in, and an app that never touches the internet or a real
   data folder. Requiring this file sets up Dublin, a zone with summer time. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const Household = require('../public/household');

const PLACES = {
  dublin: { city: 'Dublin', latitude: 53.35, longitude: -6.26, timeZone: 'Europe/Dublin', locale: 'en-IE' },
  kolkata: { city: 'Kolkata', latitude: 22.57, longitude: 88.36, timeZone: 'Asia/Kolkata', locale: 'en-IN' },
  newYork: { city: 'New York', latitude: 40.71, longitude: -74.01, timeZone: 'America/New_York', locale: 'en-US' },
};
const PEOPLE = [{ name: 'Maya', color: 'green' }, { name: 'Theo', color: 'pink' }];
const home = (place = 'dublin', extra = {}) => Household.configure({ people: PEOPLE, place: PLACES[place], calendars: 1, ...extra });
home();

// What a test opened is closed last first, and its folder goes at the end: Windows doesn't
// delete a file that is still open, and an app left running keeps the tests from ending.
const opened = new WeakMap();
function closeLater(t, close) {
  if (!opened.has(t)) { const list = []; opened.set(t, list); t.after(async () => { for (const c of list.reverse()) { try { await c(); } catch { /* it was closed in the test */ } } }); }
  opened.get(t).push(close);
}
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-os-test-'));
  closeLater(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}
const SETTINGS = { people: PEOPLE, place: PLACES.dublin };
// A running app with its own folder. `options` go to createApp.
async function app(t, { settings = SETTINGS, ...options } = {}) {
  const { createApp } = require('../server/app');
  const { madeUp } = require('../server/weatherKeep');
  const a = createApp({ data: options.data || folder(t), port: 0, weather: async () => madeUp(), fetchCalendar: async () => { throw Object.assign(new Error('No calendar in this test.'), { code: 'test' }); }, places: async () => [], push: async () => { throw new Error('A test tried to send a notification'); }, ...options });
  if (settings) { const r = a.settings.save(settings, a.settings.value?.version); if (!r.ok) throw new Error(r.errors[0]); }
  const url = await a.start();
  closeLater(t, () => a.stop());
  const api = async (method, where, body, headers = {}) => { const r = await fetch(url + where, { method, redirect: 'manual', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* a page */ } return { status: r.status, headers: r.headers, text, json }; };
  return { ...a, url, api };
}
module.exports = { PLACES, PEOPLE, SETTINGS, home, folder, app, closeLater };
