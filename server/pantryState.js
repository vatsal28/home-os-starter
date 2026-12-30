'use strict';
// The lists as they are saved: shopping, pantry, the meal plan and to-dos in state.json.
function normalizeName(name) { return String(name || '').trim().replace(/\s+/g, ' '); }
function pantryKey(name) { return normalizeName(name).toLowerCase(); }

// Ticks find items by id. A row that has no usable one gets one here: always the same for
// the same list, or every read would look like a change.
function withUsableIds(items, prefix) {
  const good = id => Number.isSafeInteger(id) || (typeof id === 'string' && id !== '' && id.length <= 120);
  const taken = new Set(items.filter(item => good(item.id)).map(item => String(item.id)));
  return items.map(item => {
    if (good(item.id)) return item;
    const base = `${prefix}-${pantryKey(item.name).slice(0, 80)}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return { ...item, id };
  });
}

function emptyState() { return { meals: {}, shopping: [], pantry: [], chores: [] }; }

function normalizeState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const rows = v => (Array.isArray(v) ? v : []).filter(item => item && item.name);
  return {
    ...s,
    meals: s.meals && typeof s.meals === 'object' && !Array.isArray(s.meals) ? s.meals : {},
    // What still has to be bought, not a history: a ticked row is gone.
    shopping: withUsableIds(rows(s.shopping).filter(item => !item.checked), 'item'),
    pantry: withUsableIds(rows(s.pantry), 'pantry').map(item => ({
      id: item.id, name: normalizeName(item.name), quantity: String(item.quantity || ''), categoryOverride: String(item.categoryOverride || ''),
      createdAt: item.createdAt || '', updatedAt: item.updatedAt || item.createdAt || '',
    })),
    chores: Array.isArray(s.chores) ? s.chores : [],
  };
}
module.exports = { normalizeName, pantryKey, normalizeState, emptyState };
