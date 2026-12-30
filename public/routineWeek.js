// One person's week, from what was really logged. Used by the page, the server and tests.
//
// A missing entry is never read as "skipped", and nothing is claimed about a day that
// hasn't come. A day without a goal or a supplement is "not applicable", not a success.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RoutineWeek = api;
})(typeof window !== 'undefined' ? window : null, function () {
  const DAY_MS = 86400000;
  const LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const LONG_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  function validDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const time = Date.parse(day + 'T00:00:00Z');
    // Rejects impossible calendar dates such as 2026-13-01 and 2026-02-30,
    // which Date.parse either refuses or silently rolls forward.
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
  }

  // Days are compared as plain dates, so a clock change never moves one into the wrong week.
  function weekDays(day) {
    if (!validDay(day)) throw new Error('Invalid day');
    const time = Date.parse(day + 'T00:00:00Z');
    const mondayIndex = (new Date(time).getUTCDay() + 6) % 7;
    const monday = time - mondayIndex * DAY_MS;
    return Array.from({ length: 7 }, (_, i) => new Date(monday + i * DAY_MS).toISOString().slice(0, 10));
  }

  function waterCell(view) {
    const water = view && view.water;
    if (!water) return { state: 'not_applicable', totalMl: 0, goalMl: null, fraction: 0 };
    const goalMl = Number.isInteger(water.targetMl) && water.targetMl > 0 ? water.targetMl : null;
    const totalMl = Number.isFinite(water.totalMl) ? water.totalMl : 0;
    if (goalMl === null) return { state: 'not_applicable', totalMl, goalMl: null, fraction: 0 };
    const fraction = Math.max(0, Math.min(1, totalMl / goalMl));
    const state = totalMl >= goalMl ? 'complete' : totalMl > 0 ? 'partial' : 'empty';
    return { state, totalMl, goalMl, fraction };
  }

  // Only supplements with confirmed directions can be expected. Entries still
  // awaiting directions are excluded, exactly as the due list excludes them.
  function supplementCell(view) {
    const list = (view && view.supplements) || [];
    const applicable = list.filter(s => s && s.pendingConfirmation === false);
    if (!applicable.length) return { state: 'not_applicable', taken: 0, applicable: 0, fraction: 0 };
    const taken = applicable.filter(s => s.status === 'taken').length;
    const state = taken === applicable.length ? 'complete' : taken > 0 ? 'partial' : 'empty';
    return { state, taken, applicable: applicable.length, fraction: taken / applicable.length };
  }

  function walkCell(view) {
    const walks = (view && view.movement && view.movement.walks) || [];
    if (!walks.length) return { state: 'not_applicable', done: 0, total: 0, marks: [] };
    const marks = walks.map(w => ({ meal: w.meal, status: w.status || 'not_logged' }));
    const done = marks.filter(w => w.status === 'done').length;
    const state = done === marks.length ? 'complete' : done > 0 ? 'partial' : 'empty';
    return { state, done, total: marks.length, marks };
  }

  // Monday to Sunday for the week containing `today`. Days after today
  // are marked future and carry no logged-state claim at all.
  function weekCells(summary, options) {
    const today = options && options.today;
    if (!validDay(today)) throw new Error('Invalid today');
    const byDay = new Map(((summary && summary.days) || []).filter(v => v && v.day).map(v => [v.day, v]));
    return weekDays(today).map((day, index) => {
      const view = byDay.get(day) || null;
      const isFuture = day > today;
      const future = { state: 'future' };
      return {
        day,
        label: LABELS[index],
        longLabel: LONG_LABELS[index],
        dayOfMonth: Number(day.slice(8, 10)),
        isToday: day === today,
        isFuture,
        hasView: !!view,
        water: isFuture ? future : waterCell(view),
        supplements: isFuture ? future : supplementCell(view),
        walks: isFuture ? future : walkCell(view)
      };
    });
  }

  return {
    LABELS, LONG_LABELS, validDay, weekDays,
    waterCell, supplementCell, walkCell, weekCells
  };
});
