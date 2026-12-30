// Shared rules for the meal plan, used by the page and the tests.
// The plan is kept by weekday (Monday to Sunday). Each planned meal also has its date.
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HomeMealPlan = api;
})(typeof window !== 'undefined' ? window : null, function (H) {
  'use strict';
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'];

  // The next 7 days from `today`: [{ day: 'Monday', label: 'Today' | 'Tomorrow' | 'Wed', offset }]
  function planTargets(today) {
    return Array.from({ length: 7 }, (_, offset) => {
      const day = weekdayOf(addDays(today, offset));
      return { day, label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : day.slice(0, 3), offset };
    });
  }

  // For messages and buttons: "tonight's dinner", "tomorrow's lunch", "Friday dinner".
  function describePlanTarget(day, mealType, today) {
    const meal = MEAL_TYPES.includes(mealType) ? mealType : 'dinner', offset = planTargets(today).findIndex(t => t.day === day);
    if (offset === 0) return meal === 'dinner' ? "tonight's dinner" : `today's ${meal}`;
    return offset === 1 ? `tomorrow's ${meal}` : `${day} ${meal}`;
  }

  // Display text for whatever occupies a meal slot (string, recipe slot object, or empty).
  function slotSummary(slot) {
    if (!slot) return '';
    if (typeof slot === 'string') return slot.trim();
    if (typeof slot === 'object') {
      if (slot.mode === 'loading') return '';
      return String(slot.title || '').trim();
    }
    return '';
  }

  function slotIsEmpty(slot) {
    return slotSummary(slot) === '';
  }

  // Best default meal chip for a recipe: its own meal_type when valid, else dinner.
  function defaultMealType(recipe) {
    const raw = String((recipe && (recipe.mealType || recipe.meal_type)) || '').toLowerCase();
    if (MEAL_TYPES.includes(raw)) return raw;
    return 'dinner';
  }

  /* ---------- the week ---------- */
  const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekdayOf = key => WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];
  // "Thu 7 January"
  const dateLabel = key => H.day(key, { weekday: 'short', day: 'numeric', month: 'long' });
  // What one slot says on screen. `otherDate`: the slot under this weekday is really
  // for another week (a planner writes next Thursday early), so the row must say so.
  function mealView(slot, date) {
    const s = slot && typeof slot === 'object' ? slot : {};
    const raw = s.status === 'skip' ? 'Skipped' : s.mode === 'loading' ? '' : String(typeof slot === 'string' ? slot : s.title || s.manual || '').trim();
    const text = /^open$/i.test(raw) ? '' : raw;
    const recipeId = text && s.status !== 'skip' && Number.isInteger(Number(s.recipeId)) && Number(s.recipeId) > 0 ? Number(s.recipeId) : null;
    return { text, slot: text ? slot : '', recipeId, minutes: text ? Number(s.totalTimeMinutes) || 0 : 0, sourceUrl: text ? String(s.sourceUrl || '') : '', otherDate: text && s.date && s.date !== date ? s.date : '' };
  }
  // Two copies of a slot are the same plan when this is equal (slotKey in server/lists.js).
  function planKey(slot) {
    const s = slot && typeof slot === 'object' ? slot : {}, skip = s.status === 'skip';
    const text = String(typeof slot === 'string' ? slot : s.mode === 'loading' ? '' : s.title || s.manual || '').trim().toLowerCase();
    const clean = text === 'open' ? '' : text;
    return clean || skip ? JSON.stringify([clean, s.recipeId == null ? null : String(s.recipeId), skip]) : '';
  }
  // Seven rows from today, whatever weekday that is.
  function weekRows(meals, today) {
    return Array.from({ length: 7 }, (_, offset) => {
      const date = addDays(today, offset), day = weekdayOf(date), m = (meals && meals[day]) || {};
      const row = { day, date, offset, label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : day };
      for (const type of MEAL_TYPES) row[type] = mealView(m[type], date);
      return row;
    });
  }
  const plain = name => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  // Ingredients the pantry lacks for the week's recipes, each once: still to buy, and
  // already on the list. Today's breakfast and lunch stop counting once they're over.
  // `unchecked`: recipes with no saved ingredients (or deleted), so nobody can say.
  // `unknown`: typed meals that may need shopping, unlike leftovers or a takeaway.
  const NO_SHOPPING = /^(leftovers?\b.*|eating out|take ?(away|out)|skipped)$/i;
  function weekMissing(rows, coverage, shopping, hour = 0) {
    const onList = new Set((shopping || []).map(plain)), seen = new Set(), missing = [], listed = [], unchecked = [], unknown = [];
    const note = (list, name) => { if (!list.some(n => plain(n) === plain(name))) list.push(name); };
    for (const row of rows) for (const type of MEAL_TYPES) {
      const m = row[type];
      if (!m.text || m.otherDate || (row.offset === 0 && ((type === 'breakfast' && hour >= 11) || (type === 'lunch' && hour >= 15)))) continue;
      if (!m.recipeId) { if (!NO_SHOPPING.test(m.text)) note(unknown, m.text); continue; }
      const found = coverage[m.recipeId];
      if (!found || (!found.needed && !(found.missing || []).length)) { note(unchecked, m.text); continue; }
      for (const name of found.missing || []) {
        const key = plain(name);
        if (!key || seen.has(key)) continue;
        seen.add(key); (onList.has(key) ? listed : missing).push(name);
      }
    }
    return { missing, listed, unchecked, unknown };
  }

  return { planKey, weekRows, weekMissing, mealView, dateLabel, WEEKDAYS, MEAL_TYPES, weekdayOf, planTargets, describePlanTarget, slotSummary, slotIsEmpty, defaultMealType };
});
