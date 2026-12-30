/* How Today looks: tiles and one short list instead of an explained page.
   The rule: silence means fine. A row speaks only when something is late, and a person is
   a letter in their colour. Everything left out for the eye is still in the names that a
   screen reader says.
   Drawing is asked for by the files that own the data: calendar.js (the next event),
   board.js (dinner, the circles, habits) and todo.js (to-dos). This file adds the
   look, the swipe and the motion. */
(() => {
'use strict';
const D = window.DishPlate;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HH = window.Household, nameOf = p => esc(HH.name(p));
const wide = () => window.matchMedia('(min-width: 561px)').matches;
// With one adult there is nobody to tell apart, so the letter goes.
const who = p => HH.two && HH.has(p) ? `<span class="pt-who is-${p}" aria-hidden="true">${esc(HH.initial(p))}</span>` : '';
const RING = 188.5; // 2 * pi * 30

/* ---------- plates ---------- */
// What a dish is made of, kept on the device so tonight's plate is there at once, with
// or without a signal. Only names; the recipe page has the rest.
const PLATES_KEY = 'home-plates';
let plates = (() => { try { const v = JSON.parse(localStorage.getItem(PLATES_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } })();
const asked = new Set();
let weekTimer = 0;
// Keeps the names a recipe has now. One with nothing saved is not remembered, so it gets
// its real plate as soon as someone fills it in.
function remember(id, recipe) {
  const now = recipe.list.map(i => i.name).slice(0, 20), had = plates[id];
  if (JSON.stringify(now) === JSON.stringify(had || [])) return;
  if (now.length) plates[id] = now; else delete plates[id];
  const keys = Object.keys(plates); if (keys.length > 40) delete plates[keys.find(k => k !== String(id))];
  try { localStorage.setItem(PLATES_KEY, JSON.stringify(plates)); } catch { /* private mode */ }
  window.HomeBoard?.redrawDinner?.();
  clearTimeout(weekTimer); weekTimer = setTimeout(() => window.HomeMeals?.draw?.({ load: false }), 120); // several answer together: the week is drawn once
}
window.addEventListener('home-recipe:loaded', e => remember(e.detail.id, e.detail.recipe));
// Drawn from what is remembered, and asked for once each visit in case it changed.
function ingredients(id) {
  if (!id) return [];
  if (!asked.has(id)) { asked.add(id); window.HomeRecipe?.fetch?.(id).then(r => { if (!r) asked.delete(id); }); }
  return Array.isArray(plates[id]) ? plates[id] : [];
}
// The same, or what a recipe list already said, so a plate is right before its page has loaded.
function names(id) { const known = ingredients(id); return known.length ? known : window.Rooms?.made(window.findRecipeById?.(id)) || []; }
function plate(title, names) { const l = D.look(title, names); return { html: D.svg(l), tone: `var(--tone-${l.tone})` }; }

/* ---------- tonight ---------- */
const WORDS = [[/^eating out$/i, 'fa-utensils'], [/^take ?(away|out)$/i, 'fa-bag-shopping'], [/^leftovers?\b/i, 'fa-bowl-food']];
// `t` is board.js tonight(): {text, mins, recipeId, url}, or null.
function dinnerTile({ loading, skipped, t, day }) {
  if (loading) return '<div class="pt-dinner is-wait" role="status"><span class="hb-sr">Loading dinner</span></div>';
  const open = ` data-pt-meal="${esc(day)}" aria-haspopup="dialog"`;
  if (!t) return `<button type="button" class="pt-dinner is-none"${open} aria-label="${skipped ? 'Dinner is skipped tonight' : 'No dinner planned tonight'}. Choose one"><span class="pt-dish">${skipped ? 'Skipped' : 'Dinner?'}</span>${D.empty()}<i class="fa-solid fa-plus" aria-hidden="true"></i></button>`;
  const name = window.displayName ? window.displayName(t.text) : t.text, long = name.length > 26 ? ' is-long' : '';
  const word = WORDS.find(([re]) => re.test(t.text));
  if (word) return `<button type="button" class="pt-dinner is-word"${open} aria-label="Tonight: ${esc(name)}. Change it"><span class="pt-dish${long}">${esc(name)}</span><i class="fa-solid ${word[1]}" aria-hidden="true"></i></button>`;
  const p = plate(t.text, ingredients(t.recipeId));
  const go = t.recipeId ? ` data-open-recipe="${t.recipeId}" data-title="${esc(t.text)}" data-url="${esc(t.url)}" aria-haspopup="dialog" aria-label="Tonight: ${esc(name)}${t.mins ? `, ${t.mins} minutes` : ''}. Open the recipe"` : `${open} aria-label="Tonight: ${esc(name)}. Change it"`;
  return `<button type="button" class="pt-dinner" style="--tone:${p.tone}"${go}><span class="pt-dish${long}">${esc(name)}</span>${p.html}</button>`;
}

/* ---------- pollen, beside the temperature ---------- */
// Silence means fine: nothing below Medium. The worst plant by name, and how many more.
const POLLEN = { Medium: 'medium', High: 'high', 'Very high': 'very high' };
function pollen(p) {
  const level = POLLEN[p?.indexText]; if (!level) return { html: '', said: '' };
  const kind = String(p.kind || ''), plants = kind.split(/, | and /).filter(Boolean), more = plants.length - 1;
  return { html: `<i class="fa-solid fa-seedling"></i><span><b>${esc(plants[0] || 'Pollen')}${more > 0 ? ` +${more}` : ''}</b><small>${level}</small></span>`, said: `. Pollen is ${level}${kind ? `: ${kind.toLowerCase()}` : ''}` };
}

/* ---------- water ---------- */
// `people`: [{person, name, ring, supp, walks}], each {key, pct, complete, label, disabled}
// or null. The circles are drawn once and then only moved, so a glass can be seen going in.
// A full circle stays: "taken" must not look like "not tracked".
function water(host, people) {
  const key = JSON.stringify(people.map(p => [p.person, p.name, !!p.ring, !!p.supp, !!p.walks]));
  if (host.dataset.key !== key) {
    host.dataset.key = key;
    const name = p => `<button type="button" class="pt-name is-${p.person}" data-hb="details" data-person="${p.person}" aria-haspopup="dialog"><span>${esc(p.name)}</span><span class="hb-sr">, details</span></button>`;
    const circle = '<svg viewBox="0 0 70 70" aria-hidden="true" focusable="false"><circle cx="35" cy="35" r="30"/><circle class="pt-fill" cx="35" cy="35" r="30"/></svg>';
    const ring = p => `<button type="button" class="pt-ring" data-hb="habit" data-person="${p.person}">${circle}<i class="fa-solid fa-droplet" aria-hidden="true"></i></button>`;
    const supp = p => `<button type="button" class="pt-supp" data-person="${p.person}">${circle}<i class="fa-solid fa-capsules" aria-hidden="true"></i><span class="pt-bang" aria-hidden="true">!</span></button>`;
    const walks = p => `<button type="button" class="pt-supp pt-walks" data-person="${p.person}">${circle}<i class="fa-solid fa-person-walking" aria-hidden="true"></i></button>`;
    const some = k => people.some(p => p[k]), label = [some('ring') && 'water', some('supp') && 'supplements', some('walks') && 'walks'].filter(Boolean).join(', ');
    host.setAttribute('aria-label', label ? label[0].toUpperCase() + label.slice(1) : 'Water');
    host.innerHTML = people.map(p => {
      const small = [p.ring && ring(p), p.supp && supp(p), p.walks && walks(p)].filter(Boolean);
      // One circle sits beside the name. Two or three sit under it.
      return `<div class="pt-person${small.length > 1 ? ' has-supp' : ''}${small.length > 2 ? ' has-three' : ''}">${small.length > 1 ? name(p) + small.join('') : (small[0] || `<span class="pt-ring is-off" aria-hidden="true">${who(p.person) || '<i class="fa-solid fa-user"></i>'}</span>`) + name(p)}</div>`;
    }).join('');
  }
  const set = (b, r, icon) => {
    if (!b) return;
    b.disabled = r.disabled; b.setAttribute('aria-label', r.label); b.classList.toggle('is-full', r.complete);
    b.querySelector('i').className = `fa-solid ${r.complete ? 'fa-check' : icon}`;
    const fill = b.querySelector('.pt-fill'); fill.style.strokeDashoffset = RING * (1 - Math.min(100, r.pct) / 100); fill.style.opacity = r.pct > 0 ? 1 : 0;
  };
  for (const p of people) {
    if (p.ring) { const b = host.querySelector(`.pt-ring[data-person="${p.person}"]`); b.dataset.key = p.ring.key; set(b, p.ring, 'fa-droplet'); }
    for (const [what, sel, icon] of [['supp', '.pt-supp:not(.pt-walks)', 'fa-capsules'], ['walks', '.pt-walks', 'fa-person-walking']]) {
      if (!p[what]) continue;
      const b = host.querySelector(`${sel}[data-person="${p.person}"]`); set(b, p[what], icon); b.classList.toggle('is-late', !!p[what].late);
      // Done: the same place now leads to the details, where it can still be undone.
      b.dataset.hb = p[what].complete ? 'details' : 'habit'; b.dataset.key = p[what].key;
      if (p[what].complete) b.setAttribute('aria-haspopup', 'dialog'); else b.removeAttribute('aria-haspopup');
    }
  }
}

/* ---------- to do: one list ---------- */
let open = ''; // the chore whose choices are showing
const RANK = { overdue: 0, today: 1, undated: 2 };
function choreRow(item, person, busy, split) {
  const late = item.status === 'overdue', id = esc(item.id), other = HH.other(person), shown = open === String(item.id);
  return `<li class="pt-row${late ? ' is-late' : ''}" data-pt-chore="${id}" data-rev="${item.rev}" data-person="${person}"><div class="pt-clip"><span class="pt-under" aria-hidden="true">Tomorrow</span>
    <div class="pt-face"><button type="button" class="top3-tick" data-top3-tick="${id}" data-rev="${item.rev}" data-person="${person}" aria-label="Done: ${esc(item.title)}"${busy ? ' disabled' : ''}><i class="fa-solid fa-check" aria-hidden="true"></i></button>
      <button type="button" class="pt-title" data-pt-toggle aria-expanded="${shown}"><span class="top3-title">${esc(item.title)}</span><span class="hb-sr">, ${esc(item.dueLabel)}${HH.two ? `, ${nameOf(person)}. Move or hand over` : '. Move or change'}</span></button>${late ? '<span class="pt-late" aria-hidden="true">late</span>' : ''}${split ? '' : who(person)}</div>
    <div class="pt-acts"${shown ? '' : ' hidden'}><button type="button" data-pt-act="tomorrow">Tomorrow</button>${HH.two ? `<button type="button" data-pt-act="${other}">Give to ${nameOf(other)}</button>` : ''}<button type="button" data-pt-act="edit" aria-label="Edit ${esc(item.title)}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button></div></div></li>`;
}
function habitRow(h, person, split) {
  return `<li class="pt-row" data-key="${esc(h.key)}"><div class="pt-clip"><div class="pt-face"><button type="button" class="top3-tick hb-habit-tick${h.amount ? ' is-amount' : ''}" data-hb="habit" data-person="${person}" data-key="${esc(h.key)}" style="--p:${h.pct}" aria-label="${esc(h.label)}"${h.disabled ? ' disabled' : ''}><i class="fa-solid ${h.amount ? 'fa-plus' : 'fa-check'}" aria-hidden="true"></i></button>
    <button type="button" class="pt-title" data-hb="details" data-person="${person}" data-key="${esc(h.key)}" aria-haspopup="dialog"><span class="top3-title">${esc(h.name)}</span><span class="hb-sr">, ${esc(h.progress || 'not done')}. Open ${nameOf(person)}'s details</span></button>${h.progress ? `<span class="pt-count" aria-hidden="true">${esc(h.progress)}</span>` : ''}${split ? '' : who(person)}</div></div></li>`;
}
// Late first, then today, then no date. Later ones are behind the number, which counts
// every open chore. Silence means fine, so nothing late or due is ever left out quietly:
// past MAX_ROWS, or when only the server's three each are known (`full` is false), the
// list ends by saying how many more there are.
const MAX_ROWS = 12;
const clear = people => people.some(p => window.HomeBoard?.supplementLeft?.(p))
  ? '<p class="pt-clear"><i class="fa-solid fa-capsules" aria-hidden="true"></i> Only the supplement left</p>'
  : '<p class="pt-clear"><i class="fa-solid fa-check" aria-hidden="true"></i> All done for today</p>';
// Wider screens have a column each, so the letters can go.
function columns(people, habits, busy, full) {
  let shown = false;
  const html = HH.people.filter(p => people[p]).map(p => {
    const due = people[p].items.filter(i => i.status in RANK).sort((a, b) => RANK[a.status] - RANK[b.status] || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0)), chores = due.slice(0, MAX_ROWS), unseen = full ? due.length - chores.length : people[p].open - chores.length;
    if (chores.some(c => String(c.id) === open)) shown = true;
    const rows = [...chores.map(c => choreRow(c, p, busy(c.id), true)), ...habits(p).map(h => habitRow(h, p, true))];
    const more = unseen > 0 ? `<button type="button" class="pt-more${full ? ' is-late' : ''}">${unseen} more ${full ? 'late or due' : `to-do${unseen === 1 ? '' : 's'}`}<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>` : '';
    return `<section class="top3-person pt-list" data-person="${p}" aria-label="${nameOf(p)}, to do today"><h3><button type="button" class="pt-col-name" data-hb="details" data-person="${p}" aria-haspopup="dialog">${who(p)}<span>${nameOf(p)}</span><span class="hb-sr">, details</span></button></h3>${rows.length ? `<ol class="pt-rows top3-chores-today">${rows.join('')}</ol>` : more ? '' : clear([p])}${more}</section>`;
  }).join('');
  if (!shown) open = '';
  return `<div class="pt-cols">${html}</div>`;
}
function list(people, habits, busy, full) {
  if (wide() && HH.two) return columns(people, habits, busy, full);
  const own = window.HomeBoard?.ownPerson?.(), order = HH.people.filter(p => people[p]).sort((a, b) => (b === own) - (a === own));
  const due = order.flatMap(p => people[p].items.map(i => ({ i, p }))).filter(x => x.i.status in RANK).sort((a, b) => RANK[a.i.status] - RANK[b.i.status] || (a.i.due < b.i.due ? -1 : a.i.due > b.i.due ? 1 : 0));
  const chores = due.slice(0, MAX_ROWS), unseen = full ? due.length - chores.length : order.reduce((n, p) => n + people[p].open, 0) - chores.length;
  if (!chores.some(c => String(c.i.id) === open)) open = '';
  const rows = [...chores.map(c => choreRow(c.i, c.p, busy(c.i.id))), ...order.flatMap(p => habits(p).map(h => habitRow(h, p)))];
  const more = unseen > 0 ? `<button type="button" class="pt-more${full ? ' is-late' : ''}">${unseen} more ${full ? 'late or due' : `to-do${unseen === 1 ? '' : 's'}`}<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>` : '';
  return `<section class="top3-person pt-list" aria-label="To do today">${rows.length ? `<ol class="pt-rows top3-chores-today">${rows.join('')}</ol>` : more ? '' : clear(order)}${more}</section>`;
}

/* ---------- motion ---------- */
const wait = ms => new Promise(r => setTimeout(r, reduce.matches ? 0 : ms));
// A finished row fills its circle, then folds away. Resolves when it is safe to redraw.
async function leaving(el, { fold = true } = {}) {
  const row = el?.closest?.('.pt-row');
  if (!row || reduce.matches) return;
  row.classList.add('is-done');
  await wait(260);
  if (fold) { row.classList.add('is-gone'); await wait(300); }
}
function pop(el) { if (!el || reduce.matches) return; el.classList.remove('is-pop'); void el.offsetWidth; el.classList.add('is-pop'); }

/* ---------- moving a chore ---------- */
function act(row, what) {
  const id = row.dataset.ptChore, rev = Number(row.dataset.rev), title = row.querySelector('.top3-title').textContent;
  open = '';
  if (what === 'edit') { window.HomeTop3.openEdit(id); return; }
  if (what === 'tomorrow') window.HomeTop3.move(id, rev, title, row); else window.HomeTop3.assign(id, rev, what, HH.name(what), title);
}
function toggle(row) {
  const id = row.dataset.ptChore, show = open !== id;
  document.querySelectorAll('.pt-row[data-pt-chore]').forEach(r => { const mine = r === row && show; r.querySelector('.pt-acts').hidden = !mine; r.querySelector('[data-pt-toggle]').setAttribute('aria-expanded', String(mine)); });
  open = show ? id : '';
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('button'); if (!b || b.disabled) return;
  if (b.dataset.ptMeal) { b.focus({ preventScroll: true }); window.HomeMeals?.open(b.dataset.ptMeal, 'dinner'); return; }
  if (b.matches('.pt-ring, .pt-supp:not(.is-full)')) pop(b);
  const row = b.closest('.pt-row[data-pt-chore]'); if (!row) return;
  if (b.dataset.ptAct) act(row, b.dataset.ptAct); else if ('ptToggle' in b.dataset) toggle(row);
});
// Swipe left for tomorrow, or in the Pantry for To shopping. The row follows the finger from where it was touched, needs
// a real pull (a third of its width, or a quick flick), and springs back otherwise. The
// same choice is always one tap away on the row, so nothing depends on finding this.
let drag = null, swallow = false;
// The list is never redrawn under a finger or while a move is being saved: that would
// replace the row being pulled. The last redraw asked for runs once everything is still.
let saving = 0, laterTimer = 0; const later = new Map(); // one redraw for each list that asked
// Pantry only waits for a finger and for a row that is folding, never for the save:
// it draws without the rows on their way out (rooms.js).
const still = list => !drag && !(list === 'pantry' ? window.Rooms?.folding() : saving);
function hold(redraw, list = 'chores') { if (still(list)) { later.delete(list); return false; } later.set(list, redraw); return true; }
function settle() {
  clearTimeout(laterTimer);
  // A moment's grace: the click that ends a tap must still find its button.
  laterTimer = setTimeout(() => { for (const [list, go] of [...later]) if (still(list)) { later.delete(list); go(); } }, 60);
}
function busyWith(promise) { saving++; return promise.finally(() => { saving--; settle(); }); }
document.addEventListener('pointerdown', e => {
  if (!e.isPrimary && drag) return; // a second finger doesn't let go for the first
  // A mouse has buttons to press; dragging with it selects text.
  const face = e.isPrimary && e.button === 0 && e.pointerType !== 'mouse' ? e.target.closest?.('.pt-row[data-pt-chore] .pt-face, .pr .pt-face') : null;
  drag = face ? { face, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, at: performance.now(), live: false } : null;
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.live) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; settle(); return; } // scrolling
    if (dx > -10) return;
    drag.live = true; drag.x -= 10;
    drag.face.closest('.pt-row, .pr').classList.add('is-dragging');
    try { drag.face.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  }
  drag.dx = Math.min(0, e.clientX - drag.x);
  drag.face.style.transform = `translateX(${drag.dx}px)`;
});
function drop(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const { face, dx, at, live } = drag; drag = null; settle();
  if (!live) return;
  swallow = true; setTimeout(() => { swallow = false; }, 80); // the click that ends a drag
  const row = face.closest('.pt-row, .pr'), speed = dx / Math.max(1, performance.now() - at);
  row.classList.remove('is-dragging');
  const w = face.isConnected ? face.offsetWidth : 0; // 0: the screen changed under the finger, so nothing was meant
  if (!cancelled && w && (dx < -w / 3 || (speed < -.5 && dx < -40))) { face.style.transform = 'translateX(-104%)'; if (row.dataset.pantry) window.Rooms.swiped(row); else act(row, 'tomorrow'); } else face.style.transform = '';
}
document.addEventListener('pointerup', e => drop(e, false));
document.addEventListener('pointercancel', e => drop(e, true));
document.addEventListener('click', e => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);

window.Tiles = { who, names, plate, dinnerTile, pollen, water, list, leaving, hold, settle, busyWith };
})();
