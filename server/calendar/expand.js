'use strict';
/* Turns iCal text into plain events for a stretch of time. Repeat rules, exceptions and
   the calendar format itself are read by ical.js. This file only decides which clock
   counts: a named time zone (Europe/Lisbon) uses the rules built into Node, any other
   name uses the rules written in the file, and a time without a zone is the home's.
   Runs in a worker (worker.js), so a huge or hostile file can't hold up the app. */
const { createHash } = require('node:crypto');
const ICAL = require('ical.js');
const MAX_EVENTS = 20000, MAX_STEPS = 60000;

const formats = new Map();
function offsetAt(ms, tz) { // minutes that `tz` is ahead of UTC at an instant
  if (!formats.has(tz)) formats.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }));
  const p = {}; for (const x of formats.get(tz).formatToParts(ms)) p[x.type] = Number(x.value);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms) / 60000);
}
// The instant of a wall clock time. A time the spring change skips moves on by the hour
// that was skipped, and one that happens twice in autumn is the first of the two.
function wallToMs(t, tz) {
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  const before = offsetAt(wall - 86400000, tz), after = offsetAt(wall + 86400000, tz);
  if (before === after) return wall - before * 60000;
  const first = wall - before * 60000, second = wall - after * 60000;
  if (offsetAt(first, tz) === before) return first;
  return offsetAt(second, tz) === after ? second : first;
}
const zones = new Map();
function namedZone(id) {
  const name = String(id || '').replace(/^\/[^/]+\/(?:[^/]*\/)?(?=[A-Z][A-Za-z]+\/)/, ''); // "/freeassociation.sourceforge.net/Europe/Lisbon"
  if (zones.has(name)) return zones.get(name);
  let zone = null;
  try {
    if (!/^[A-Za-z]+\/[A-Za-z0-9_+\-/]+$/.test(name)) throw 0;
    offsetAt(0, name);
    zone = new ICAL.Timezone({ tzid: name });
    zone.utcOffset = t => (Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - wallToMs(t, name)) / 1000;
  } catch { zone = null; }
  zones.set(name, zone);
  return zone;
}
const day = t => `${String(t.year).padStart(4, '0')}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;

function expandCalendar(text, { from, to, timeZone }) {
  const root = new ICAL.Component(ICAL.parse(text)), inFile = root.getTimeZoneByID.bind(root);
  root.getTimeZoneByID = id => namedZone(id) || inFile(id);
  const ms = t => t.isDate ? wallToMs({ year: t.year, month: t.month, day: t.day, hour: 0, minute: 0, second: 0 }, timeZone)
    : !t.zone || t.zone === ICAL.Timezone.localTimezone ? wallToMs(t, timeZone) : t.toUnixTime() * 1000;
  const cancelled = c => String(c.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED';
  const out = [], seen = new Set();
  let skipped = 0;

  function add(component, uid, when, start, end) {
    const s = ms(start), e = end ? ms(end) : s;
    // An all-day event covers whole days, a timed one may have no length.
    if (s >= to || (e > s ? e <= from : s < from)) return;
    const key = `${uid}|${when}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (out.length >= MAX_EVENTS) throw Object.assign(new Error('The calendar has too many events to show.'), { code: 'too-many' });
    out.push({
      id: createHash('sha256').update(key).digest('hex').slice(0, 20),
      summary: String(component.getFirstPropertyValue('summary') || '').slice(0, 300),
      location: String(component.getFirstPropertyValue('location') || '').slice(0, 300),
      allDay: !!start.isDate,
      start: start.isDate ? day(start) : new Date(s).toISOString(),
      end: start.isDate ? (end && day(end) > day(start) ? day(end) : day(dayAfter(start))) : new Date(Math.max(s, e)).toISOString(),
    });
  }
  function dayAfter(t) { const n = t.clone(); n.adjust(1, 0, 0, 0); return n; }

  // One event is a main entry and any number of changed days that share its uid.
  const groups = new Map();
  for (const c of root.getAllSubcomponents('vevent')) {
    const uid = String(c.getFirstPropertyValue('uid') || `none-${groups.size}`);
    if (!groups.has(uid)) groups.set(uid, { main: null, changed: [] });
    const g = groups.get(uid);
    if (c.hasProperty('recurrence-id')) g.changed.push(c); else if (!g.main) g.main = c; else groups.set(`${uid}#${groups.size}`, { main: c, changed: [] });
  }
  for (const [uid, g] of groups) {
    try {
      if (g.main) {
        const event = new ICAL.Event(g.main, { exceptions: g.changed, strictExceptions: false });
        if (!event.startDate) { skipped++; continue; }
        if (!event.isRecurring()) add2(g.main, uid, 'one', event.startDate, event.endDate);
        else {
          // With extra dates and no rule, ical.js leaves out the first day. It counts too.
          if (!g.main.hasProperty('rrule') && !g.main.getAllProperties('exdate').some(p => p.getValues().some(d => ms(d) === ms(event.startDate)))) add2(g.main, uid, event.startDate.toString(), event.startDate, event.endDate);
          const steps = event.iterator();
          for (let n = 0, at; (at = steps.next()); n++) {
            if (n > MAX_STEPS) throw Object.assign(new Error('A repeating event has too many days to show.'), { code: 'too-many' });
            const one = event.getOccurrenceDetails(at);
            // A day changed to another date is added below, wherever it now is.
            if (one.item.component === g.main) add2(g.main, uid, at.toString(), one.startDate, one.endDate);
            else if (one.item.modifiesFuture()) add2(one.item.component, uid, at.toString(), one.startDate, one.endDate);
            if (ms(at) >= to) break;
          }
        }
      }
      for (const c of g.changed) {
        const one = new ICAL.Event(c);
        if (one.startDate && !(g.main && one.modifiesFuture())) add2(c, uid, `x${c.getFirstPropertyValue('recurrence-id')}`, one.startDate, one.endDate);
      }
    } catch (e) { if (e.code) throw e; skipped++; }
  }
  function add2(component, ...rest) { if (!cancelled(component)) add(component, ...rest); }
  return { events: out, skipped };
}
module.exports = { expandCalendar, wallToMs };
