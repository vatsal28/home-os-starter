/* How Meals, recipes, Pantry, Shopping and the to-do list look. Only looks and small
   motions live here. Each screen's own file still owns its data, its saves and its Undo. */
(() => {
'use strict';
const T = window.Tiles, D = window.DishPlate;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HH = window.Household;
const wide = () => window.matchMedia('(min-width: 561px)').matches, phone = () => !wide(); // by width alone, pinned or not
const name = t => window.displayName ? window.displayName(t) : String(t || '');
const icon = i => `<i class="fa-solid ${i}" aria-hidden="true"></i>`;

/* ---------- a finger on cards that scroll sideways ---------- */
// The day cards and the method's steps are never redrawn under a finger, or while they
// are still moving: new elements would stop the swipe dead. The last redraw asked for by
// each screen runs once everything is still. (A plain tap only waits for its own click.)
const SIDE = '.md-pager, .rp-cards';
const waiting = new Map();
let finger = null, down = 0, moved = -1e9, jumped = -1e9, stillTimer = 0;
const jump = () => { jumped = performance.now(); }; // our own instant scroll, not a finger's
const inHand = () => { if (finger && !(finger.isConnected && finger.getClientRects().length)) finger = null; return !!finger || performance.now() - moved < 160; };
document.addEventListener('touchstart', e => { const side = e.target.closest?.(SIDE); if (side) { finger = side; down = performance.now(); } }, { capture: true, passive: true });
for (const end of ['touchend', 'touchcancel']) document.addEventListener(end, e => { if (finger && !e.touches.length) { finger = null; moved = performance.now() - (moved >= down ? 0 : 120); } }, { capture: true, passive: true });
document.addEventListener('scroll', e => { if (e.target.matches?.(SIDE) && (finger || performance.now() - jumped > 80)) moved = performance.now(); }, { capture: true, passive: true });
function whenStill() {
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => { if (inHand()) { whenStill(); return; } const all = [...waiting.values()]; waiting.clear(); all.forEach(go => go()); }, 80);
}
// True when `redraw` has to wait. It is called later, once.
function hold(key, redraw) { if (!inHand()) { waiting.delete(key); return false; } waiting.set(key, redraw); whenStill(); return true; }

/* ---------- food ---------- */
// What a listed recipe is made of, without asking the server again.
const made = r => (Array.isArray(r?.ingredients) ? r.ingredients : []).map(i => typeof i === 'string' ? i : i?.name || i?.item || '').filter(Boolean);
const FOOD = { veg: 'Veg', egg: 'Egg', chicken: 'Chicken', fish: 'Fish', meat: 'Meat' };
const short = r => { const p = r?.pantry; return p && p.needed > 0 ? Math.max(0, p.needed - p.covered) : -1; };
const coverText = r => { const n = short(r); return n < 0 ? 'no ingredients saved' : n ? `missing ${n} of ${r.pantry.needed}` : 'all in the pantry'; };
const about = r => [FOOD[r.kind], r.totalTimeMinutes ? `${r.totalTimeMinutes} min` : ''].filter(Boolean).join(', ');
// A recipe as a picture. The whole tile opens it; planning and deleting are on its page.
// No badge means everything is at home, so one with no ingredients saved has to say so.
function recipeTile(r) {
  const p = T.plate(r.title, made(r)), n = short(r);
  return `<div class="recipe-card rt" data-recipe-id="${esc(r.id || '')}" style="--tone:${p.tone}"><button type="button" class="recipe-open" data-open-recipe="${esc(r.id)}" data-title="${esc(r.title)}" data-url="${esc(r.sourceUrl || '')}" aria-haspopup="dialog"><span class="rt-pic">${p.html}${n > 0 ? `<span class="rt-buy" aria-hidden="true">${icon('fa-basket-shopping')} ${n}</span>` : ''}</span><span class="recipe-card-title rt-name">${esc(name(r.title))}</span><span class="rt-sub">${esc([about(r), n < 0 ? 'not checked' : ''].filter(Boolean).join(', '))}</span><span class="hb-sr">, ${coverText(r)}</span></button></div>`;
}
// The same recipe as a row to choose from (the meal sheet).
function recipeChoice(r, held) {
  const p = T.plate(r.title, made(r)), n = short(r);
  return `<button type="button" class="ms-row is-plate" data-ms-recipe="${Number(r.id)}"${held}><span class="ms-pic" style="--tone:${p.tone}">${p.html}</span><span class="ms-name"><b>${esc(name(r.title))}</b><small class="hb-num">${esc(about(r))}${n > 0 ? `<span class="ms-buy" aria-hidden="true">${n} to buy</span>` : n < 0 ? '<span aria-hidden="true">, not checked</span>' : ''}<span class="hb-sr">, ${coverText(r)}</span></small></span></button>`;
}

/* ---------- Meals: one day at a time ---------- */
const WORD = [[/^eating out$/i, 'fa-utensils'], [/^take ?(away|out)$/i, 'fa-bag-shopping'], [/^leftovers?\b/i, 'fa-bowl-food'], [/^skipped$/i, 'fa-moon']];
const MODE = 'home-meals-list';
let list = (() => { try { return localStorage.getItem(MODE) === '1'; } catch { return false; } })();
let day = ''; // the date of the card that is showing
let buying = false; // the names of what to buy are showing
function setList(v) { list = v; try { localStorage.setItem(MODE, v ? '1' : '0'); } catch { /* private mode */ } }
const whenOf = r => r.offset === 0 ? 'Tonight' : r.label || r.day;
function dayCard(r, { spoken, dateLabel, board = false }) {
  const d = r.dinner, word = d.text && WORD.find(([re]) => re.test(d.text)), opens = d.recipeId && !d.otherDate;
  const names = d.recipeId ? T.names(d.recipeId) : [], p = d.text && !word ? T.plate(d.text, names) : null;
  const sub = [board && r.offset ? `${r.day} ${Number(r.date.slice(8))}` : whenOf(r), d.minutes ? `${d.minutes} min` : '', d.otherDate ? `for ${dateLabel(d.otherDate)}` : ''].filter(Boolean).join(', ');
  const title = d.text ? name(d.text) : 'Nothing planned', link = /^https?:\/\//i.test(d.sourceUrl || '') ? d.sourceUrl : '';
  const go = opens ? `data-open-recipe="${d.recipeId}" data-title="${esc(d.text)}" data-url="${esc(link)}"` : `data-wk="${r.day}"`;
  const others = ['breakfast', 'lunch'].filter(t => r[t].text).map(t => `<button type="button" class="md-other" data-wk="${r.day}" data-wk-type="${t}" aria-haspopup="dialog"><span>${t === 'lunch' ? 'Lunch' : 'Breakfast'}</span><b>${esc(name(r[t].text))}</b>${icon('fa-chevron-right')}</button>`).join('');
  return `<li class="md-day${d.text ? '' : ' is-empty'}${word ? ' is-word' : ''}" data-md="${r.date}"${p ? ` style="--tone:${p.tone}"` : ''}><div class="md-tile"><button type="button" class="md-main" ${go} aria-haspopup="dialog"><span class="md-title${title.length > 30 ? ' is-long' : ''}">${esc(title)}</span><span class="md-sub hb-num" aria-hidden="true">${esc(sub)}</span><span class="hb-sr">, ${esc(`${r.day} dinner${spoken(d) ? `, ${spoken(d)}` : ''}. ${opens ? 'Open the recipe' : d.text ? 'Change it' : 'Choose one'}`)}</span>${word ? `<i class="fa-solid ${word[1]} md-word" aria-hidden="true"></i>` : p ? p.html : `${D.empty()}<i class="fa-solid fa-plus md-plus" aria-hidden="true"></i>`}</button>${opens ? `<button type="button" class="md-change" data-wk="${r.day}" aria-haspopup="dialog" aria-label="Change ${r.day} dinner">${board ? icon('fa-pen') + '<span>Change</span>' : 'Change'}</button>` : ''}</div>${others}</li>`;
}
function week(rows, opts) {
  if (!rows.some(r => r.date === day)) day = rows[0].date;
  const strip = rows.map(r => `<button type="button" class="md-go" data-md-go="${r.date}" aria-pressed="${r.date === day}" aria-label="${r.offset < 2 ? `${r.label}, ` : ''}${opts.dateLabel(r.date)}${r.dinner.text ? '' : ', nothing planned'}"><span>${r.day[0]}</span><b class="hb-num">${Number(r.date.slice(8))}</b><i class="${r.dinner.text ? 'is-on' : ''}"></i></button>`).join('');
  return `<div class="md-strip" role="group" aria-label="Day">${strip}</div><ol class="md-pager" tabindex="-1">${rows.map(r => dayCard(r, opts)).join('')}</ol>${foot(opts.missing)}`;
}
// Wider screens show the whole week at once: tonight large, the other six beside it.
function board(rows, opts) { return `<ol class="md-board">${rows.map(r => dayCard(r, { ...opts, board: true })).join('')}</ol>${foot(opts.missing)}`; }
// What to buy: the number first, the names before anything is added. Whatever could not
// be checked is always said beside it, or the number would look complete when it isn't.
function foot({ note = '', names = [], not = '', add = '', done = false }) {
  if (!names.length) buying = false;
  const n = names.length, buy = n ? `<button type="button" class="md-pill" data-md-buy aria-expanded="${buying}" aria-controls="md-buy">${icon('fa-basket-shopping')} ${n} to buy</button>` : done ? `<span class="md-pill md-done">${icon('fa-check')} All on the list</span>` : '';
  const all = wide() ? '' : `<button type="button" class="md-pill is-quiet" data-md-list="${list ? '' : '1'}">${icon(list ? 'fa-clone' : 'fa-list')} ${list ? 'Day by day' : 'All week'}</button>`;
  return `<div class="md-foot">${buy}${all}</div>${n ? `<div class="md-names" id="md-buy"${buying ? '' : ' hidden'}><p>${esc(names.join(', '))}</p><button type="button" class="primary-button" data-wk-missing="${add}">Add to shopping</button></div>` : ''}${note || not ? `<p class="wk-note"${note ? ' role="status"' : ''}>${[note, not].filter(Boolean).join(' ')}</p>` : ''}`;
}
// On the way to a day that was asked for, the ones passed don't count.
let heading = '', headingTimer = 0;
const pagerOf = host => host.querySelector('.md-pager');
const cardOf = (host, date) => host.querySelector(`.md-day[data-md="${date}"]`);
function goTo(host, date, smooth) {
  const pager = pagerOf(host), card = cardOf(host, date); if (!pager || !card) return;
  day = date; heading = smooth ? date : ''; clearTimeout(headingTimer); headingTimer = setTimeout(() => { heading = ''; }, 900);
  if (!smooth || reduce.matches) jump();
  pager.scrollTo({ left: card.offsetLeft - pager.firstElementChild.offsetLeft, behavior: smooth && !reduce.matches ? 'smooth' : 'instant' });
  mark(host);
}
function mark(host) {
  host.querySelectorAll('.md-go').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mdGo === day)));
  // Only the day in view takes part in Tab and the screen reader; the strip leads to the rest.
  host.querySelectorAll('.md-day').forEach(li => li.toggleAttribute('inert', li.dataset.md !== day));
}
// After every redraw: the same day, and the strip follows a finger.
function settleWeek(host) {
  const pager = pagerOf(host); if (!pager) return;
  goTo(host, day, false);
  pager.addEventListener('pointerdown', () => { heading = ''; });
  // The next card peeks in. It can't be opened from there, but a tap brings it over.
  pager.addEventListener('click', e => { if (e.target !== pager) return; const x = e.clientX, to = [...pager.children].find(c => { const b = c.getBoundingClientRect(); return x >= b.left && x <= b.right; }); if (to) goTo(host, to.dataset.md, true); });
  let frame = 0;
  pager.addEventListener('scroll', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!pager.isConnected || !pager.offsetWidth) return;
      const at = pager.scrollLeft, first = pager.firstElementChild.offsetLeft, near = [...pager.children].reduce((a, b) => Math.abs(b.offsetLeft - first - at) < Math.abs(a.offsetLeft - first - at) ? b : a);
      // The last cards can't all reach the left edge.
      const end = at + pager.clientWidth >= pager.scrollWidth - 2 ? pager.lastElementChild : near;
      if (heading) { if (end.dataset.md === heading) heading = ''; return; }
      if (end.dataset.md !== day) { day = end.dataset.md; mark(host); }
    });
  }, { passive: true });
}
function weekClick(host, b, redraw) {
  if (b.dataset.mdGo) goTo(host, b.dataset.mdGo, true);
  else if ('mdList' in b.dataset) { setList(!!b.dataset.mdList); finger = null; moved = -1e9; redraw(); host.querySelector('[data-md-list]')?.focus({ preventScroll: true }); }
  else if ('mdBuy' in b.dataset) { buying = !buying; b.setAttribute('aria-expanded', String(buying)); host.querySelector('#md-buy').hidden = !buying; } else return false;
  return true;
}

/* ---------- moving between tabs ---------- */
const TABS = ['today', 'food', 'pantry', 'shopping'];
function enter(panel, from, to) {
  if (reduce.matches || !panel?.animate) return;
  const x = Math.sign(TABS.indexOf(to) - TABS.indexOf(from)) * 18;
  panel.animate([{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.32, .72, 0, 1)' });
}

/* ---------- Shopping: a ticked row fills, folds, and only then leaves ---------- */
// The tick is saved at once. Only the drawing waits, and any redraw asked for meanwhile
// runs when the row has gone.
let until = 0, redrawTimer = 0;
function tickAway(id, redraw) {
  if (reduce.matches) return;
  const row = [...document.querySelectorAll('#shopping-list-container .shopping-row[data-id]')].find(r => r.dataset.id === String(id));
  if (!row) return;
  row.classList.add('is-done'); row.style.pointerEvents = 'none';
  row.animate([{ height: `${row.offsetHeight}px`, opacity: 1 }, { height: `${row.offsetHeight}px`, opacity: 1, offset: .45 }, { height: '0px', minHeight: '0px', opacity: 0 }], { duration: 460, easing: 'cubic-bezier(.32, .72, 0, 1)', fill: 'forwards' });
  row.style.overflow = 'hidden'; row.style.minHeight = '0';
  until = performance.now() + 440;
  clearTimeout(redrawTimer); redrawTimer = setTimeout(redraw, 450);
}
const shoppingBusy = () => performance.now() < until;

/* ---------- Pantry: tap a row for what you can do with it ---------- */
let openItem = '';
// Wider screens: every group at once, in columns, so there is nothing to switch between.
function pantryGroups(groups, items, groupOf, row) {
  return groups.map(g => [g, items.filter(i => groupOf(i) === g.id)]).filter(([, l]) => l.length).map(([g, l]) => `<section class="pg" aria-label="${esc(g.label)}"><h2>${esc(g.label)} <span class="hb-num">${l.length}</span></h2>${l.map(i => row(i)).join('')}</section>`).join('');
}
function pantryRow(item, quantity, category) {
  const n = name(item.name), id = esc(item.id), shown = openItem === String(item.id);
  return `<div class="pantry-row pr" data-pantry="${id}"><div class="pt-clip"><span class="pt-under" aria-hidden="true">To shopping</span><div class="pt-face"><button type="button" class="pr-open" aria-expanded="${shown}"><span class="pantry-item-name">${esc(n)}</span>${quantity || category ? `<span class="pantry-item-meta hb-num">${esc([category, quantity].filter(Boolean).join(', '))}</span>` : ''}<span class="hb-sr">. Buy again, edit or remove</span></button></div></div>
    <div class="pt-acts"${shown ? '' : ' hidden'}><button type="button" onclick="markPantryToBuy('${id}')" aria-label="Move ${esc(n)} to the shopping list">${icon('fa-cart-shopping')} To shopping</button><button type="button" onclick="editPantryItemName('${id}')" aria-label="Edit ${esc(n)}">Edit</button><button type="button" class="is-danger" onclick="markPantryFinished('${id}')" aria-label="Remove ${esc(n)} from the pantry">Remove</button></div></div>`;
}
// In the last column the menu opens to the left, or it would leave the screen.
function placeActs() {
  const acts = wide() && document.querySelector('.pr .pt-acts:not([hidden])'); if (!acts) return;
  // The last row of a group opens upwards. Below it the menu could run into the next column,
  // or make the browser share out the columns again, and the whole list would jump.
  const pr = acts.closest('.pr'), last = pr.matches('.pg > .pr:last-child');
  acts.classList.remove('is-end'); acts.classList.toggle('is-up', last);
  acts.classList.toggle('is-end', acts.getBoundingClientRect().right > document.documentElement.clientWidth - 12);
  if (last) return;
  const box = acts.getBoundingClientRect(), nav = document.getElementById('bottom-nav')?.getBoundingClientRect(), floor = nav && nav.width > nav.height ? nav.top : window.innerHeight;
  acts.classList.toggle('is-up', acts.getClientRects().length > 1 || Math.abs(box.top - pr.getBoundingClientRect().bottom) > 60 || box.bottom > floor - 8);
}
function closeItem(focus) {
  const row = openItem && document.querySelector(`.pr[data-pantry="${CSS.escape(openItem)}"]`); openItem = ''; if (!row) return;
  row.querySelector('.pr-open').setAttribute('aria-expanded', 'false'); row.querySelector('.pt-acts').hidden = true; if (focus) row.querySelector('.pr-open').focus({ preventScroll: true });
}
// On a wide screen the choices lie over the list like a menu, and close like one.
document.addEventListener('keydown', e => { if (e.key === 'Escape' && openItem && wide() && !document.querySelector('dialog[open]')) closeItem(true); });
document.addEventListener('click', e => {
  const b = e.target.closest?.('.pr-open'); if (!b) { if (openItem && wide() && !e.target.closest?.('.pr')) closeItem(false); return; }
  const row = b.closest('.pr'), id = row.dataset.pantry; openItem = openItem === id ? '' : id;
  document.querySelectorAll('.pr').forEach(r => { const mine = r.dataset.pantry === openItem; r.querySelector('.pr-open').setAttribute('aria-expanded', String(mine)); r.querySelector('.pt-acts').hidden = !mine; });
  placeActs();
});

// Swiped left (tiles.js): the same as To shopping, one save after another so that the
// answers can't arrive in the wrong order. Until its answer the item is left out of every
// drawing, so search and the groups work meanwhile. It comes back if it didn't go.
let inLine = Promise.resolve(), foldUntil = 0;
const going = new Set(), leaving = id => going.has(String(id)), folding = () => performance.now() < foldUntil;
function swiped(row) {
  const id = row.dataset.pantry; if (openItem === id) openItem = '';
  going.add(id); row.classList.add('is-moving');
  const h = `${row.offsetHeight}px`; if (!reduce.matches) foldUntil = performance.now() + 460;
  if (!reduce.matches) row.animate([{ height: h }, { height: h, offset: .4 }, { height: '0px' }], { duration: 460, easing: 'cubic-bezier(.32, .72, 0, 1)', fill: 'forwards' });
  row.style.overflow = 'hidden';
  setTimeout(T.settle, 470);
  inLine = inLine.then(() => window.markPantryToBuy(id)).catch(() => {}).then(() => { going.delete(id); window.renderPantryTab(); });
  return inLine;
}

/* ---------- To do: the whole list, in the same rows as Today ---------- */
function choreRow(c, group, R, today, busy) {
  const done = group === 'done', repeat = R.repeatLabel(c.repeat), due = c.due ? R.dueLabel(c.due, today) : 'No date';
  const shown = group === 'late' ? due.replace(/^Overdue (since )?/, '') : group === 'later' ? due : '';
  const id = esc(c.id), who = c.owner === 'either' && HH.two ? `<span class="pt-who is-either" aria-hidden="true">${esc(HH.people.map(HH.initial).join(' '))}</span>` : T.who(c.owner);
  const tick = done ? `<button type="button" class="top3-tick is-done" data-top3-untick="${id}" aria-label="Reopen: ${esc(c.name)}">${icon('fa-rotate-left')}</button>` : `<button type="button" class="top3-tick" data-top3-tick="${id}" data-rev="${c.rev}" data-person="${esc(c.owner)}" aria-label="Done: ${esc(c.name)}"${busy(c.id) ? ' disabled' : ''}>${icon('fa-check')}</button>`;
  return `<li class="pt-row${group === 'late' ? ' is-late' : ''}"><div class="pt-clip"><div class="pt-face">${tick}<button type="button" class="pt-title" data-top3-edit="${id}"><span class="top3-title">${esc(c.name)}</span><span class="hb-sr">, ${esc([!HH.two ? '' : c.owner === 'either' ? 'Either of you' : HH.name(c.owner), done ? 'done' : due, repeat].filter(Boolean).join(', '))}. Edit</span></button>${shown ? `<span class="${group === 'late' ? 'pt-late' : 'pt-count'}" aria-hidden="true">${esc(shown)}</span>` : ''}${repeat && !done ? `<i class="fa-solid fa-rotate pt-repeat" aria-hidden="true"></i>` : ''}${who}</div></div></li>`;
}
function chores(items, R, today, busy) {
  const finished = c => c.repeat.kind === 'none' && c.completed, by = (a, b) => (a.due || '') < (b.due || '') ? -1 : (a.due || '') > (b.due || '') ? 1 : a.name.localeCompare(b.name);
  const open = items.filter(c => !finished(c)).sort(by), done = items.filter(finished);
  const groups = [['late', 'Late', open.filter(c => c.due && c.due < today)], ['today', 'Today', open.filter(c => c.due === today)], ['later', 'Later', open.filter(c => c.due > today)], ['any', 'No date', open.filter(c => !c.due)]];
  const rows = (g, l) => `<ul class="pt-rows">${l.map(c => choreRow(c, g, R, today, busy)).join('')}</ul>`;
  return `${groups.filter(([, , l]) => l.length).map(([g, label, l]) => `<section class="pc-group is-${g}"><h3>${label}</h3>${rows(g, l)}</section>`).join('') || '<p class="pt-clear">Nothing here yet</p>'}${done.length ? `<details class="top3-done"><summary>Done (${done.length})</summary>${rows('done', done)}</details>` : ''}`;
}

/* ---------- turning the phone, or a window made narrow ---------- */
for (const q of ['(max-width: 560px)', '(min-width: 901px)']) window.matchMedia(q).addEventListener('change', () => { if (window.HomeState?.get?.()?.meals) window.renderAll?.(); });

window.Rooms = { phone, wide, get list() { return phone() && list; }, recipeTile, recipeChoice, hold, jump, week, board, pantryGroups, foot, settleWeek, weekClick, enter, tickAway, shoppingBusy, pantryRow, placeActs, swiped, leaving, folding, chores, made };
})();
