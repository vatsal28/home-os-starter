'use strict';
/* The whole server. createApp() wires the parts together and is what the start script, the
   demo and the tests use. Everything that would reach the internet can be passed in, so
   the demo and the tests never do. docs/api.md describes the addresses under /api. */
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const Household = require('../public/household');
const Board = require('../public/boardRules');
const Month = require('../public/calendarMonth');
const { dataFolder } = require('./dataFolder');
const { writeJson } = require('./files');
const { Settings, check, MAX_CALENDARS } = require('./settings');
const { Calendars } = require('./calendar');
const { Recipes } = require('./recipes');
const { RoutineStore, dayKey, clock } = require('./routineState');
const { Reminders } = require('./reminders');
const { createChoresApi } = require('./chores');
const { createHouseholdApi } = require('./lists');
const { createWeather } = require('./weather');
const { emptyState } = require('./pantryState');
const { findPlaces } = require('./places');
const { createPages } = require('./pages');
const { checkListen, createGate } = require('./security');
const { backup } = require('./backup');
const running = require('./running');
const seeds = require('./seedRecipes');

const fail = (statusCode, message, extra) => Object.assign(new Error(message), { statusCode, extra });

function createApp({ data, host = '127.0.0.1', port = 4646, demo = false, now = () => new Date(), fetchCalendar, weather, places = findPlaces, push } = {}) {
  checkListen(host);
  const folder = dataFolder(data), instance = randomUUID();
  const settings = new Settings(folder.settings);
  settings.demo = demo;
  if (settings.ready) Household.configure(settings.shared()); else Household.configure(null);
  if (!fs.existsSync(folder.state)) writeJson(folder.state, emptyState());
  const chores = createChoresApi({ stateFile: folder.state, now });
  const lists = createHouseholdApi({ stateFile: folder.state, ticksFile: folder.ticks, now });
  const recipes = new Recipes({ file: folder.recipes, seeds, now });
  const calendars = new Calendars({ settings, now, ...(fetchCalendar ? { fetch: fetchCalendar } : {}) });
  const contact = () => settings.ready ? settings.value.contact : '';
  const weatherNow = weather || createWeather({ contact });
  const pages = createPages({ shared: () => settings.ready ? settings.shared() : { setup: true } });
  // A damaged routine or push file must not take the shopping list down with it.
  let routine = null, reminders = null;
  try { routine = new RoutineStore({ dir: folder.routine, now }); } catch (e) { console.error(`Water, supplements and habits are not available: ${e.message}`); }
  if (routine) try { reminders = new Reminders({ store: routine, file: folder.push, contact, clock: () => ({ day: dayKey(now()), time: clock(now()) }), ...(push ? { send: push } : {}) }); } catch (e) { console.error(`Reminders are not available: ${e.message}`); }
  const needRoutine = () => { if (!routine) throw fail(503, 'Water, supplements and habits can not be read right now. Nothing was changed.'); return routine; };
  const needReminders = () => { needRoutine(); if (!reminders) throw fail(503, 'Reminders are not available right now.'); return reminders; };

  const view = () => ({ ready: settings.ready, demo, release: pages.release(), ...(settings.ready ? { settings: settings.view(), status: calendars.status() } : {}) });
  function saveSettings(input, version) {
    const r = settings.save(input, version);
    if (!r.ok) throw fail(r.status, r.errors[0], { errors: r.errors });
    return view();
  }
  async function addCalendar(body) {
    if (!settings.ready) throw fail(409, 'Set up the home first.');
    const list = settings.view().calendars;
    if (list.length >= MAX_CALENDARS) throw fail(400, `Add up to ${MAX_CALENDARS} calendars.`);
    const next = { calendars: [...list, { name: body.name, person: body.person, url: body.url }] };
    // The same checks as saving, but nothing is written before the link has been read.
    const c = check(next, settings.value); if (!c.ok) throw fail(400, c.errors[0], { errors: c.errors });
    let events; try { events = await calendars.read(c.value.calendars.at(-1).url); } catch (e) { throw fail(422, e.code ? e.message : 'The calendar could not be read.'); }
    saveSettings(next, settings.value.version);
    calendars.keep(settings.value.calendars.at(-1), events);
    return { ...view(), found: events.length };
  }

  /* ---------- the addresses ---------- */
  const q = url => url.searchParams;
  const routes = {
    'GET /api/state': () => lists.view(),
    'POST /api/household': ({ body }) => lists.apply(body && body.ops),
    'GET /api/chores': () => chores.list(),
    'POST /api/chores': ({ body }) => chores.change(body),
    'GET /api/top3': () => chores.computeTop3(),
    'GET /api/board/month': ({ url }) => {
      const month = q(url).get('month') ?? Month.monthOf(Board.homeDay(now()));
      if (!Month.monthAllowed(month, now())) throw fail(400, 'month must be YYYY-MM, from 12 months back to 24 months ahead');
      return calendars.month(month);
    },
    'GET /api/board/upcoming': () => calendars.upcoming(),
    'GET /api/board/places': () => calendars.places(),
    'GET /api/weather': () => weatherNow().catch(e => { console.error(`No weather: ${e.message}`); throw fail(502, 'Weather unavailable'); }),
    'GET /api/recipes': ({ url }) => recipes.find(Object.fromEntries(q(url)), lists.view()),
    'POST /api/recipes': ({ body }) => { const id = recipes.add(body); return { recipe: recipes.page(id, lists.view().pantry) }; },
    'GET /api/recipes/coverage': ({ url }) => ({ recipes: recipes.coverage(String(q(url).get('ids') || '').split(','), lists.view()) }),
    'GET /api/recipes/:id': ({ id }) => { const recipe = recipes.page(id, lists.view().pantry); if (!recipe) throw fail(404, 'That recipe no longer exists.'); return { recipe }; },
    'PUT /api/recipes/:id': ({ id, body }) => { recipes.edit(id, body && body.rev, body); return { recipe: recipes.page(id, lists.view().pantry) }; },
    'DELETE /api/recipes/:id': ({ id }) => { recipes.remove(id); return { ok: true }; },
    'GET /api/routine/config': ({ url }) => needRoutine().getConfig(q(url).get('view') === 'shared'),
    'PUT /api/routine/config': ({ body }) => needRoutine().putConfig(body),
    'GET /api/routine/today': ({ url }) => needRoutine().today(q(url).get('person') || 'a', q(url).get('day') || dayKey(now()), q(url).get('view') === 'shared'),
    'GET /api/routine/summary': ({ url }) => needRoutine().summary(q(url).get('from') || dayKey(now()), q(url).get('to') || dayKey(now()), q(url).get('person') || 'a', q(url).get('view') === 'shared'),
    'GET /api/routine/board': () => needRoutine().board(),
    'POST /api/routine/events': ({ body }) => needRoutine().write(body),
    'POST /api/routine/events/undo': ({ body }) => needRoutine().write(body, true),
    'GET /api/routine/reminders': () => needReminders().view(),
    'POST /api/routine/reminders': ({ body }) => needReminders().setTime(body),
    'POST /api/routine/reminders/device': ({ body }) => { if (demo) throw fail(409, 'The demo never sends notifications.'); return needReminders().device(body); },
    'POST /api/calendars': ({ body }) => addCalendar(body || {}),
  };
  // These also work before the home is set up.
  const always = {
    'GET /api/health': () => ({ ok: true, instance, ready: settings.ready }),
    'GET /api/settings': () => view(),
    'PUT /api/settings': ({ body }) => saveSettings(body && body.settings, body && body.version),
    'GET /api/places': ({ url }) => places(q(url).get('q')).then(found => ({ places: found }), () => { throw fail(502, 'The place search is not available. Type the position yourself.'); }),
  };

  async function readBody(req) {
    // Only JSON: a form on another website can't send that without asking first.
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'application/json required');
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 262144) throw fail(413, 'That is too much at once.'); parts.push(c); }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw fail(400, 'Invalid JSON'); }
  }
  const reply = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); };
  let gate = () => 'Not ready.';

  async function answer(req, res) {
    const url = new URL(req.url, 'http://home');
    const no = gate(req);
    if (no) { if (url.pathname.startsWith('/api/')) reply(res, 403, { error: no }); else { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(no); } return; }
    // `npm run setup` may write the settings while the app is waiting for them.
    if (!settings.ready) settings.reload();
    if (!url.pathname.startsWith('/api/')) {
      const setup = !settings.ready;
      if (url.pathname === '/setup' || url.pathname === '/settings') { if ((url.pathname === '/setup') !== setup) { res.writeHead(302, { Location: setup ? '/setup' : '/settings', 'Cache-Control': 'no-store' }); res.end(); return; } pages.send(req, res, '/settings.html'); return; }
      if (url.pathname === '/' || url.pathname === '/index.html') { if (setup) { res.writeHead(302, { Location: '/setup', 'Cache-Control': 'no-store' }); res.end(); return; } pages.send(req, res, '/index.html'); return; }
      pages.send(req, res, url.pathname);
      return;
    }
    const id = url.pathname.match(/^\/api\/recipes\/(\d{1,9})$/)?.[1], name = `${req.method} ${id ? '/api/recipes/:id' : url.pathname}`;
    const go = always[name] || (settings.ready ? routes[name] : null);
    if (!go) {
      const known = Object.keys({ ...always, ...routes }).some(k => k.split(' ')[1] === name.split(' ')[1]);
      throw !settings.ready && routes[name] ? fail(409, 'Home OS is not set up yet. Open /setup.') : fail(known ? 405 : 404, known ? 'Method not allowed' : 'Not found');
    }
    const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : null;
    reply(res, 200, await go({ url, body, id }));
  }
  const server = http.createServer((req, res) => {
    answer(req, res).catch(e => {
      if (res.headersSent) { res.destroy(); return; }
      if (!e.statusCode) console.error(`${req.method} ${req.url.split('?')[0]} failed: ${e.message}`);
      reply(res, e.statusCode || 500, { error: e.statusCode ? e.message : 'That didn’t work. Refresh to check before trying again.', ...(e.extra || {}) });
    });
  });

  const timers = [];
  function daily() { try { if (settings.ready && backup(folder, { day: Board.homeDay(now()), recipes }).made) console.log('Backup of today made.'); } catch (e) { console.error(`No backup was made: ${e.message}`); } }
  async function start() {
    const other = await running.whoIsRunning(folder);
    if (other) throw Object.assign(new Error(`Home OS is already running for this data folder, at ${other.url}.`), { code: 'RUNNING' });
    await new Promise((done, no) => { server.once('error', no); server.listen(port, host, done); });
    const at = server.address().port, url = `http://${host.includes(':') ? `[${host}]` : host}:${at}`;
    gate = createGate({ host, port: () => at, settings });
    running.say(folder, { url, instance });
    lists.start();
    // A demo must never remind a real phone.
    if (!demo && reminders) timers.push(reminders.start());
    if (!demo) { daily(); const t = setInterval(daily, 30 * 60e3); t.unref(); timers.push(t); }
    return url;
  }
  async function stop() {
    timers.forEach(clearInterval); lists.stop();
    await new Promise(done => { if (!server.listening) { done(); return; } server.close(done); server.closeAllConnections(); });
    recipes.close(); running.clear(folder, instance);
  }
  return { start, stop, folder, settings, calendars, recipes, routine, reminders, chores, lists, release: () => pages.release() };
}
module.exports = { createApp };
