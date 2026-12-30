'use strict';
/* Water, supplements, walks and habits: each person's settings and a log of what was
   really done. The log only ever grows. Undo adds a line, it never removes one. Every
   entry has an id made by the phone, so sending the same tap twice counts once.

   What the shared screens may see is decided here, not in the page:
   - a supplement is always "Supplement", with a handle instead of its id
   - a habit marked private is "Private habit", with a handle and its count
   - a person who hides their routine is not there at all */
const fs = require('node:fs'), path = require('node:path');
const { createHash } = require('node:crypto');
const H = require('../public/household');
const Habits = require('../public/habitRules');
const { ensureDir, writeJson, readJson, writeAtomic, own } = require('./files');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[a-zA-Z0-9_-]{1,80}$/, TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SOURCES = ['phone', 'kitchen', 'agent'];
const DEFAULT_REMIND_AT = '11:00', DAY_MS = 86400000;

function fail(status, message) { throw Object.assign(new Error(message), { statusCode: status }); }
function assert(ok, message) { if (!ok) fail(400, message); }
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => { assert(v === undefined || v === null || (typeof v === 'string' && v.length <= max), 'That text is too long'); return String(v ?? '').trim(); };
const bool = (v, fallback) => { if (v === undefined) return fallback; assert(typeof v === 'boolean', 'Expected true or false'); return v; };

function dayKey(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: H.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const clock = at => new Intl.DateTimeFormat('en-GB', { timeZone: H.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
const dayAfter = (day, n) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

const newProfile = () => ({ visible: true, waterPresetsMl: [250, 500, 750], waterTargetMl: 2000, supplements: [], remindAt: DEFAULT_REMIND_AT, walkAfter: H.MEALS.slice(), habits: [] });
const defaults = () => ({ schema: 1, version: 0, updatedAt: null, people: Object.fromEntries(H.IDS.map(id => [id, newProfile()])) });

/* ---------- settings of one person ---------- */
function normalizeHabit(h, ids) {
  assert(isObject(h) && typeof h.id === 'string' && ID.test(h.id) && !ids.has(h.id), 'A habit has no valid id'); ids.add(h.id);
  const check = Habits.validateHabitInput(h); assert(check.ok, check.error);
  const archived = bool(h.archived, false), iso = v => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v)) ? v : null;
  return { id: h.id, ...check.value, archived, archivedAt: archived ? iso(h.archivedAt) : null, createdAt: iso(h.createdAt), createdDay: validDay(h.createdDay) ? h.createdDay : null };
}
function normalizeProfile(p) {
  assert(isObject(p), 'A person is missing');
  const sizes = p.waterPresetsMl;
  assert(Array.isArray(sizes) && sizes.length >= 1 && sizes.length <= 6 && sizes.every(n => Number.isInteger(n) && n > 0 && n <= 5000), 'Water sizes must be 1 to 5000 ml');
  assert(p.waterTargetMl == null || (Number.isInteger(p.waterTargetMl) && p.waterTargetMl > 0 && p.waterTargetMl <= 10000), 'The water goal must be 1 to 10000 ml');
  assert(Array.isArray(p.supplements) && p.supplements.length <= 30, 'Too many supplements');
  const ids = new Set(), supplements = p.supplements.map(s => {
    assert(isObject(s) && ID.test(s.id) && !ids.has(s.id), 'A supplement has no valid id'); ids.add(s.id);
    const name = text(s.name, 120); assert(name, 'Give the supplement a name');
    assert(s.time == null || TIME.test(s.time), 'The time must look like 08:30');
    assert(s.withFood == null || typeof s.withFood === 'boolean', 'Say with food, without food, or nothing');
    return { id: s.id, name, dose: text(s.dose, 500), time: s.time || null, withFood: s.withFood ?? null, notes: text(s.notes, 1000) };
  });
  assert(Array.isArray(p.walkAfter) && p.walkAfter.every(m => H.MEALS.includes(m)), 'Walks can follow breakfast, lunch and dinner');
  assert(typeof p.remindAt === 'string' && TIME.test(p.remindAt), 'The time must look like 08:30');
  const list = p.habits === undefined ? [] : p.habits, seen = new Set();
  assert(Array.isArray(list) && list.length <= Habits.MAX_TOTAL, `Up to ${Habits.MAX_TOTAL} habits, with the archived ones`);
  const habits = list.map(h => normalizeHabit(h, seen));
  assert(habits.filter(h => !h.archived).length <= Habits.MAX_ACTIVE, `Up to ${Habits.MAX_ACTIVE} active habits each. Archive one first.`);
  return { visible: bool(p.visible, true), waterPresetsMl: [...new Set(sizes)], waterTargetMl: p.waterTargetMl ?? null, supplements, remindAt: p.remindAt, walkAfter: H.MEALS.filter(m => p.walkAfter.includes(m)), habits };
}

/* ---------- handles for the shared screens ---------- */
// An id can give a name away. The handle is always the same for the same entry, and a tap
// may use it. The log keeps the real id.
const handle = (kind, id) => `${kind}-${createHash('sha256').update(`home-os-${kind}:${id}`).digest('hex').slice(0, 24)}`;
const supplementHandle = id => handle('sa', id), habitHandle = id => handle('ha', id);

const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
const fingerprint = body => createHash('sha256').update(canonical(body)).digest('hex');
const publicEvent = ({ fingerprint: _, ...event }) => event;

class RoutineStore {
  constructor({ dir, now = () => new Date() }) {
    this.dir = ensureDir(path.resolve(dir)); this.now = now;
    this.configFile = path.join(this.dir, 'routine-config.json'); this.logFile = path.join(this.dir, 'routine-events.jsonl');
    if (!fs.existsSync(this.configFile)) writeJson(this.configFile, defaults());
    const c = readJson(this.configFile);
    if (!Number.isInteger(c.version) || !isObject(c.people)) throw new Error('The routine settings can not be read');
    this.config = { ...c, people: Object.fromEntries(H.IDS.map(id => [id, normalizeProfile(c.people[id] || newProfile())])) };
    this.events = []; this.ids = new Map(); this.failed = false;
    this.readLog();
  }
  readLog() {
    if (!fs.existsSync(this.logFile)) return;
    let raw = fs.readFileSync(this.logFile, 'utf8');
    // The power went while a line was being written. That tap was never confirmed, so it is
    // put aside and the rest is used.
    if (raw && !raw.endsWith('\n')) {
      const cut = raw.lastIndexOf('\n') + 1;
      writeAtomic(`${this.logFile}.unfinished`, raw.slice(cut));
      raw = raw.slice(0, cut);
      writeAtomic(this.logFile, raw);
      console.error('Routine log: an unfinished last line was put aside.');
    }
    for (const line of raw.split('\n').filter(Boolean)) {
      const e = JSON.parse(line);
      if (!UUID.test(e.id) || !e.fingerprint || this.ids.has(e.id)) throw new Error('The routine log can not be read');
      this.events.push(e); this.ids.set(e.id, e);
    }
  }
  healthy() { if (this.failed) fail(503, 'The last save did not finish. Restart Home OS, then try again.'); }
  person(id) { assert(H.has(id), 'Unknown person'); return this.config.people[id]; }

  /* ---------- settings ---------- */
  getConfig(shared = false) {
    this.healthy();
    const people = Object.fromEntries(H.people.map(id => {
      const p = structuredClone(this.config.people[id]);
      if (shared) {
        p.supplements = p.visible ? p.supplements.map(s => ({ id: supplementHandle(s.id), name: 'Supplement' })) : [];
        p.habits = p.visible ? p.habits.filter(h => !h.archived).map(h => h.private ? { id: habitHandle(h.id), name: Habits.PRIVATE_LABEL, kind: h.kind, target: h.target, unit: null, step: h.step, schedule: null, private: true, archived: false } : h) : [];
      }
      return [id, { displayName: H.name(id), ...p }];
    }));
    return { schema: this.config.schema, version: this.config.version, updatedAt: this.config.updatedAt, people };
  }
  putConfig(body) {
    this.healthy();
    assert(isObject(body) && Number.isInteger(body.ifVersion), 'ifVersion required');
    if (body.ifVersion !== this.config.version) fail(409, 'Settings changed on another device. Keep your draft and reload before merging.');
    assert(isObject(body.people) && H.people.every(id => isObject(body.people[id])), 'Everyone who lives here must be in the settings');
    const now = this.now(), people = structuredClone(this.config.people);
    for (const id of H.people) {
      const { displayName: _, ...given } = body.people[id];
      const next = normalizeProfile({ ...this.config.people[id], ...given });
      const before = new Map(this.config.people[id].habits.map(h => [h.id, h])), after = new Set(next.habits.map(h => h.id));
      for (const old of before.keys()) if (!after.has(old)) fail(400, 'Habits can be archived, not deleted. Reload and try again.');
      for (const h of next.habits) {
        const old = before.get(h.id);
        if (old && old.kind !== h.kind) fail(400, 'A habit can’t change between check and amount. Archive it and add a new one.');
        h.createdAt = old ? old.createdAt : now.toISOString(); h.createdDay = old ? old.createdDay : dayKey(now);
        h.archivedAt = h.archived ? (old && old.archived && old.archivedAt) || now.toISOString() : null;
      }
      people[id] = next;
    }
    const next = { ...this.config, version: this.config.version + 1, updatedAt: now.toISOString(), people };
    try { writeJson(this.configFile, next); } catch (e) { this.failed = true; throw e; }
    this.config = next;
    return this.getConfig();
  }
  // When a supplement that isn't ticked counts as late, for the board and the reminder.
  remindAt(id) { return this.person(id).remindAt; }
  setRemindAt(id, time) {
    assert(typeof time === 'string' && TIME.test(time), 'The time must look like 08:30');
    if (this.remindAt(id) !== time) this.putConfig({ ifVersion: this.config.version, people: { ...this.getConfig().people, [id]: { ...this.person(id), remindAt: time } } });
  }

  /* ---------- the log ---------- */
  append(e) {
    const fresh = !fs.existsSync(this.logFile), fd = fs.openSync(this.logFile, 'a', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(e) + '\n'); fs.fsyncSync(fd); } catch (err) { this.failed = true; throw err; } finally { fs.closeSync(fd); }
    if (fresh) own(this.logFile, 0o600);
    this.events.push(e); this.ids.set(e.id, e);
  }
  // One person's day, without what was undone.
  active(id, day) {
    const events = this.events.filter(e => e.person === id && e.day === day), undone = new Set(events.filter(e => e.type === 'undo').map(e => e.undoes));
    return events.filter(e => !['undo', 'noop'].includes(e.type) && !undone.has(e.id));
  }
  // The last thing that happened to one supplement or walk. A tap names what it saw.
  revision(id, day, key, value) {
    let rev = null;
    for (const e of this.events) if (e.person === id && e.day === day && e.type !== 'noop' && e[key] === value) rev = e.id;
    return rev;
  }
  last(active, type, key, value) { return active.filter(e => e.type === type && e[key] === value).at(-1); }
  habitActiveOn(h, day) {
    if (!Habits.scheduledOn(h, day) || (h.createdDay && day < h.createdDay)) return false;
    return h.archived ? !!h.archivedAt && day < dayKey(h.archivedAt) : true;
  }
  habitDone(active, id) { return Habits.round2(active.filter(e => e.type === 'habit' && e.habitId === id).reduce((n, e) => n + e.amount, 0)); }
  supplementWaiting(id, day) {
    this.healthy();
    if (!H.has(id) || !H.tiles.supplement) return false;
    const active = this.active(id, day);
    return this.config.people[id].supplements.some(s => this.last(active, 'supplement', 'supplementId', s.id)?.status !== 'taken');
  }
  walks(id, day, active) {
    return this.config.people[id].walkAfter.map(meal => { const e = this.last(active, 'walk', 'meal', meal); return { meal, done: !!e, eventId: e?.id ?? null, revision: this.revision(id, day, 'meal', meal) }; });
  }

  /* ---------- what a page shows ---------- */
  // `shared`: what the kitchen screen may see. Without it: the person's own page.
  today(id, day = dayKey(this.now()), shared = false) {
    this.healthy(); const p = this.person(id); assert(validDay(day), 'Unknown day');
    const active = this.active(id, day), visible = !shared || p.visible, water = active.filter(e => e.type === 'water');
    return {
      day, person: id, displayName: H.name(id), configVersion: this.config.version, visible: p.visible,
      water: { totalMl: water.reduce((n, e) => n + e.amountMl, 0), targetMl: p.waterTargetMl, events: visible ? water.map(publicEvent) : [] },
      supplements: visible ? p.supplements.map(s => {
        const e = this.last(active, 'supplement', 'supplementId', s.id);
        return { ...(shared ? { id: supplementHandle(s.id), name: 'Supplement' } : s), status: e ? 'taken' : 'not_logged', revision: this.revision(id, day, 'supplementId', s.id), eventId: e?.id || null, at: e?.at || null };
      }) : [],
      walks: visible ? this.walks(id, day, active) : [],
      habits: visible ? p.habits.filter(h => this.habitActiveOn(h, day) || active.some(e => e.type === 'habit' && e.habitId === h.id)).map(h => {
        const done = this.habitDone(active, h.id), hide = shared && h.private;
        return { id: hide ? habitHandle(h.id) : h.id, name: hide ? Habits.PRIVATE_LABEL : h.name, kind: h.kind, target: h.target, unit: hide ? null : h.unit, step: h.step, schedule: hide ? null : h.schedule, private: h.private, archived: h.archived,
          done, complete: Habits.isComplete({ target: h.target, done }), entries: active.filter(e => e.type === 'habit' && e.habitId === h.id).map(e => ({ id: e.id, amount: e.amount, at: e.at })) };
      }) : [],
    };
  }
  summary(from, to, id, shared = false) {
    assert(validDay(from) && validDay(to) && from <= to, 'Unknown days');
    const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1; assert(days <= 31, 'Ask for 31 days at most');
    return { person: id, from, to, days: Array.from({ length: days }, (_, i) => this.today(id, dayAfter(from, i), shared)) };
  }
  // Today for everyone: counts and handles only, so it can hang in the kitchen.
  board(day = dayKey(this.now())) {
    this.healthy(); assert(validDay(day), 'Unknown day');
    const people = {};
    for (const id of H.people) {
      const p = this.config.people[id];
      if (!p.visible) { people[id] = null; continue; }
      const active = this.active(id, day), habits = [];
      if (H.tiles.water && p.waterTargetMl) {
        const done = active.filter(e => e.type === 'water').reduce((n, e) => n + e.amountMl, 0);
        habits.push({ key: 'water', source: 'water', kind: 'amount', name: 'Water', private: false, target: p.waterTargetMl, done, unit: 'ml', step: p.waterPresetsMl[0], complete: done >= p.waterTargetMl });
      }
      // The earliest first. Those without a time keep their order at the end.
      const ordered = H.tiles.supplement ? p.supplements.map((s, i) => ({ s, i })).sort((a, b) => (a.s.time || '99:99').localeCompare(b.s.time || '99:99') || a.i - b.i).map(x => x.s) : [];
      for (const s of ordered) {
        const taken = !!this.last(active, 'supplement', 'supplementId', s.id), h = supplementHandle(s.id);
        habits.push({ key: `supp:${h}`, source: 'supplement', kind: 'check', name: 'Supplement', private: true, target: 1, done: taken ? 1 : 0, unit: null, step: null, complete: taken, handle: h, revision: this.revision(id, day, 'supplementId', s.id) });
      }
      if (H.tiles.walks && p.walkAfter.length) {
        const walks = this.walks(id, day, active), done = walks.filter(w => w.done).length, next = walks.find(w => !w.done);
        habits.push({ key: 'walks', source: 'walks', kind: 'check', name: 'Walks', private: false, target: walks.length, done, unit: null, step: null, complete: !next, next: next ? { meal: next.meal, revision: next.revision } : null });
      }
      for (const h of p.habits) {
        if (!this.habitActiveOn(h, day)) continue;
        const done = this.habitDone(active, h.id), key = h.private ? habitHandle(h.id) : h.id;
        habits.push({ key: `habit:${key}`, source: 'custom', kind: h.kind, name: h.private ? Habits.PRIVATE_LABEL : h.name, private: h.private, target: h.target, done, unit: h.private ? null : h.unit, step: h.step, complete: Habits.isComplete({ target: h.target, done }), handle: key });
      }
      people[id] = { displayName: H.name(id), lateAt: ordered.length ? p.remindAt : null, habits };
    }
    return { day, expectedDay: day, configVersion: this.config.version, people };
  }

  /* ---------- one tap ---------- */
  write(body, undo = false) {
    this.healthy();
    assert(isObject(body) && UUID.test(body.id), 'Each entry needs its own id'); assert(H.has(body.person), 'Unknown person');
    const kinds = { undo: ['undoes', 'expectedRevision', 'expectedDay'], water: ['amountMl'], supplement: ['supplementId', 'status', 'expectedRevision', 'expectedDay'], walk: ['meal', 'expectedRevision', 'expectedDay'], habit: ['habitId', 'amount', 'expectedDay'] };
    assert(undo || (body.type !== 'undo' && Object.hasOwn(kinds, body.type)), 'Unknown kind of entry');
    const allowed = kinds[undo ? 'undo' : body.type];
    assert(Object.keys(body).every(k => ['id', 'person', 'source', ...(undo ? [] : ['type']), ...allowed].includes(k)), 'Unknown field');
    const fp = fingerprint(body), before = this.ids.get(body.id);
    // Someone who used a handle gets the handle back, never the id behind it.
    const shown = e => { const out = publicEvent(e); for (const [k, start] of [['habitId', 'ha-'], ['supplementId', 'sa-']]) if (typeof body[k] === 'string' && body[k].startsWith(start) && out[k]) out[k] = body[k]; return out; };
    if (before) {
      if (before.fingerprint !== fp) fail(409, 'This id was already used for something else');
      return { ok: true, event: shown(before), deduped: true, noop: before.type === 'noop' };
    }
    assert(SOURCES.includes(body.source), 'Unknown source');
    const now = this.now(), day = dayKey(now), p = this.config.people[body.person], active = this.active(body.person, day);
    const e = { id: body.id, person: body.person, source: body.source, at: now.toISOString(), day, fingerprint: fp };
    const sameDay = (d = day) => { assert(validDay(body.expectedDay), 'The day is missing'); if (body.expectedDay !== day || d !== day) fail(409, 'The day changed. Reload and check today.'); };
    const sameRevision = (key, value) => {
      assert(Object.hasOwn(body, 'expectedRevision') && (body.expectedRevision === null || UUID.test(body.expectedRevision)), 'expectedRevision required');
      if (body.expectedRevision !== this.revision(body.person, day, key, value)) fail(409, 'That changed on another device. Reload and check it.');
    };
    if (undo) {
      const target = UUID.test(body.undoes) && this.ids.get(body.undoes);
      assert(target && target.person === body.person && !['undo', 'noop'].includes(target.type), 'There is nothing to undo');
      if (this.events.some(x => x.type === 'undo' && x.undoes === target.id)) Object.assign(e, { type: 'noop', reason: 'already_undone' });
      else {
        const key = { supplement: 'supplementId', walk: 'meal' }[target.type];
        if (key) {
          sameDay(target.day); sameRevision(key, target[key]);
          if (this.last(this.active(body.person, target.day), target.type, key, target[key])?.id !== target.id) fail(409, 'Only the latest entry can be undone');
          e[key] = target[key];
        }
        Object.assign(e, { type: 'undo', undoes: target.id, day: target.day });
      }
    } else if (body.type === 'water') {
      assert(Number.isInteger(body.amountMl) && body.amountMl > 0 && body.amountMl <= 5000, 'The amount must be 1 to 5000 ml');
      Object.assign(e, { type: 'water', amountMl: body.amountMl });
    } else if (body.type === 'supplement') {
      const s = p.supplements.find(x => x.id === body.supplementId || supplementHandle(x.id) === body.supplementId); assert(s, 'Unknown supplement');
      assert(body.status === 'taken', 'A supplement can only be taken');
      sameDay();
      if (this.last(active, 'supplement', 'supplementId', s.id)) Object.assign(e, { type: 'noop', reason: 'already_recorded' });
      else { sameRevision('supplementId', s.id); Object.assign(e, { type: 'supplement', supplementId: s.id, status: 'taken' }); }
    } else if (body.type === 'walk') {
      assert(p.walkAfter.includes(body.meal), 'Unknown walk');
      sameDay();
      if (this.last(active, 'walk', 'meal', body.meal)) Object.assign(e, { type: 'noop', reason: 'already_recorded' });
      else { sameRevision('meal', body.meal); Object.assign(e, { type: 'walk', meal: body.meal }); }
    } else {
      const h = typeof body.habitId === 'string' && p.habits.find(x => x.id === body.habitId || habitHandle(x.id) === body.habitId); assert(h, 'Unknown habit');
      sameDay();
      if (h.archived || !this.habitActiveOn(h, day)) fail(409, 'This habit changed on another device. Reload and check it.');
      if (h.kind === 'check') {
        assert(!Object.hasOwn(body, 'amount') || body.amount === 1, 'A habit is ticked once at a time');
        Object.assign(e, this.habitDone(active, h.id) >= h.target ? { type: 'noop', reason: 'already_complete' } : { type: 'habit', habitId: h.id, amount: 1 });
      } else {
        assert(Habits.isAmount(body.amount), 'The amount must be above 0, with 2 decimals at most');
        Object.assign(e, { type: 'habit', habitId: h.id, amount: body.amount });
      }
    }
    this.append(e);
    return { ok: true, event: shown(e), noop: e.type === 'noop' };
  }
}
module.exports = { RoutineStore, dayKey, clock };
