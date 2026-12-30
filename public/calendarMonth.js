// Shared, pure rules for the month calendar. Loaded by the page after boardRules.js,
// and by the server and tests with require().
//
// Nothing here touches the network, storage or the page. Every day is a day at home,
// never the phone's or the server's. Weeks start on Monday.
(function (root, factory) {
  const rules = typeof module === 'object' && module.exports ? require('./boardRules') : root && root.BoardRules;
  const api = factory(rules, typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CalendarMonth = api;
})(typeof window !== 'undefined' ? window : null, function (R, H) {
  const DAY_MS = 86400000;
  const PERSON_ORDER = { together: 0, a: 1, b: 2 };
  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  // How far the month endpoint may look, in months from the current one.
  const MONTHS_BACK = 12, MONTHS_AHEAD = 24;

  const pad = n => String(n).padStart(2, '0');
  const isMonth = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const monthOf = day => String(day).slice(0, 7);
  const addDays = (day, n) => R.addDays(day, n);
  const dayNumber = day => Math.round(Date.parse(day + 'T00:00:00Z') / DAY_MS);
  const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
  // 0 = Monday … 6 = Sunday.
  const weekdayIndex = day => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;

  function addMonths(month, n) {
    const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n;
    const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
    return `${yy}-${pad(mm + 1)}`;
  }
  function monthDiff(from, to) {
    return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  }
  function monthInfo(month) {
    if (!isMonth(month)) throw new Error('Invalid month');
    const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const first = `${month}-01`, last = `${month}-${pad(days)}`;
    return { month, first, last, days, offset: weekdayIndex(first), prev: addMonths(month, -1), next: addMonths(month, 1) };
  }
  // From the first moment of the month to the first moment of the next one.
  function monthRange(month) {
    const info = monthInfo(month);
    return { start: R.homeMidnight(info.first), end: R.homeMidnight(`${info.next}-01`) };
  }
  // Weeks of 7 entries (day key or null), Monday first, only the rows the month needs.
  function monthGrid(month) {
    const info = monthInfo(month);
    const rows = Math.ceil((info.offset + info.days) / 7);
    const weeks = [];
    for (let r = 0; r < rows; r++) {
      const week = [];
      for (let c = 0; c < 7; c++) {
        const n = r * 7 + c - info.offset + 1;
        week.push(n >= 1 && n <= info.days ? `${month}-${pad(n)}` : null);
      }
      weeks.push(week);
    }
    return weeks;
  }
  // From 12 months back to 24 months ahead.
  function monthAllowed(month, now) {
    if (!isMonth(month)) return false;
    const diff = monthDiff(monthOf(R.homeDay(now)), month);
    return diff >= -MONTHS_BACK && diff <= MONTHS_AHEAD;
  }

  // The days an event covers. The end date of an all-day event is the day after it.
  // A timed event covers the day of its start through the day of (end - 1 ms):
  // an event ending exactly at midnight stays on its start day, and a
  // zero-length event is on its start day.
  function eventSpan(event) {
    if (event.allDay) {
      const start = String(event.start).slice(0, 10);
      const endExclusive = String(event.end || '').slice(0, 10);
      const last = endExclusive > start ? addDays(endExclusive, -1) : start;
      return { firstDay: start, lastDay: last };
    }
    const s = Date.parse(event.start), e = Date.parse(event.end || event.start);
    const firstDay = R.homeDay(new Date(s));
    const lastDay = Number.isFinite(e) && e > s ? R.homeDay(new Date(e - 1)) : firstDay;
    return { firstDay, lastDay: lastDay < firstDay ? firstDay : lastDay };
  }
  // When an event begins, for ordering: an all-day event counts from the start of its day.
  function startsAt(e) { return e.allDay ? R.homeMidnight(e.firstDay).getTime() : Date.parse(e.start); }
  function compareEvents(a, b) {
    return startsAt(a) - startsAt(b) || Number(b.allDay) - Number(a.allDay) || PERSON_ORDER[a.person] - PERSON_ORDER[b.person] || a.title.localeCompare(b.title);
  }

  /**
   * One month. Each event carries `person` ('a', 'b' or 'together'). The same event on
   * two calendars is one event, "together" when two people have it: the same rule as
   * BoardRules, so the grid and the quiet screen agree. Titles and times only.
   */
  function shapeMonth({ events = [], failed = [] } = {}, month) {
    const info = monthInfo(month);
    const byKey = new Map();
    for (const e of events) {
      const person = e && e.person;
      if (!Object.hasOwn(PERSON_ORDER, person) || !e.start) continue;
      const allDay = Boolean(e.allDay);
      if (!allDay && !Number.isFinite(Date.parse(e.start))) continue;
      const span = eventSpan({ start: e.start, end: e.end, allDay });
      if (span.lastDay < info.first || span.firstDay > info.last) continue;
      const title = String(e.summary || e.title || '(No title)').trim() || '(No title)';
      const key = [title.toLowerCase(), allDay ? span.firstDay : Date.parse(e.start), allDay ? span.lastDay : Date.parse(e.end || e.start)].join('|');
      const existing = byKey.get(key);
      if (existing) { if (existing.person !== person) existing.person = 'together'; continue; }
      byKey.set(key, { id: String(e.id || key), title, start: e.start, end: e.end || e.start, allDay, person, firstDay: span.firstDay, lastDay: span.lastDay });
    }
    const list = [...byKey.values()].sort(compareEvents);
    const days = {};
    for (const e of list) {
      const from = e.firstDay < info.first ? info.first : e.firstDay;
      const to = e.lastDay > info.last ? info.last : e.lastDay;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const slot = days[d] || (days[d] = { count: 0, people: [] });
        slot.count++;
        if (!slot.people.includes(e.person)) slot.people.push(e.person);
      }
    }
    for (const d of Object.keys(days)) days[d].people.sort((a, b) => PERSON_ORDER[a] - PERSON_ORDER[b]);
    const sortedDays = Object.fromEntries(Object.keys(days).sort().map(d => [d, days[d]]));
    return { month, first: info.first, last: info.last, events: list, days: sortedDays, failed: [...new Set(failed)].sort() };
  }

  /**
   * One day's events in display order: all-day first, then timed events
   * continuing from an earlier day, then the day's own timed events in start
   * order. Each carries dayIndex/dayCount (day 2 of 4) and `continues`.
   */
  function dayEvents(shaped, day) {
    const list = ((shaped && shaped.events) || []).filter(e => e.firstDay <= day && e.lastDay >= day).map(e => ({
      ...e,
      dayIndex: daysBetween(e.firstDay, day) + 1,
      dayCount: daysBetween(e.firstDay, e.lastDay) + 1,
      continues: e.firstDay < day
    }));
    const rank = e => e.allDay ? 0 : e.continues ? 1 : 2;
    return list.sort((a, b) => rank(a) - rank(b) || compareEvents(a, b));
  }

  function finished(e, at) {
    if (e.allDay) return false;
    const end = Date.parse(e.end || e.start);
    return Number.isFinite(end) && end <= at;
  }

  /**
   * The inline Today agenda: only what hasn't finished, all-day before timed.
   * `nextId` is the first unfinished timed event (the countdown), the same rule
   * as BoardRules.shapeUpcoming.
   */
  function todayAgenda(shaped, now) {
    const at = new Date(now).getTime();
    const today = R.homeDay(now);
    const all = dayEvents(shaped, today);
    const open = all.filter(e => !finished(e, at));
    const allDay = open.filter(e => e.allDay);
    const timed = open.filter(e => !e.allDay);
    return { day: today, allDay, timed, nextId: timed.length ? timed[0].id : null, finishedCount: all.length - open.length, total: all.length };
  }

  /**
   * "Next few days": rows from today on, in order.
   * A row is {day, events} or, for a run of empty days, {from, to}. Today only has
   * a row when something besides `skipId` (the event in the panel above) is left.
   * An event sits on its first day; a day covered only by a longer all-day event
   * gets no row, because it is not free, and neither does the day of `skipId`. Days past the loaded months are never
   * called free: the list stops at the last day the data covers.
   */
  function comingUp(shapedList, now, { skipId = null, maxDays = 14, maxRows = 6 } = {}) {
    const at = new Date(now).getTime(), today = R.homeDay(now);
    const byId = new Map();
    let last = '';
    for (const s of (shapedList || []).slice().sort((a, b) => (a.first < b.first ? -1 : 1))) {
      // Only a month that touches the one before extends what is known.
      if (last && s.first > R.addDays(last, 1)) break;
      if (s.last > last) last = s.last;
      for (const e of s.events || []) byId.set(e.id, e);
    }
    const events = [...byId.values()].sort(compareEvents);
    const end = [last, R.addDays(today, maxDays)].sort()[0];
    const rows = [];
    let free = null;
    const flush = () => { if (free) rows.push(free); free = null; };
    for (let day = today; day <= end && rows.length < maxRows; day = R.addDays(day, 1)) {
      const on = events.filter(e => e.firstDay <= day && e.lastDay >= day);
      const list = on.filter(e => e.id !== skipId && (e.firstDay === day || (day === today && !finished(e, at))) && !(day === today && finished(e, at)));
      if (list.length) { flush(); rows.push({ day, events: list }); }
      else if (day === today || on.some(e => e.allDay || (e.id === skipId && e.firstDay === day))) flush();
      else if (free) free.to = day;
      else free = { from: day, to: day };
    }
    // Empty days at the end only matter when they are close, or are all there is.
    if (rows.length < maxRows && free && (!rows.length || free.from <= R.addDays(today, 4))) flush();
    return rows.slice(0, maxRows);
  }

  // The first event starting after today across the given shaped months, or null.
  function nextAfterToday(shapedList, now) {
    const today = R.homeDay(now);
    const seen = new Set();
    const list = [];
    for (const s of shapedList || []) {
      for (const e of (s && s.events) || []) {
        if (e.firstDay <= today || seen.has(e.id)) continue;
        seen.add(e.id);
        list.push(e);
      }
    }
    list.sort(compareEvents);
    return list[0] || null;
  }

  function weekdayName(day) { return WEEKDAYS[weekdayIndex(day)]; }
  function dayNum(day) { return Number(day.slice(8, 10)); }
  // "November 2026"
  function monthTitle(month) { return H.day(`${month}-15`, { month: 'long', year: 'numeric' }); }
  // "Saturday 12 December"
  function dayTitle(day) { return H.day(day, { weekday: 'long', day: 'numeric', month: 'long' }); }
  // "Thu 3 Dec"
  function dayShort(day) { return H.day(day, { weekday: 'short', day: 'numeric', month: 'short' }); }
  // "Fri 11 to Mon 14 Dec", or both in full where the month comes first or changes.
  function spanText(firstDay, lastDay) {
    const dayFirst = /^\d/.test(H.day(firstDay, { day: 'numeric', month: 'short' }));
    const from = dayFirst && monthOf(firstDay) === monthOf(lastDay) ? `${weekdayName(firstDay).slice(0, 3)} ${dayNum(firstDay)}` : dayShort(firstDay);
    return `${from} to ${dayShort(lastDay)}`;
  }

  /**
   * When an event happens on `day`: "18:00 to 19:00", "23:00 to 01:30 Sun",
   * "Until 01:30", "All day", "All day, day 2 of 4 (Fri 11 to Mon 14 Dec)".
   */
  function timeLabel(event, day) {
    const span = event.firstDay ? { firstDay: event.firstDay, lastDay: event.lastDay } : eventSpan(event);
    const count = daysBetween(span.firstDay, span.lastDay) + 1;
    const index = daysBetween(span.firstDay, day) + 1;
    if (event.allDay) return count > 1 ? `All day, day ${index} of ${count} (${spanText(span.firstDay, span.lastDay)})` : 'All day';
    const start = R.clockLabel(event.start);
    const endAt = event.end || event.start;
    const end = R.clockLabel(endAt);
    if (day > span.firstDay) return day < span.lastDay ? `All day, day ${index} of ${count} (${spanText(span.firstDay, span.lastDay)})` : `Until ${end}`;
    if (Date.parse(endAt) <= Date.parse(event.start)) return start;
    const endDay = R.homeDay(endAt);
    return endDay !== span.firstDay ? `${start} to ${end} ${weekdayName(endDay).slice(0, 3)}` : `${start} to ${end}`;
  }

  // "Today", "Tomorrow", "In 12 days", "Yesterday", "3 days ago".
  function relativeLabel(day, now) {
    const n = daysBetween(R.homeDay(now), day);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return n > 0 ? `In ${n} days` : `${-n} days ago`;
  }

  /**
   * A day cell's accessible name: "Today, Monday 30 November, 2 events: Maya,
   * together". `state` is 'loading', 'error' (whole failure or signed out) or
   * 'ready'; `failed` lists calendars that did not load.
   */
  function cellLabel(day, info, { today = false, state = 'ready', failed = [] } = {}) {
    const head = `${today ? 'Today, ' : ''}${dayTitle(day)}`;
    if (state === 'loading') return `${head}, events loading`;
    if (state !== 'ready') return `${head}, events unavailable`;
    if (info && info.count > 0) {
      const who = H.two ? `: ${info.people.map(p => p === 'together' ? 'together' : H.name(p)).join(', ')}` : '';
      return `${head}, ${info.count} ${info.count === 1 ? 'event' : 'events'}${who}`;
    }
    return `${head}, ${failed && failed.length ? 'no events in the calendars that loaded' : 'no events'}`;
  }

  /**
   * Keyboard movement in the grid: arrows by a day or a week, Home/End to the
   * week's Monday/Sunday, PageUp/PageDown by a month (clamped to its last day).
   * Crosses month and year edges. Unknown keys return null.
   */
  function moveDay(day, key) {
    switch (key) {
      case 'ArrowLeft': return addDays(day, -1);
      case 'ArrowRight': return addDays(day, 1);
      case 'ArrowUp': return addDays(day, -7);
      case 'ArrowDown': return addDays(day, 7);
      case 'Home': return addDays(day, -weekdayIndex(day));
      case 'End': return addDays(day, 6 - weekdayIndex(day));
      case 'PageUp': case 'PageDown': {
        const info = monthInfo(addMonths(monthOf(day), key === 'PageUp' ? -1 : 1));
        return `${info.month}-${pad(Math.min(dayNum(day), info.days))}`;
      }
      default: return null;
    }
  }

  return {
    MONTHS_BACK, MONTHS_AHEAD,
    isMonth, isDay, monthOf, addMonths, monthDiff, monthInfo, monthRange, monthGrid, monthAllowed,
    eventSpan, shapeMonth, dayEvents, todayAgenda, nextAfterToday, comingUp,
    monthTitle, dayTitle, dayShort, weekdayName, timeLabel, relativeLabel, cellLabel, moveDay
  };
});
