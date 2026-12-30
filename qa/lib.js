'use strict';
/* What every browser suite shares: an app with the made-up family in a folder of its own,
   and a browser that can reach nothing but that app. Needs playwright-core and Chromium,
   which are not part of the app (see README.md). */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const Household = require('../public/household');
const { createApp } = require('../server/app');
const { madeUp } = require('../server/weatherKeep');
const { normalizeState } = require('../server/pantryState');
const { writeJson, readJson } = require('../server/files');
const demo = require('../server/demoHome');

const PORT = Number(process.env.QA_PORT || 5311), O = `http://127.0.0.1:${PORT}`;
const CHROME = { executablePath: process.env.QA_CHROMIUM || '/snap/bin/chromium', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] };
const TZ = demo.SETTINGS.place.timeZone;
// The day at home, n days from now, and its weekday.
const key = n => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], day = n => WEEKDAYS[new Date(key(n) + 'T12:00:00Z').getUTCDay()];

// More recipes than a new home has, so that lists, filters and pages have something to do.
const MORE = [['Masala Oats', 'breakfast', 15, 'oats, onions, tomatoes, peas, turmeric', 1], ['Berry Parfait', 'breakfast', 5, 'yogurt, mixed berries, honey, granola', 1], ['Spinach Omelette', 'breakfast', 10, 'eggs, spinach, onions, cheese', 1], ['Rice with Garlic Lentils', 'lunch,dinner', 25, 'rice, red lentils, garlic, onions', 1], ['Potato and Chickpea Tray', 'dinner', 40, 'potatoes, chickpeas, garlic, olive oil', 1],
  ['Kidney Bean Stew', 'lunch', 45, 'kidney beans, onions, tomatoes, ginger', 1], ['Paneer Rice Bowl', 'lunch', 30, 'paneer, bell pepper, rice, yogurt', 1], ['Baked Salmon', 'dinner', 25, 'salmon fillet, broccoli, lemon, olive oil', 0], ['Cabbage Soup', 'dinner', 30, 'cabbage, carrots, garlic, noodles', 1], ['Potato Cauliflower Fry', 'dinner', 35, 'potatoes, cauliflower, onions, turmeric', 1], ['Chicken Noodles', 'dinner', 25, 'chicken breast, noodles, bell pepper, soy sauce', 0], ['Mushroom Risotto', 'dinner', 45, 'arborio rice, mushrooms, onions, parmesan', 1], ['Egg Curry', 'dinner', 30, 'eggs, onions, tomatoes, garam masala', 0], ['Tofu Bowl', 'dinner', 25, 'tofu, quinoa, avocado, spinach', 1]];

const print = console.log; console.log = (...x) => { if (x[0] !== 'Backup of today made.') print(...x); };
let app = null;
async function start({ settings = demo.SETTINGS, data, fill = true, ...options } = {}) {
  const dir = data || fs.mkdtempSync(path.join(os.tmpdir(), 'home-os-qa-'));
  if (!data) process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  if (settings) Household.configure(settings);
  app = createApp({ data: dir, port: PORT, weather: async () => madeUp(), fetchCalendar: async url => demo.calendarText(url), places: async q => /lis/i.test(q) ? [{ city: 'Lisbon', region: 'Portugal', latitude: 38.72, longitude: -9.14, timeZone: 'Europe/Lisbon' }] : [], push: async () => 'sent', ...options });
  // The same as the demo: the page may be told another time with ?now=.
  if (options.demo !== false) app.settings.demo = true;
  if (settings) { const r = app.settings.save(settings, app.settings.value?.version); if (!r.ok) throw new Error(r.errors[0]); }
  if (settings && fill) { await demo.fill(app); for (const [title, mealType, totalTimeMinutes, items, vegetarian] of MORE) app.recipes.add({ title, mealType, totalTimeMinutes, servings: '2', vegetarian: !!vegetarian, ingredients: items.split(', '), steps: ['Prepare everything.', 'Cook it.', 'Serve.'] }); }
  await app.start();
  return app;
}
/* The app has no address that replaces all lists at once. The suites need one to begin each
   check from the same place, so for them alone it is a write to the file. */
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) !== `${O}/api/state` || init?.method !== 'POST') return real(url, init);
  const next = normalizeState(JSON.parse(init.body)); next.chores = readJson(app.folder.state).chores;
  writeJson(app.folder.state, next); fs.rmSync(app.folder.ticks, { force: true });
  return new Response(JSON.stringify({ ok: true, state: next }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
async function stop() { await app.stop(); }
module.exports = { SETTINGS: demo.SETTINGS, O, PORT, CHROME, TZ, key, day, WEEKDAYS, start, stop, get app() { return app; } };
