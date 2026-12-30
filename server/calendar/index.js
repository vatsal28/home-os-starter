'use strict';
/* The home's calendars, read only. Each link is read at most every ten minutes, whatever
   the number of screens. When a read fails, the last good copy serves for an hour. After
   that the calendar is named as failed, so an empty day is never shown as a free day.
   Copies live in memory only. */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const Household = require('../../public/household');
const Board = require('../../public/boardRules');
const Month = require('../../public/calendarMonth');
const { fetchCalendar } = require('./fetch');

const FRESH_MS = 10 * 60e3, RETRY_MS = 2 * 60e3, KEEP_MS = 60 * 60e3, EXPAND_MS = 15000;

function expand(text, options) {
  return new Promise((done, no) => {
    const w = new Worker(path.join(__dirname, 'worker.js'), { workerData: { text, options }, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: false, stderr: false });
    const stop = (f, v) => { clearTimeout(timer); w.terminate(); f(v); };
    const timer = setTimeout(() => stop(no, Object.assign(new Error('The calendar took too long to read.'), { code: 'too-many' })), EXPAND_MS);
    w.once('message', m => m.ok ? stop(done, m.events) : stop(no, Object.assign(new Error(m.message), { code: m.code })));
    w.once('error', () => stop(no, Object.assign(new Error('The calendar could not be read.'), { code: 'unreadable' })));
  });
}

class Calendars {
  constructor({ settings, fetch = fetchCalendar, now = () => new Date(), log = console.error }) {
    this.settings = settings; this.fetch = fetch; this.now = now; this.log = log; this.kept = new Map();
  }
  // As far as the month grid can go, and a month more on both sides.
  range(now) {
    const month = Month.monthOf(Board.homeDay(now));
    return { from: Month.monthRange(Month.addMonths(month, -Month.MONTHS_BACK - 1)).start.getTime(), to: Month.monthRange(Month.addMonths(month, Month.MONTHS_AHEAD + 1)).end.getTime(), timeZone: Household.tz };
  }
  keep(calendar, events) { this.kept.set(calendar.id, { key: `${calendar.url} ${Household.tz}`, events, at: this.now().getTime(), triedAt: 0, error: '', asking: null }); }
  // Used when a link is added: a link that can't be read is not saved.
  async read(url) { return expand(await this.fetch(url), this.range(this.now())); }

  async one(calendar) {
    const key = `${calendar.url} ${Household.tz}`;
    let k = this.kept.get(calendar.id);
    if (!k || k.key !== key) { k = { key, events: null, at: 0, triedAt: 0, error: '', asking: null }; this.kept.set(calendar.id, k); }
    const t = this.now().getTime();
    if (!(k.events && t - k.at < FRESH_MS) && !(k.error && t - k.triedAt < RETRY_MS)) {
      // Several screens at once are one question.
      k.asking = k.asking || this.read(calendar.url).then(events => { Object.assign(k, { events, at: this.now().getTime(), error: '' }); }, e => {
        const why = e.code ? e.message : 'The calendar could not be read.';
        if (why !== k.error) this.log(`Calendar ${calendar.id}: ${why}`); // never its name or its link
        Object.assign(k, { error: why, triedAt: this.now().getTime() });
      }).finally(() => { k.asking = null; });
      await k.asking;
    }
    return k.events && this.now().getTime() - k.at < KEEP_MS ? { events: k.events } : { events: [], failed: true, error: k.error };
  }
  async all() {
    const list = this.settings.value.calendars, read = await Promise.all(list.map(c => this.one(c)));
    for (const id of [...this.kept.keys()]) if (!list.some(c => c.id === id)) this.kept.delete(id);
    return {
      events: list.flatMap((c, i) => read[i].events.map(e => ({ ...e, id: `${c.id}:${e.id}`, person: Household.owner(c.person) }))),
      failed: list.filter((c, i) => read[i].failed).map(c => c.name),
      calendars: list.length,
    };
  }
  // For the settings page: how each one is doing. Doesn't ask the calendar services.
  status() {
    return Object.fromEntries(this.settings.value.calendars.map(c => { const k = this.kept.get(c.id); return [c.id, !k || (!k.events && !k.error) ? { state: 'waiting' } : k.error ? { state: 'failed', message: k.error } : { state: 'ok', at: new Date(k.at).toISOString() }]; }));
  }
  async month(month) {
    const now = this.now(), all = await this.all();
    return { ...Month.shapeMonth(all, month), today: Board.homeDay(now), tz: Household.tz, calendars: all.calendars, generatedAt: now.toISOString() };
  }
  async upcoming() {
    const now = this.now(), all = await this.all();
    return { ...Board.shapeUpcoming(all, now), nextLater: Board.nextLater(all, now), calendars: all.calendars, generatedAt: now.toISOString() };
  }
  // Where this week's events are. Kept out of the month, which hangs in the kitchen.
  async places() {
    const { start, end } = Board.fetchRange(this.now()), all = await this.all();
    return { places: all.events.filter(e => e.location && !e.allDay && Date.parse(e.end) > start && Date.parse(e.start) < end).map(e => ({ title: e.summary, start: e.start, place: e.location })) };
  }
}
module.exports = { Calendars, expand, FRESH_MS, KEEP_MS };
