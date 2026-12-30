/* Rules for to-dos (chores): dates, repeats, and the order they are shown in.
   Shared by the server and the page. Nothing here reads the clock: callers pass `today`
   (a day at home, 2026-12-03) and `nowIso`, so the same input always gives the same list.

   Order for each person: late first, then due today, then the soonest, then no date. Ties
   go to the one that has waited longest. "Either" to-dos go, in that order, to whoever
   has fewer that day. With one adult everything is theirs. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TodoRules = api;
})(typeof window !== 'undefined' ? window : null, function (H) {
  'use strict';
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MAX_EVERY_DAYS = 365;
  const TOP_N = 3;

  // ---------- dates (calendar arithmetic on YYYY-MM-DD, no time zones) ----------
  function isDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }
  function addDays(key, n) {
    const d = new Date(key + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) { // b - a in whole days
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  }
  function weekdayOf(key) { return new Date(key + 'T00:00:00Z').getUTCDay(); }
  function homeDateKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: H.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const get = t => parts.find(p => p.type === t).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }
  function maxKey(a, b) { return a > b ? a : b; }

  // ---------- chores ----------
  function normalizeOwner(value) {
    const v = H.owner(value);
    return v === 'together' ? 'either' : v;
  }
  function normalizeRepeat(raw) {
    const kind = raw && typeof raw === 'object' ? raw.kind : raw;
    if (kind === 'daily') return { kind: 'daily' };
    if (kind === 'weekly') {
      const w = Number(raw && raw.weekday);
      if (Number.isInteger(w) && w >= 0 && w <= 6) return { kind: 'weekly', weekday: w };
      return null;
    }
    if (kind === 'every') {
      const n = Number(raw && raw.days);
      if (Number.isInteger(n) && n >= 2 && n <= MAX_EVERY_DAYS) return { kind: 'every', days: n };
      return null;
    }
    if (kind === 'none' || kind === undefined || kind === null || kind === '') return { kind: 'none' };
    return null;
  }
  function isRepeating(chore) { return !!chore && !!chore.repeat && chore.repeat.kind !== 'none'; }

  /* Checks what someone typed. Returns {ok, value} or {ok: false, error}. */
  function validateChoreInput(input) {
    const name = String(input && input.name || '').trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, error: 'Give it a name' };
    if (name.length > 120) return { ok: false, error: 'Name is too long (120 characters max)' };
    const owner = H.two ? normalizeOwner(input.owner) : 'a';
    if (!owner) return { ok: false, error: 'Say who it is for: a, b or either' };
    if (!isDateKey(input.due)) return { ok: false, error: 'Pick a due date' };
    const repeat = normalizeRepeat(input.repeat);
    if (!repeat) return { ok: false, error: 'Repeat must be none, daily, weekly on a weekday, or every 2 to 365 days' };
    return { ok: true, value: { name, owner, due: input.due, repeat } };
  }

  /* From the Add menu: due today, no repeat, for either of you unless someone is chosen.
     Returns {ok, body} with the /api/chores request, or {ok: false, error}. */
  function quickChoreRequest(input, today) {
    const i = input && typeof input === 'object' ? input : {};
    const owner = i.owner === undefined || i.owner === null || i.owner === '' ? 'either' : i.owner;
    const check = validateChoreInput({ name: i.name, owner, due: today, repeat: { kind: 'none' } });
    if (!check.ok) return check;
    return { ok: true, body: { op: 'add', chore: check.value } };
  }

  /* A stored chore, whatever its age, in the shape of today. Never throws or invents a date. */
  function normalizeChore(raw, nowIso) {
    const c = raw && typeof raw === 'object' ? raw : {};
    const repeat = normalizeRepeat(c.repeat) || { kind: 'none' };
    const owner = normalizeOwner(c.owner) || normalizeOwner('either');
    const out = {
      id: c.id !== undefined && c.id !== null && c.id !== '' ? c.id : null,
      name: String(c.name || '').trim() || '(Untitled)',
      owner,
      due: isDateKey(c.due) ? c.due : '',
      repeat,
      completed: repeat.kind === 'none' ? !!c.completed : false,
      completedAt: repeat.kind === 'none' && c.completed ? String(c.completedAt || '') : '',
      completedBy: repeat.kind === 'none' && c.completed ? (normalizeOwner(c.completedBy) || '') : '',
      lastDoneAt: String(c.lastDoneAt || ''),
      lastDoneDay: isDateKey(c.lastDoneDay) ? c.lastDoneDay : '',
      lastDoneBy: normalizeOwner(c.lastDoneBy) || '',
      waitingSince: String(c.waitingSince || c.createdAt || nowIso || ''),
      createdAt: String(c.createdAt || nowIso || ''),
      updatedAt: String(c.updatedAt || c.createdAt || nowIso || ''),
      rev: Number.isInteger(c.rev) && c.rev > 0 ? c.rev : 1,
    };
    // The day a repeating chore was really due, while this one time is moved.
    if (repeat.kind !== 'none' && isDateKey(c.movedFrom) && c.movedFrom !== out.due) out.movedFrom = c.movedFrom;
    return out;
  }

  /* Next due date after ticking a repeating chore off on `today`.
     Late or on time: counted from today. Early: counted from the due date,
     so ticking tomorrow's daily chore today moves it on, not back. */
  function nextDue(repeat, due, today) {
    const base = isDateKey(due) ? maxKey(due, today) : today;
    if (repeat.kind === 'daily') return addDays(base, 1);
    if (repeat.kind === 'every') return addDays(base, repeat.days);
    if (repeat.kind === 'weekly') {
      let d = addDays(base, 1);
      while (weekdayOf(d) !== repeat.weekday) d = addDays(d, 1);
      return d;
    }
    return '';
  }

  /* After a moved one, the schedule carries on from where it was: a chore every 3 days
     that was moved by a day is next due 3 days after its original day, not after the
     moved one. Only for one done by its new day: a late chore has always counted from
     the day it is done, or it would come straight back. */
  function nextAfterMove(repeat, from, today) {
    let d = from;
    do d = nextDue(repeat, d, d); while (d && d <= today);
    return d;
  }
  /* Move only this one to another day. Moving again keeps the first original day.
     A chore that is already late has no dates left to protect. */
  function moveChore(chore, due, { today, nowIso }) {
    const c = JSON.parse(JSON.stringify(chore));
    if (isRepeating(c) && isDateKey(c.due) && c.due >= today) c.movedFrom = c.movedFrom || c.due;
    else delete c.movedFrom;
    c.due = due;
    if (c.movedFrom === due) delete c.movedFrom;
    c.updatedAt = nowIso;
    c.rev = (c.rev || 1) + 1;
    return c;
  }

  function completeChore(chore, { today, nowIso, by }) {
    const c = JSON.parse(JSON.stringify(chore));
    const person = H.has(by) ? by : (c.owner !== 'either' ? c.owner : '');
    if (isRepeating(c)) {
      c.due = c.movedFrom && today <= c.due ? nextAfterMove(c.repeat, c.movedFrom, today) : nextDue(c.repeat, c.due, today);
      delete c.movedFrom;
      c.lastDoneAt = nowIso;
      c.lastDoneDay = today;
      c.lastDoneBy = person;
      c.waitingSince = nowIso;
    } else {
      c.completed = true;
      c.completedAt = nowIso;
      c.completedBy = person;
      c.lastDoneAt = nowIso;
      c.lastDoneDay = today;
      c.lastDoneBy = person;
    }
    c.updatedAt = nowIso;
    c.rev = (c.rev || 1) + 1;
    return c;
  }

  // ---------- candidates and ranking ----------
  function statusOf(due, today) {
    if (!isDateKey(due)) return 'undated';
    if (due < today) return 'overdue';
    if (due === today) return 'today';
    return 'upcoming';
  }
  const BUCKET = { overdue: 0, today: 1, upcoming: 2, undated: 3 };
  function waitMs(item) {
    const t = Date.parse(item.waitingSince || '');
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
  }
  function compareCandidates(a, b) {
    return (BUCKET[a.status] - BUCKET[b.status])
      || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0)
      || (waitMs(a) - waitMs(b) || 0)
      || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
      || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  }

  function choreCandidate(c, today) {
    return {
      key: `chore:${c.id}`, source: 'chore', id: c.id, rev: c.rev, title: c.name,
      owner: c.owner, due: c.due || '', status: statusOf(c.due, today),
      repeat: c.repeat, waitingSince: c.waitingSince || '',
    };
  }
  function isOpenChore(c) { return !!c && !(c.repeat.kind === 'none' && c.completed); }

  function hashParity(text) { // FNV-1a, stable across engines
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h & 1;
  }

  /* Each person's list, from normalised chores. */
  function buildTop3({ chores = [], today, limit = TOP_N }) {
    if (!isDateKey(today)) throw new Error('today must be YYYY-MM-DD');
    const lists = Object.fromEntries(H.people.map(p => [p, []]));
    const either = [];
    for (const c of chores) {
      if (!isOpenChore(c)) continue;
      const cand = choreCandidate(c, today);
      if (c.owner === 'either') either.push(cand); else if (lists[c.owner]) lists[c.owner].push(cand);
    }

    // Load per person per day: open items whose effective day is that day
    // (overdue and undated count as today), plus what they already did today.
    const effDay = item => (item.status === 'upcoming' ? item.due : today);
    const load = Object.fromEntries(H.people.map(p => [p, new Map()]));
    const bump = (p, day) => load[p].set(day, (load[p].get(day) || 0) + 1);
    for (const p of H.people) for (const item of lists[p]) bump(p, effDay(item));
    for (const c of chores) {
      if (c.lastDoneDay !== today) continue;
      const who = H.has(c.lastDoneBy) ? c.lastDoneBy : (H.has(c.owner) ? c.owner : '');
      if (who) bump(who, today);
    }

    either.sort(compareCandidates);
    for (const item of either) {
      const day = effDay(item);
      const la = load.a.get(day) || 0, lb = load.b.get(day) || 0;
      let who;
      if (la !== lb) who = la < lb ? 'a' : 'b';
      else if (lists.a.length !== lists.b.length) who = lists.a.length < lists.b.length ? 'a' : 'b';
      else who = hashParity(`${item.id}|${item.due}`) ? 'b' : 'a';
      lists[who].push({ ...item, fromEither: true });
      bump(who, day);
    }

    const people = {};
    for (const p of H.people) {
      const sorted = lists[p].sort(compareCandidates);
      people[p] = { top: sorted.slice(0, limit), open: sorted.length };
    }
    return { date: today, people };
  }

  // ---------- labels ----------
  function shortDate(key) { return H.day(key, { weekday: 'short', day: 'numeric', month: 'short' }); }
  function dueLabel(due, today) {
    if (!isDateKey(due)) return 'No date';
    const n = daysBetween(today, due);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Overdue since yesterday';
    if (n < 0) return `Overdue ${-n} days`;
    if (n < 7) return WEEKDAYS[weekdayOf(due)];
    return shortDate(due);
  }
  function repeatLabel(repeat) {
    if (!repeat || repeat.kind === 'none') return '';
    if (repeat.kind === 'daily') return 'Every day';
    if (repeat.kind === 'weekly') return `Every ${WEEKDAYS[repeat.weekday]}`;
    if (repeat.kind === 'every') return `Every ${repeat.days} days`;
    return '';
  }

  return {
    WEEKDAYS, TOP_N, MAX_EVERY_DAYS,
    isDateKey, addDays, daysBetween, weekdayOf, homeDateKey,
    normalizeOwner, normalizeRepeat, validateChoreInput, quickChoreRequest, normalizeChore, isRepeating,
    nextDue, completeChore, moveChore,
    statusOf, compareCandidates, buildTop3, hashParity,
    dueLabel, repeatLabel, shortDate,
  };
});
