'use strict';
/* Shopping, pantry and the meal plan, one change at a time.
   POST /api/household {ops: [...]}  ->  {ok, results, state}

   A phone never sends its whole copy of the lists. It says what changed ("remove this
   item"), and the server applies that to what is saved now, so two phones can't erase
   each other's changes. All ops in a request apply, or none do. Every op is safe to send
   twice, so a request without an answer can be sent again.

   shopping.add    {item: {id, name}, at?}
   shopping.remove {id, tick?, n?}         `tick` and `n` say whose tick it is (shoppingTicks.js)
   shopping.untick {id, tick, n, at?}      Undo: back on the list only if that tick took it off
   pantry.add      {id, name, quantity?}
   pantry.update   {id, name, categoryOverride, quantity?}
   pantry.remove   {id}
   pantry.tobuy    {id, shoppingId}        off the pantry, onto the list
   pantry.restore  {item, at?}             Undo: the exact row back
   meal.set        {day, mealType, slot, expect?}  409 if the slot isn't `expect`

   Meals are kept by weekday, and each planned meal has its `date`. One whose date has
   passed is no longer served, so last Sunday's dinner can't be this Sunday's. A meal
   written without a date gets the next date of its weekday. */
const { normalizeState, normalizeName, pantryKey } = require('./pantryState');
const { openTicks } = require('./shoppingTicks');
const { readJson, writeJson } = require('./files');
const Dates = require('../public/todoRules');

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'];
const MAX_OPS = 60;
const MAX_NAME = 120;
const SWEEP_MS = 10 * 60 * 1000;

const fail = (status, message, extra) => Object.assign(new Error(message), { statusCode: status, extra });
const clone = value => JSON.parse(JSON.stringify(value));

/* ---------- meals: dates ---------- */
function slotText(slot) {
    if (!slot) return '';
    const text = typeof slot === 'string' ? slot : slot.mode === 'loading' ? '' : (slot.title || slot.manual);
    const clean = String(text || '').trim();
    return /^open$/i.test(clean) ? '' : clean;
}
const isPlanned = slot => !!slotText(slot) || (!!slot && slot.status === 'skip');
// What makes two copies of a slot "the same plan". Extras don't count,
// so changing one never blocks an Undo.
function slotKey(slot) {
    if (!isPlanned(slot)) return '';
    const s = typeof slot === 'string' ? {} : slot;
    return JSON.stringify([slotText(slot).toLowerCase(), s.recipeId == null ? null : String(s.recipeId), s.status === 'skip']);
}
function nextDate(weekday, today) {
    const target = Dates.WEEKDAYS.indexOf(weekday);
    return target < 0 ? null : Dates.addDays(today, (target - Dates.weekdayOf(today) + 7) % 7);
}
// Someone may write next Thursday's meal on a Thursday, so a real date for that
// weekday that hasn't passed is kept; anything else gets the weekday's next date.
function usableDate(date, weekday, today) {
    return typeof date === 'string' && Dates.isDateKey(date) && date >= today && Dates.WEEKDAYS[Dates.weekdayOf(date)] === weekday ? date : null;
}
function withDate(slot, date) {
    if (typeof slot === 'string') return { mode: 'manual', title: slot.trim(), manual: slot.trim(), date };
    return { ...slot, date };
}
/* Dates every undated slot and empties the ones whose day has passed. Returns
   true when something changed. */
function refreshMeals(state, today) {
    let changed = false;
    for (const [weekday, meals] of Object.entries(state.meals || {})) {
        const next = nextDate(weekday, today);
        if (!next || !meals || typeof meals !== 'object') continue;
        for (const type of MEAL_TYPES) {
            const slot = meals[type];
            if (!isPlanned(slot)) continue;
            const dated = typeof slot === 'object' && Dates.isDateKey(slot.date) && Dates.WEEKDAYS[Dates.weekdayOf(slot.date)] === weekday;
            if (!dated) { meals[type] = withDate(slot, next); changed = true; }
            else if (slot.date < today) { meals[type] = ''; changed = true; }
        }
    }
    return changed;
}

/* ---------- ops ---------- */
function cleanName(value) {
    const name = normalizeName(value);
    if (!name) throw fail(400, 'Give it a name.');
    if (name.length > MAX_NAME) throw fail(400, `That name is too long (${MAX_NAME} characters at most).`);
    return name;
}
const cleanQuantity = value => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
function cleanId(value) {
    if ((typeof value === 'number' && Number.isSafeInteger(value)) || (typeof value === 'string' && value && value.length <= 120)) return value;
    throw fail(400, 'That item has no valid id.');
}
// Which device's tick, and its number there. A plain remove sends neither.
function cleanTick(op, needed) {
    if (!needed && op.tick === undefined && op.n === undefined) return null;
    if (typeof op.tick !== 'string' || !op.tick || op.tick.length > 200 || op.tick.startsWith('__') || !Number.isSafeInteger(op.n) || op.n < 0) throw fail(400, 'That tick isn’t valid.');
    return op.tick;
}
const at = (list, index) => Number.isInteger(index) ? Math.max(0, Math.min(list.length, index)) : 0;
const indexOfId = (list, id) => list.findIndex(x => String(x.id) === String(id));
const indexOfName = (list, name) => list.findIndex(x => pantryKey(x.name) === pantryKey(name));

const OPS = {
    'shopping.add'(state, op, ctx) {
        const id = cleanId(op.item && op.item.id), name = cleanName(op.item && op.item.name);
        const there = state.shopping.find(x => String(x.id) === String(id)) || state.shopping[indexOfName(state.shopping, name)];
        if (there) return { status: 'exists', item: there };
        const item = { id, name, checked: false };
        state.shopping.splice(at(state.shopping, op.at), 0, item);
        ctx.ticks.settle(id);
        return { status: 'done', item };
    },
    'shopping.remove'(state, op, ctx) {
        const id = cleanId(op.id), tick = cleanTick(op, false), i = indexOfId(state.shopping, id);
        // Noted, but the item is still here: the list wasn't saved after the note. Do it again.
        const unsaved = tick && i >= 0 && ctx.ticks.same(tick, op.n) && String(ctx.ticks.took(tick)?.id) === String(id);
        if (tick && !unsaved && !ctx.ticks.isNew(tick, op.n)) return { status: 'seen' };
        const item = i < 0 ? null : state.shopping.splice(i, 1)[0];
        // Not there: what this tick took earlier, if its Undo never arrived, is still its own.
        if (tick) ctx.ticks.note(tick, op.n, item || ctx.ticks.took(tick));
        return item ? { status: 'done', item, at: i } : { status: 'gone' };
    },
    'shopping.untick'(state, op, ctx) {
        const id = cleanId(op.id), tick = cleanTick(op, true), mine = ctx.ticks.took(tick);
        const there = () => state.shopping.find(x => String(x.id) === String(id)) || (mine && state.shopping[indexOfName(state.shopping, mine.name)]);
        const news = ctx.ticks.isNew(tick, op.n);
        if (news) ctx.ticks.note(tick, op.n, null);
        if (there()) return { status: 'exists', item: there() };
        if (!news || !mine) return { status: 'gone' };
        const item = { id: mine.id, name: mine.name, checked: false };
        state.shopping.splice(at(state.shopping, op.at), 0, item);
        return { status: 'done', item };
    },
    'pantry.add'(state, op, ctx) {
        const id = cleanId(op.id), name = cleanName(op.name), quantity = cleanQuantity(op.quantity);
        const existing = state.pantry[indexOfName(state.pantry, name)];
        if (existing) {
            Object.assign(existing, { updatedAt: ctx.nowIso, ...(quantity ? { quantity } : {}) });
            return { status: 'exists', item: existing };
        }
        const item = { id, name, quantity, categoryOverride: '', createdAt: ctx.nowIso, updatedAt: ctx.nowIso };
        state.pantry.unshift(item);
        return { status: 'done', item };
    },
    'pantry.update'(state, op, ctx) {
        const item = state.pantry[indexOfId(state.pantry, cleanId(op.id))];
        if (!item) throw fail(404, 'That item is no longer in the pantry.');
        const name = cleanName(op.name);
        if (state.pantry.some(x => x !== item && pantryKey(x.name) === pantryKey(name))) throw fail(409, `${name} is already in the pantry.`);
        Object.assign(item, { name, categoryOverride: String(op.categoryOverride || '').slice(0, 40), ...(op.quantity === undefined ? {} : { quantity: cleanQuantity(op.quantity) }), updatedAt: ctx.nowIso });
        return { status: 'done', item };
    },
    'pantry.remove'(state, op) {
        const i = indexOfId(state.pantry, cleanId(op.id));
        if (i < 0) return { status: 'gone' };
        return { status: 'done', item: state.pantry.splice(i, 1)[0], at: i };
    },
    'pantry.tobuy'(state, op, ctx) {
        const shoppingId = cleanId(op.shoppingId);
        const removed = OPS['pantry.remove'](state, op);
        if (removed.status !== 'done') return removed;
        // The list may already have it: then Undo must leave that row alone.
        const added = OPS['shopping.add'](state, { item: { id: shoppingId, name: removed.item.name } }, ctx);
        return { ...removed, shoppingId: added.status === 'done' ? shoppingId : null };
    },
    'pantry.restore'(state, op) {
        const row = op.item && typeof op.item === 'object' ? op.item : {};
        const id = cleanId(row.id), name = cleanName(row.name);
        const there = state.pantry[indexOfId(state.pantry, id)] || state.pantry[indexOfName(state.pantry, name)];
        if (there) return { status: 'exists', item: there };
        // normalizeState keeps only the pantry's own fields.
        const item = normalizeState({ pantry: [clone({ ...row, id, name })] }).pantry[0];
        state.pantry.splice(at(state.pantry, op.at), 0, item);
        return { status: 'done', item };
    },
    'meal.set'(state, op, ctx) {
        const { day, mealType } = op;
        if (!Dates.WEEKDAYS.includes(day) || !MEAL_TYPES.includes(mealType)) throw fail(400, 'Choose a day and a meal.');
        const slot = op.slot || '';
        if (typeof slot !== 'string' && (typeof slot !== 'object' || Array.isArray(slot))) throw fail(400, 'That meal can’t be saved.');
        if (slot && !isPlanned(slot)) throw fail(400, 'That meal has no name.');
        if (!state.meals[day] || typeof state.meals[day] !== 'object') state.meals[day] = { lunch: '', dinner: '' };
        const current = state.meals[day][mealType] || '';
        // Sent twice, or two people planned the same thing: nothing to argue about.
        // The same dish with another date is a change: tonight's dal, now next week's.
        const wanted = usableDate(slot.date, day, ctx.today);
        if (slotKey(current) === slotKey(slot) && (!wanted || wanted === current.date)) return { status: 'exists', slot: current };
        if (op.expect !== undefined && slotKey(current) !== slotKey(op.expect)) throw fail(409, 'That meal was just changed on another device.');
        state.meals[day][mealType] = slot ? withDate(slot, wanted || nextDate(day, ctx.today)) : '';
        return { status: 'done', slot: state.meals[day][mealType] };
    },
};

function createHouseholdApi({ stateFile, ticksFile, now = () => new Date(), sweepMs = SWEEP_MS }) {
    const today = () => Dates.homeDateKey(now());
    // Everything below is synchronous: no two requests can interleave.
    const read = () => normalizeState(readJson(stateFile));

    function apply(ops) {
        if (!Array.isArray(ops) || !ops.length || ops.length > MAX_OPS) throw fail(400, `Send between 1 and ${MAX_OPS} changes.`);
        const state = read(), ctx = { today: today(), nowIso: now().toISOString(), ticks: openTicks(ticksFile, now().getTime()) };
        refreshMeals(state, ctx.today);
        const results = ops.map(op => {
            if (!op || !Object.hasOwn(OPS, op.op)) throw fail(400, 'Unknown change.');
            return clone({ op: op.op, ...OPS[op.op](state, op, ctx) });
        });
        ctx.ticks.save();
        writeJson(stateFile, state);
        return { ok: true, results, state };
    }
    // What every screen shows. A day that has passed is never served.
    function view() { const state = read(); refreshMeals(state, today()); return state; }
    // Dates meals that have none, and clears finished days.
    function sweep() {
        try {
            const state = readJson(stateFile);
            if (refreshMeals(state, today())) writeJson(stateFile, state);
        } catch (e) { console.error(`Meal dates not refreshed: ${e.message}`); }
    }
    let timer = null;
    function start() { if (timer) return; sweep(); timer = setInterval(sweep, sweepMs); timer.unref?.(); }
    function stop() { clearInterval(timer); timer = null; }

    return { apply, view, sweep, start, stop, today };
}

module.exports = { createHouseholdApi, refreshMeals, slotKey, nextDate };
