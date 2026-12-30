// Shared, pure rules for Today: days, times, the next events and the quiet screen.
// Loaded by the page with a script tag and by the server and tests with require().
//
// Nothing here touches the network, storage or the page. Every rule that depends on the
// clock takes `now` and reads it in the home's time zone (household.js), so a clock change
// or a phone set to another zone can't move an event or the night.
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BoardRules = api;
})(typeof window !== 'undefined' ? window : null, function (H) {
  const DAY_MS = 86400000;
  // Night, in minutes after midnight at home. It crosses midnight, so it is
  // "at or after the start, or before the end".
  const NIGHT_START = 22 * 60 + 30;
  const NIGHT_END = 7 * 60;
  const IDLE_AFTER_MS = 120000;
  const PERSON_ORDER = { together: 0, a: 1, b: 2 };

  const formats = new Map(); // one for each time zone that was asked for
  function format() {
    if (!formats.has(H.tz)) formats.set(H.tz, new Intl.DateTimeFormat('en-GB', {
      timeZone: H.tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'long'
    }));
    return formats.get(H.tz);
  }

  function toDate(at) {
    const d = at instanceof Date ? at : new Date(at);
    if (!Number.isFinite(d.getTime())) throw new Error('Invalid date');
    return d;
  }

  // What the clock and the calendar on the wall say at an instant.
  function homeParts(at) {
    const p = Object.fromEntries(format().formatToParts(toDate(at)).map(x => [x.type, x.value]));
    return {
      day: `${p.year}-${p.month}-${p.day}`,
      hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second),
      minutes: Number(p.hour) * 60 + Number(p.minute),
      weekday: p.weekday
    };
  }

  function homeDay(at) { return homeParts(at).day; }

  function addDays(day, n) {
    return new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
  }

  // The instant a day begins at home. Usually 00:00. Where the clocks go forward at
  // midnight there is no 00:00 that day, and it begins at 01:00.
  function homeMidnight(day) {
    const target = Date.parse(day + 'T00:00:00Z');
    const offset = at => { const p = homeParts(at); return Date.parse(p.day + 'T00:00:00Z') + p.minutes * 60000 + p.second * 1000 - at; };
    const starts = at => homeDay(at) >= day;
    for (const guess of [target - offset(target - DAY_MS), target - offset(target + DAY_MS)].sort((x, y) => x - y)) {
      if (starts(guess) && !starts(guess - 1000)) return new Date(guess);
    }
    let before = target - 2 * DAY_MS, after = target + 2 * DAY_MS;
    while (after - before > 1000) { const middle = Math.floor((before + after) / 2000) * 1000; if (starts(middle)) after = middle; else before = middle; }
    return new Date(after);
  }

  // Today and tomorrow, from the first minute to the last.
  function upcomingRange(now) {
    const today = homeDay(now);
    return { today, tomorrow: addDays(today, 1), start: homeMidnight(today), end: homeMidnight(addDays(today, 2)) };
  }

  function eventDays(event) {
    // The end date of an all-day event is the day after it.
    if (event.allDay) {
      const start = String(event.start).slice(0, 10);
      const endExclusive = String(event.end || '').slice(0, 10) || addDays(start, 1);
      return { first: start, last: addDays(endExclusive > start ? endExclusive : addDays(start, 1), -1) };
    }
    return { first: homeDay(event.start), last: homeDay(event.start) };
  }

  /**
   * Shapes calendar events into the list of what is next. Each carries `person`
   * ('a', 'b' or 'together'). The same event on two calendars is shown once, as
   * "together" when two people have it.
   */
  function shapeUpcoming({ events = [], failed = [] } = {}, now) {
    const { today, tomorrow } = upcomingRange(now);
    const list = collectEvents(events, now, today, tomorrow);
    const timed = list.filter(e => !e.allDay).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || PERSON_ORDER[a.person] - PERSON_ORDER[b.person]);
    const allDay = list.filter(e => e.allDay).sort((a, b) => a.day.localeCompare(b.day) || PERSON_ORDER[a.person] - PERSON_ORDER[b.person] || a.title.localeCompare(b.title));
    // "Next" is the first timed event whose end is still in the future.
    const nextId = timed.length ? timed[0].id : null;
    return { today, tomorrow, events: [...allDay, ...timed], nextId, failed: [...new Set(failed)].sort() };
  }

  // How far ahead a quiet Up next looks for the next event.
  const LATER_DAYS = 7;
  // From the start of today to the end of the seventh day after it.
  function fetchRange(now) {
    const today = homeDay(now);
    return { start: homeMidnight(today), end: homeMidnight(addDays(today, LATER_DAYS + 1)) };
  }

  /**
   * The first event that starts after tomorrow and within the next 7 days, or null.
   * Shown when today and tomorrow are empty, so a quiet day still says what's coming.
   */
  function nextLater({ events = [] } = {}, now) {
    const today = homeDay(now);
    const first = addDays(today, 2), last = addDays(today, LATER_DAYS);
    // Starts inside the window: an all-day event already under way isn't "next".
    const starting = events.filter(e => e && e.start && eventDays({ ...e, allDay: Boolean(e.allDay) }).first >= first);
    const list = collectEvents(starting, now, first, last);
    // An all-day event counts from the start of its day, before timed ones that day.
    const at = e => e.allDay ? homeMidnight(e.day).getTime() : Date.parse(e.start);
    list.sort((a, b) => at(a) - at(b) || Number(b.allDay) - Number(a.allDay) || PERSON_ORDER[a.person] - PERSON_ORDER[b.person] || a.title.localeCompare(b.title));
    const e = list[0];
    return e ? { id: e.id, title: e.title, start: e.start, end: e.end, allDay: e.allDay, person: e.person, day: e.day } : null;
  }

  // Events from firstDay to lastDay that haven't finished, with copies merged.
  function collectEvents(events, now, firstDay, lastDay) {
    const at = toDate(now).getTime();
    const byKey = new Map();
    for (const e of events) {
      const person = e && e.person;
      if (!Object.hasOwn(PERSON_ORDER, person)) continue;
      if (!e.start) continue;
      const allDay = Boolean(e.allDay);
      const days = eventDays({ ...e, allDay });
      if (days.last < firstDay || days.first > lastDay) continue;
      if (!allDay) {
        const end = Date.parse(e.end || e.start);
        if (Number.isFinite(end) && end <= at) continue; // already finished
      }
      const title = String(e.summary || e.title || '(No title)').trim() || '(No title)';
      const key = [title.toLowerCase(), allDay ? days.first : Date.parse(e.start), allDay ? days.last : Date.parse(e.end || e.start)].join('|');
      const existing = byKey.get(key);
      if (existing) {
        if (existing.person !== person) existing.person = 'together';
        continue;
      }
      byKey.set(key, {
        id: String(e.id || key),
        title,
        start: e.start,
        end: e.end || e.start,
        allDay,
        person,
        day: allDay ? (days.first < firstDay ? firstDay : days.first) : days.first
      });
    }
    return [...byKey.values()];
  }

  function relativeDayLabel(day, now) {
    const today = homeDay(now);
    if (day === today) return 'Today';
    if (day === addDays(today, 1)) return 'Tomorrow';
    return H.day(day, { weekday: 'short' });
  }

  function clockLabel(at) {
    const p = homeParts(at);
    return String(p.hour).padStart(2, '0') + ':' + String(p.minute).padStart(2, '0');
  }

  // "in 1 h 50 min", "in 25 min", "Now". Whole minutes, rounded up so
  // "in 0 min" never appears before the start.
  function countdown(event, now) {
    if (!event || event.allDay) return '';
    const at = toDate(now).getTime();
    const start = Date.parse(event.start), end = Date.parse(event.end);
    if (start <= at && (!Number.isFinite(end) || end > at)) return 'Now';
    const mins = Math.max(1, Math.ceil((start - at) / 60000));
    if (mins < 60) return `in ${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `in ${h} h ${m} min` : `in ${h} h`;
  }

  function isNight(now) {
    const m = homeParts(now).minutes;
    return m >= NIGHT_START || m < NIGHT_END;
  }

  /**
   * Whether the kitchen screen goes quiet. Holds (an open window, typed text, a save
   * on its way) keep it awake. They never force it to sleep.
   */
  function idleState({ now, lastActivity, holds = {} }) {
    const at = toDate(now).getTime();
    const held = Object.values(holds).some(Boolean);
    const idle = !held && at - lastActivity >= IDLE_AFTER_MS;
    return { idle, held, mode: idle ? (isNight(now) ? 'night' : 'day') : 'awake' };
  }

  // A few pixels of drift each minute against burn-in. Cycles over 12 minutes.
  function clockShift(now) {
    const m = homeParts(now).minutes % 12;
    const xs = [0, 3, 6, 6, 6, 3, 0, -3, -6, -6, -6, -3];
    const ys = [0, 0, 0, 3, 6, 6, 6, 6, 6, 3, 0, 0];
    return { x: xs[m], y: ys[m] };
  }

  // One photo a day, the same on every screen.
  function imageForDay(day, count) {
    if (!count) return 0;
    const n = Math.round(Date.parse(day + 'T00:00:00Z') / DAY_MS);
    return ((n % count) + count) % count;
  }

  return {
    NIGHT_START, NIGHT_END, IDLE_AFTER_MS, LATER_DAYS,
    homeParts, homeDay, homeMidnight, addDays, upcomingRange, fetchRange,
    shapeUpcoming, nextLater, relativeDayLabel, clockLabel, countdown,
    isNight, idleState, clockShift, imageForDay
  };
});
