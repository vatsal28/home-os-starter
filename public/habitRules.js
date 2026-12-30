/* Habits: something a person does on most days and ticks off. A check habit ("Stretch",
   1 to 10 times a day) or an amount ("Read 20 pages": a target, a unit and a step).
   Water, supplements and walks keep their own settings and records. Shared by the server
   and the page. Nothing here reads the clock: callers pass the day at home. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HabitRules = api;
})(typeof window !== 'undefined' ? window : null, function (H) {
  'use strict';
  const KINDS = ['check', 'amount'];
  const MAX_NAME = 60;
  const MAX_UNIT = 12;
  const MAX_CHECK_TARGET = 10;
  const MAX_AMOUNT = 100000;
  const MAX_ACTIVE = 20;
  const MAX_TOTAL = 60;
  // 0 is Sunday, as in todoRules.js.
  const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // Monday first, for forms and labels.
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const PRIVATE_LABEL = 'Private habit';

  function isDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const t = Date.parse(day + 'T00:00:00Z');
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
  }
  function weekdayOf(day) { return new Date(day + 'T00:00:00Z').getUTCDay(); }

  // A positive amount with at most two decimals (2.5 km, 0.25 L, 20 pages).
  function isAmount(n, max = MAX_AMOUNT) {
    return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
  }
  function round2(n) { return Math.round(n * 100) / 100; }

  function normalizeSchedule(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.kind === 'daily' && Object.keys(raw).length === 1) return { kind: 'daily' };
    if (raw.kind === 'weekdays' && Object.keys(raw).every(k => k === 'kind' || k === 'days')) {
      const days = raw.days;
      if (!Array.isArray(days) || !days.length || days.length > 7) return null;
      if (!days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
      if (new Set(days).size !== days.length) return null;
      return { kind: 'weekdays', days: days.slice().sort((a, b) => a - b) };
    }
    return null;
  }
  function scheduledOn(habit, day) {
    if (!habit || !isDay(day)) return false;
    const s = habit.schedule;
    if (!s || s.kind === 'daily') return true;
    return s.kind === 'weekdays' && s.days.includes(weekdayOf(day));
  }
  function scheduleLabel(schedule) {
    if (!schedule || schedule.kind === 'daily') return 'Every day';
    const d = schedule.days.slice().sort((a, b) => a - b).join(',');
    if (d === '0,1,2,3,4,5,6') return 'Every day';
    if (d === '1,2,3,4,5') return 'Weekdays';
    if (d === '0,6') return 'Weekends';
    if (schedule.days.length === 1) return `${WEEKDAY_LONG[schedule.days[0]]}s`;
    return WEEK_ORDER.filter(n => schedule.days.includes(n)).map(n => WEEKDAY_SHORT[n]).join(', ');
  }

  /* Validate the editable fields of one habit (add or edit).
     Returns {ok:true, value} or {ok:false, error}; the server runs the same check. */
  function validateHabitInput(input) {
    const i = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    if (typeof i.name !== 'string') return { ok: false, error: 'Give the habit a name' };
    const name = i.name.trim().replace(/\s+/g, ' ');
    if (!name) return { ok: false, error: 'Give the habit a name' };
    if (name.length > MAX_NAME) return { ok: false, error: `Name is too long (${MAX_NAME} characters max)` };
    if (!KINDS.includes(i.kind)) return { ok: false, error: 'Kind must be check or amount' };
    const schedule = normalizeSchedule(i.schedule);
    if (!schedule) return { ok: false, error: 'Pick every day, or at least one weekday' };
    if (i.private !== undefined && typeof i.private !== 'boolean') return { ok: false, error: 'Private must be on or off' };
    const value = { name, kind: i.kind, target: null, unit: null, step: null, schedule, private: i.private === true };
    if (i.kind === 'check') {
      if (!Number.isInteger(i.target) || i.target < 1 || i.target > MAX_CHECK_TARGET) return { ok: false, error: `Times a day must be 1 to ${MAX_CHECK_TARGET}` };
      value.target = i.target;
    } else {
      if (!isAmount(i.target)) return { ok: false, error: 'Daily target must be a number above 0 (2 decimals max)' };
      if (typeof i.unit !== 'string') return { ok: false, error: 'Give a unit, such as pages or km' };
      const unit = i.unit.trim().replace(/\s+/g, ' ');
      if (!unit || unit.length > MAX_UNIT) return { ok: false, error: `Unit must be 1 to ${MAX_UNIT} characters` };
      if (!isAmount(i.step) || i.step > i.target) return { ok: false, error: 'Step must be above 0 and no more than the target' };
      Object.assign(value, { target: i.target, unit, step: i.step });
    }
    return { ok: true, value };
  }

  /* "750 ml", "1.5 L", "20 pages", "2.5 km". Water is stored in ml and shown in
     litres once its goal reaches a litre, so the pair always shares one unit. */
  function trim(n, decimals) {
    const s = Number(n).toFixed(decimals);
    return decimals ? s.replace(/\.?0+$/, '') : s;
  }
  function amountText(done, target, unit) {
    const d = Number(done) || 0;
    if (unit === 'ml') {
      if (target >= 1000) return `${trim(d / 1000, 2)} of ${trim(target / 1000, 2)} L`;
      return `${H.num(Math.round(d))} of ${H.num(Math.round(target))} ml`;
    }
    const pair = `${trim(round2(d), 2)} of ${trim(target, 2)}`;
    return unit ? `${pair} ${unit}` : pair;
  }
  function stepText(step, unit) {
    if (unit === 'ml') return step >= 1000 ? `${trim(step / 1000, 2)} L` : `${Math.round(step)} ml`;
    return unit ? `${trim(step, 2)} ${unit}` : trim(step, 2);
  }
  function progressText(h) {
    if (h.kind === 'check') return h.target > 1 ? `${Math.min(h.done, h.target)} of ${h.target}` : '';
    return amountText(h.done, h.target, h.unit);
  }
  function fraction(h) {
    if (!h || !(h.target > 0)) return 0;
    return Math.max(0, Math.min(1, (Number(h.done) || 0) / h.target));
  }
  function isComplete(h) { return !!h && h.target > 0 && (Number(h.done) || 0) >= h.target - 1e-9; }

  /* Board rows for one person: open habits in order, completed ones collapsed. */
  function splitDone(habits) {
    const list = Array.isArray(habits) ? habits : [];
    return { open: list.filter(h => !isComplete(h)), done: list.filter(isComplete) };
  }

  return {
    KINDS, MAX_NAME, MAX_UNIT, MAX_CHECK_TARGET, MAX_AMOUNT, MAX_ACTIVE, MAX_TOTAL,
    WEEKDAY_SHORT, WEEKDAY_LONG, WEEK_ORDER, PRIVATE_LABEL,
    isDay, weekdayOf, isAmount, round2, normalizeSchedule, scheduledOn, scheduleLabel,
    validateHabitInput, amountText, stepText, progressText, fraction, isComplete, splitDone
  };
});
