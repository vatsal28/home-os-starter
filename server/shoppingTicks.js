'use strict';
/* Whose tick took an item off the shopping list.

   A phone without a signal keeps its ticks and Undos and sends them later. An Undo must
   never bring back something another person has bought meanwhile. So each tick carries a
   `tick` (this device and this item) and an `n` that only grows. The server remembers what each tick really took off the list, and an
   Undo gives back that and nothing else.

   Requests may arrive twice, late or in the wrong order. Only an `n` higher than the last
   one seen for the same `tick` counts, so a tick that arrives after its own Undo does
   nothing.

   Kept in shopping-ticks.json, never in the lists themselves. It may be deleted at any time
   (an Undo then finds nothing to give back). It is
   written before state.json, so a crash between the two can only leave a note about an
   item that is still on the list, which Undo handles. */
const { readJson, writeJson } = require('./files');
const KEEP_MS = 30 * 24 * 3600e3;
const MAX = 500;

function openTicks(file, nowMs) {
    let all = {}, changed = false;
    try { const v = readJson(file); if (v && v.v === 1 && v.ticks && typeof v.ticks === 'object') all = v.ticks; } catch { /* none yet, or unreadable: start again */ }
    const get = tick => Object.hasOwn(all, tick) ? all[tick] : null;
    const set = (tick, entry) => { all[tick] = { ...entry, at: nowMs }; changed = true; };
    return {
        // True when this is news. False for a repeat, or one overtaken by a later one.
        isNew: (tick, n) => !(get(tick) && n <= get(tick).n),
        same: (tick, n) => get(tick)?.n === n,
        took: tick => get(tick)?.item || null,
        note: (tick, n, item) => set(tick, { n, item }),
        // Someone put it back another way: no earlier tick may give it back again.
        settle(id) { for (const [tick, e] of Object.entries(all)) if (e.item && String(e.item.id) === String(id)) { all[tick] = { ...e, item: null }; changed = true; } },
        save() {
            if (!changed) return;
            const rows = Object.entries(all).filter(([, e]) => e && nowMs - e.at < KEEP_MS).sort((a, b) => b[1].at - a[1].at).slice(0, MAX);
            // The list matters more than the note: a tick still counts if this can't be written.
            try { writeJson(file, { v: 1, ticks: Object.fromEntries(rows) }); } catch (e) { console.error(`Shopping ticks not noted: ${e.message}`); }
        },
    };
}
module.exports = { openTicks };
