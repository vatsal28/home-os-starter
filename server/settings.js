'use strict';
/* settings.json: the one place for who lives here, where, and what to show.
   check() turns input from the setup page, the settings page or a JSON file into clean
   settings, or says in plain words what is wrong. Nothing else writes this file.
   Calendar links and the contact address stay on the server: view() is what a page gets. */
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const Household = require('../public/household');
const { writeJson, readJson } = require('./files');

const MAX_CALENDARS = 12;
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validZone = tz => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return typeof tz === 'string' && (tz.includes('/') || tz === 'UTC'); } catch { return false; } };
const validLocale = l => { try { return typeof l === 'string' && Intl.getCanonicalLocales(l).length === 1; } catch { return false; } };

// Apple gives webcal links. They are the same thing over https.
function calendarUrl(value) {
  const raw = String(value ?? '').trim().replace(/^webcals?:\/\//i, 'https://');
  let u; try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') || raw.length > 2000) return '';
  u.hash = '';
  return u.toString();
}
// https://home.example.ts.net, or an address on the home network with its port.
function origin(value) {
  let u; try { u = new URL(String(value ?? '').trim()); } catch { return ''; }
  return ['https:', 'http:'].includes(u.protocol) && (u.pathname === '/' || u.pathname === '') && !u.search && !u.username ? u.origin : '';
}
// An email or a web address where the push and weather services can reach the owner.
function contact(value) {
  const v = String(value ?? '').trim().replace(/^mailto:/i, '');
  if (!v) return '';
  if (/^https:\/\/[^\s/]+\.[^\s/]+/i.test(v) && v.length <= 200) return v;
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(v) && v.length <= 200 ? `mailto:${v}` : null;
}

/* `before` holds the settings on disk. What the input leaves out stays as it was. */
function check(input, before = null) {
  const errors = [], old = before || {};
  const fail = m => { errors.push(m); };
  if (!isObject(input)) return { ok: false, errors: ['Settings must be a JSON object.'] };
  const known = ['version', 'people', 'place', 'food', 'tiles', 'theme', 'contact', 'network', 'calendars', '$comment'];
  for (const k of Object.keys(input)) if (!known.includes(k)) fail(`"${text(k, 40)}" is not a setting.`);

  const people = [];
  const rows = input.people === undefined ? old.people : input.people;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 2) fail('Add one or two adults under "people".');
  else rows.forEach((p, i) => {
    const name = text(p && p.name, 200), color = p && p.color ? String(p.color).toLowerCase() : Object.keys(Household.COLORS)[i];
    if (!name) fail(`Give adult ${i + 1} a name.`);
    else if ([...name].length > 24) fail(`The name of adult ${i + 1} is too long. Use 24 characters at most.`);
    if (!Object.hasOwn(Household.COLORS, color)) fail(`Pick one of these colours: ${Object.keys(Household.COLORS).join(', ')}.`);
    people.push({ name, color });
  });
  if (people.length === 2 && people[0].name && people[0].name.toLowerCase() === people[1].name.toLowerCase()) fail('The two adults need different names.');
  if (people.length === 2 && people[0].color === people[1].color) fail('The two adults need different colours.');

  const pl = { locale: 'en-GB', ...old.place, ...(isObject(input.place) ? input.place : {}) };
  const latitude = pl.latitude === '' || pl.latitude === null ? NaN : Number(pl.latitude), longitude = pl.longitude === '' || pl.longitude === null ? NaN : Number(pl.longitude);
  const city = text(pl.city, 60);
  if (!city) fail('Add your city under "place".');
  if (!(latitude >= -90 && latitude <= 90)) fail('The latitude must be a number from -90 to 90.');
  if (!(longitude >= -180 && longitude <= 180)) fail('The longitude must be a number from -180 to 180.');
  if (!validZone(pl.timeZone)) fail('The time zone must be a name like Europe/Lisbon.');
  if (!validLocale(pl.locale)) fail('The locale must be a code like en-GB.');
  const place = { city, latitude, longitude, timeZone: pl.timeZone, locale: validLocale(pl.locale) ? Intl.getCanonicalLocales(pl.locale)[0] : pl.locale };

  const f = { avoid: [], without: [], ...old.food, ...(isObject(input.food) ? input.food : {}) };
  const avoid = Array.isArray(f.avoid) ? [...new Set(f.avoid.map(x => String(x).toLowerCase()))] : null;
  if (!avoid || !avoid.every(x => Household.FOODS.includes(x))) fail(`"avoid" can hold: ${Household.FOODS.join(', ')}.`);
  const without = Array.isArray(f.without) ? [...new Set(f.without.map(x => text(x, 40).toLowerCase()).filter(Boolean))] : null;
  if (!without || without.length > 30) fail('"without" must be a list of up to 30 ingredients.');

  const tiles = { water: true, supplement: true, walks: false, ...old.tiles, ...(isObject(input.tiles) ? input.tiles : {}) };
  for (const [k, v] of Object.entries(tiles)) if (!['water', 'supplement', 'walks'].includes(k) || typeof v !== 'boolean') fail('"tiles" can hold water, supplement and walks, each true or false.');
  const theme = input.theme ?? old.theme ?? 'auto';
  if (!['auto', 'light', 'dark'].includes(theme)) fail('"theme" must be auto, light or dark.');
  const who = input.contact === undefined ? old.contact || '' : contact(input.contact);
  if (who === null) fail('The contact must be an email address or an https address.');

  const net = { allowed: [], ...old.network, ...(isObject(input.network) ? input.network : {}) };
  const allowed = Array.isArray(net.allowed) ? net.allowed.map(origin) : [''];
  if (allowed.some(a => !a) || allowed.length > 10) fail('Each allowed address must look like https://home.example.ts.net, without anything after it.');

  // A calendar keeps its link when the input names it by id and leaves the link out.
  const kept = new Map((old.calendars || []).map(c => [c.id, c]));
  const list = input.calendars === undefined ? old.calendars || [] : input.calendars, calendars = [];
  if (!Array.isArray(list) || list.length > MAX_CALENDARS) fail(`Add up to ${MAX_CALENDARS} calendars.`);
  else for (const c of list) {
    const had = kept.get(c && c.id), name = text(c && (c.name ?? had?.name), 40), person = c && (c.person ?? had?.person);
    const url = c && c.url !== undefined ? calendarUrl(c.url) : had?.url || '';
    if (!name) { fail('Give each calendar a name.'); continue; }
    if (!url) { fail(`The link of "${name}" must start with https:// and point to an iCal feed.`); continue; }
    if (person !== undefined && !['a', 'b', 'together'].includes(person)) { fail(`"${name}" must belong to a, b or together.`); continue; }
    calendars.push({ id: had ? had.id : `cal-${randomUUID().slice(0, 8)}`, name, person: people.length > 1 ? person || 'together' : 'a', url });
  }
  if (new Set(calendars.map(c => c.url)).size !== calendars.length) fail('That calendar link is already here.');
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, value: { version: old.version || 0, people, place, food: { avoid, without }, tiles, theme, contact: who, network: { allowed: [...new Set(allowed)] }, calendars } };
}

class Settings {
  constructor(file) { this.file = file; this.value = null; this.reload(); }
  reload() {
    if (!fs.existsSync(this.file)) { this.value = null; return; }
    const raw = readJson(this.file), clean = check(raw, null);
    if (!clean.ok) throw new Error(`settings.json has a problem. ${clean.errors[0]} Fix it, or restore a backup.`);
    // The ids on disk are the ones the pages know.
    clean.value.calendars.forEach((c, i) => { c.id = raw.calendars[i].id || c.id; });
    this.value = { ...clean.value, version: Number.isInteger(raw.version) ? raw.version : 0 };
    Household.configure(this.shared());
  }
  get ready() { return !!this.value; }
  // What every page and the shared rules may know.
  shared() {
    const { people, place, food, tiles, theme, calendars } = this.value;
    return { people, place, food, tiles, theme, calendars: calendars.length, demo: !!this.demo };
  }
  // For the settings page: also the names of the calendars, never their links.
  view() {
    const { version, contact: c, network, calendars } = this.value;
    return { ...this.shared(), version, contact: c.replace(/^mailto:/, ''), network, calendars: calendars.map(({ id, name, person }) => ({ id, name, person })) };
  }
  /* Saves only on top of the version the page was showing, so two people who change
     settings at the same time never undo each other. */
  save(input, version) {
    if (this.value && version !== this.value.version) return { ok: false, status: 409, errors: ['Settings were changed on another device. Reload to see them.'] };
    const r = check(input, this.value);
    if (!r.ok) return { ok: false, status: 400, errors: r.errors };
    r.value.version = (this.value ? this.value.version : 0) + 1;
    writeJson(this.file, r.value);
    this.value = r.value;
    Household.configure(this.shared());
    return { ok: true };
  }
}
module.exports = { Settings, check, calendarUrl, origin, contact, MAX_CALENDARS };
