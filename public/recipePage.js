/* The page of one recipe: what's in it, what's at home, and how to make it. Opens over
   anything: a recipe, tonight's dinner, the plan or the meal sheet. Planning uses the plan
   sheet, shopping the same one-tap add with Undo as everywhere, and changing it opens
   recipeEdit.js. GET /api/recipes/:id says why each ingredient counts as at home. */
(() => {
'use strict';
const P = window.HomeMealPlan, R = window.BoardRules;
const clock = window.HomeClock || { now: () => new Date() };
const esc = s => window.escapeHtml(s);
const $ = sel => page.querySelector(sel);
const store = () => window.HomeState?.get?.() || {};
const plain = n => window.pantryItemKey(n);
const link = url => /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
const cache = new Map(); // id -> the last answer, so a reopened recipe shows at once
let page = null, at = null, ask = 0, pantrySig = '';
let pane = '', step = 0, moving = null; // phones: which half, which step, the plate on its way
const phone = () => window.Rooms.phone();
// The dish's plate travels here from the tile that was tapped. The name under it is for the
// eye: the window has its own title for screen readers.
const heroHtml = r => { const p = window.Tiles.plate(r.title, r.list.map(i => i.name)); return `<div class="rp-hero" style="--tone:${p.tone}">${p.html}</div><p class="rp-title" aria-hidden="true">${esc(window.displayName(r.title))}</p>`; };
async function travel(from, to, change) {
  const a = from(), still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!a || still || !document.startViewTransition) { change(); return; }
  const root = document.documentElement; let b = null;
  a.style.viewTransitionName = 'plate'; root.classList.add('plate-moving');
  try {
    const t = document.startViewTransition(() => { a.style.viewTransitionName = ''; change(); b = to(); if (b) b.style.viewTransitionName = 'plate'; });
    t.ready.catch(() => {}); await t.updateCallbackDone; await t.finished.catch(() => {});
  } finally { a.style.viewTransitionName = ''; if (b) b.style.viewTransitionName = ''; root.classList.remove('plate-moving'); }
}

const pantryNames = () => JSON.stringify((store().pantry || []).map(i => i.name));
const onList = name => (store().shopping || []).some(i => plain(i.name) === plain(name));

function ensure() {
  if (page) return page;
  page = document.createElement('dialog');
  page.id = 'recipe-page';
  page.className = 'routine-sheet recipe-page';
  page.dataset.holdMinutes = '30'; // quiet.js: hands are busy, so the kitchen screen waits longer
  page.setAttribute('aria-labelledby', 'recipe-page-title');
  page.innerHTML = `<div class="routine-sheet-inner"><div class="routine-sheet-head"><div class="routine-sheet-titles"><p class="today-eyebrow" id="recipe-page-kind"></p><h2 id="recipe-page-title"></h2></div>
      <button type="button" class="routine-sheet-close" data-rp="close" aria-label="Close recipe"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
    <div class="routine-sheet-body" tabindex="-1"></div><div class="rp-foot"></div></div>`;
  page.addEventListener('cancel', e => { e.preventDefault(); close(); });
  page.addEventListener('click', onClick);
  page.addEventListener('pointerdown', () => { heading = -1; });
  page.addEventListener('scroll', onCards, { capture: true, passive: true });
  return page;
}

/* ---------- what it says ---------- */
// "Tonight's dinner", or the days it is planned for this week.
function planned(id) {
  const when = [];
  for (const r of P.weekRows(store().meals || {}, R.homeDay(clock.now()))) for (const t of P.MEAL_TYPES) if (r[t].recipeId === id && !r[t].otherDate) when.push(r.offset === 0 ? (t === 'dinner' ? 'tonight' : `today’s ${t}`) : r.offset === 1 ? `tomorrow’s ${t}` : `${r.day} ${t}`);
  return when.length ? `Planned for ${when.length < 2 ? when[0] : `${when.slice(0, -1).join(', ')} and ${when.at(-1)}`}` : '';
}
const originalHtml = url => `<a class="soft-button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open the original</a>`;
// What still has to be bought, each thing once: a recipe can list green chillies twice.
function toBuy(r) {
  const seen = new Set();
  return r.list.filter(i => i.have === 'no' && !onList(i.buy) && !seen.has(plain(i.buy)) && seen.add(plain(i.buy))).map(i => i.buy);
}
/* ---------- what to buy, then plain lists; on phones one step at a time ---------- */
function rowHtml(i) {
  const listed = i.have === 'no' && onList(i.buy), from = i.have === 'pantry' && i.from ? `you have: ${window.displayName(i.from)}` : '';
  const said = i.have === 'no' ? (listed ? 'on the list' : 'to buy') : '';
  return `<li class="rp-ing is-${i.have}${listed ? ' is-listed' : ''}"><span class="rp-ing-text"><b>${esc(window.displayName(i.name))}</b>${i.notes || from ? `<small>${esc([i.notes, from].filter(Boolean).join(', '))}</small>` : ''}<span class="hb-sr">${i.have === 'pantry' && !from ? ', in the pantry' : ''}</span></span>${said ? `<span class="rp-said">${said}</span>` : ''}${i.amount ? `<span class="rp-amount hb-num">${esc(i.amount)}</span>` : ''}</li>`;
}
// Wider screens: the dish and what goes in on the left, every step on the right. No halves
// to switch between: someone at the counter can see both.
function wideBody(r) {
  const p = parts(r);
  if (!r.list.length && !r.steps.length) return `<div class="rp-two is-bare"><div>${heroHtml(r)}${p.head}${p.nothing}</div></div>`;
  const how = r.steps.length ? `<ol class="rp-steps">${r.steps.map(s => `<li><span>${esc(s)}</span></li>`).join('')}</ol>` : p.none('The method wasn’t saved.');
  return `<div class="rp-two"><div>${heroHtml(r)}${p.head}<section aria-label="Ingredients">${p.ing}${p.food}${p.bin}</section></div><section class="rp-how" aria-labelledby="rp-h-how"><h3 id="rp-h-how" tabindex="-1">Method</h3>${how}</section></div>`;
}
function phoneBody(r) {
  const p = parts(r);
  if (!r.list.length && !r.steps.length) return `${p.head}${p.nothing}`;
  const how = r.steps.length ? `<ol class="rp-cards" tabindex="-1">${r.steps.map((s, n) => `<li class="${s.length > 170 ? 'is-long' : ''}"><b class="hb-num" aria-hidden="true">${n + 1}</b><p>${esc(s)}</p></li>`).join('')}</ol>` : p.none('The method wasn’t saved.');
  const now = half(r), side = (k, label) => `<button type="button" data-rp-pane="${k}" aria-pressed="${now === k}">${label}</button>`;
  return `${p.head}<div class="meals-view rp-seg" role="group" aria-label="Show">${side('ing', 'Ingredients')}${side('how', 'Method')}</div><section aria-label="Ingredients"${now === 'ing' ? '' : ' hidden'}>${p.ing}${p.food}${p.bin}</section><section aria-label="Method"${now === 'how' ? '' : ' hidden'}>${how}</section>`;
}
function parts(r) {
  const url = link(r.sourceUrl), original = url ? originalHtml(url) : '', plan = planned(r.id);
  const facts = [r.totalTimeMinutes ? `<span><i class="fa-regular fa-clock" aria-hidden="true"></i> ${r.totalTimeMinutes} min</span>` : '', r.yields.text ? `<span><i class="fa-solid fa-user-group" aria-hidden="true"></i> ${esc(r.yields.text)}</span>` : ''].filter(Boolean).join('');
  const head = `${facts ? `<div class="rp-facts hb-num">${facts}</div>` : ''}${plan ? `<p class="rp-plan">${esc(plan)}</p>` : ''}`;
  const none = text => `<div class="rp-none"><p>${text}</p><button type="button" class="soft-button" data-rp="edit">Fill it in</button>${original}</div>`;
  const bin = '<div class="rp-tools"><button type="button" class="soft-button" data-rp="edit"><i class="fa-solid fa-pen" aria-hidden="true"></i> Edit recipe</button><button type="button" class="rp-delete" data-rp="delete">Delete recipe</button></div>';
  const nothing = `${none('<b>Only the name is saved so far.</b>')}${bin}`;
  const buy = toBuy(r), usual = r.list.filter(i => i.have === 'staple'), rest = r.list.filter(i => i.have !== 'staple');
  const chips = buy.length ? `<div class="rp-chips" role="group" aria-label="To buy">${buy.map(b => `<button type="button" class="rp-chip" data-rp-buy="${esc(b)}" aria-label="Add ${esc(b)} to shopping"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${esc(window.displayName(b))}</button>`).join('')}${buy.length > 1 ? `<button type="button" class="rp-chip is-all" data-rp="all" aria-label="Add all ${buy.length} to shopping">Add all ${buy.length}</button>` : ''}</div>` : '';
  const food = !r.yields.known ? '' : [r.proteinGPerServing ? `${Math.round(r.proteinGPerServing)} g protein` : '', r.caloriesPerServing ? `${Math.round(r.caloriesPerServing)} kcal` : ''].filter(Boolean).join(', ');
  const ing = r.list.length ? `${chips}<ul class="rp-list">${rest.map(rowHtml).join('')}</ul>${usual.length ? `<h4>Usually at home</h4><ul class="rp-list is-usual">${usual.map(rowHtml).join('')}</ul>` : ''}` : none('No ingredients saved.');
  return { head, none, bin, nothing, ing, food: food ? `<p class="rp-food hb-num">${food} a serving</p>` : '' };
}
// Where you were in a dish, for the rest of the evening. Android's Back starts at the same
// edge as a swipe to the next step, so a page can close by accident in the middle of cooking.
const PLACE = 'home-recipe-place', KEEP_MS = 6 * 3600e3;
function places() { try { const v = JSON.parse(localStorage.getItem(PLACE) || '{}'), now = Date.now(); return Object.fromEntries(Object.entries(v || {}).filter(([, p]) => p && now - p.at >= 0 && now - p.at < KEEP_MS)); } catch { return {}; } }
function keepPlace() { if (!phone() || !at?.recipe) return; try { localStorage.setItem(PLACE, JSON.stringify({ ...places(), [at.id]: { pane, step, at: Date.now() } })); } catch { /* private mode */ } }
// Ingredients first, unless the method is all there is.
const half = r => pane || (r.list.length || !r.steps.length ? 'ing' : 'how');
const steps = () => at?.recipe?.steps?.length || 0;
const cooking = () => phone() && steps() > 0 && half(at.recipe) === 'how';
function footHtml(r, original) {
  if (cooking()) return `<button type="button" class="soft-button" data-rp="prev" aria-label="Previous step" aria-disabled="${step === 0}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><span class="rp-count hb-num" role="status">${step + 1} of ${steps()}</span>${step < steps() - 1 || steps() < 2 ? `<button type="button" class="${steps() < 2 ? 'soft-button' : 'primary-button'}" data-rp="next" aria-disabled="${steps() < 2}">Next</button>` : '<button type="button" class="soft-button" data-rp="first">Start over</button>'}`;
  return `<button type="button" class="primary-button" data-rp="plan"><i class="fa-solid fa-calendar-plus" aria-hidden="true"></i> Plan</button>${r.list.length || r.steps.length ? original : ''}`;
}
// On the way to a step that was asked for, the ones passed don't count.
let heading = -1, headingTimer = 0;
function toStep(n, smooth) {
  const cards = page.querySelector('.rp-cards'), li = cards?.children[n]; if (!li) return;
  step = n; heading = smooth ? n : -1; clearTimeout(headingTimer); headingTimer = setTimeout(() => { heading = -1; }, 900);
  if (!smooth) window.Rooms.jump();
  cards.scrollTo({ left: li.offsetLeft - cards.firstElementChild.offsetLeft, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  drawFoot();
}
// The step in view follows a finger too. One listener, on the way down: cards are redrawn.
function onCards(e) {
  const c = e.target; if (!c.classList?.contains('rp-cards') || !c.offsetWidth || !steps()) return;
  const first = c.firstElementChild.offsetLeft, end = c.scrollLeft + c.clientWidth >= c.scrollWidth - 2;
  const near = end ? c.children.length - 1 : [...c.children].reduce((a, li, n) => Math.abs(li.offsetLeft - first - c.scrollLeft) < Math.abs(c.children[a].offsetLeft - first - c.scrollLeft) ? n : a, 0);
  if (heading >= 0) { if (near === heading) heading = -1; return; }
  if (near !== step) { step = near; keepPlace(); drawFoot(); }
}
function put(el, html) {
  if (el.dataset.was === html) return false;
  const a = document.activeElement, had = el.contains(a), key = had && a.dataset.rpBuy;
  const at = [...el.querySelectorAll('.rp-two > *')].map(x => x.scrollTop); // each side scrolls by itself
  el.innerHTML = html; el.dataset.was = html;
  el.querySelectorAll('.rp-two > *').forEach((x, i) => { x.scrollTop = at[i] || 0; });
  // A button that did its job is gone: go on to the next one, or the text.
  if (had && !el.contains(document.activeElement)) ([...el.querySelectorAll('[data-rp-buy]')].find(b => b.dataset.rpBuy === key) || el.querySelector('[data-rp-buy], [data-rp="all"]') || $('.routine-sheet-body')).focus({ preventScroll: true });
  return true;
}
function drawFoot() { const r = at?.recipe, url = r && link(r.sourceUrl); put($('.rp-foot'), r ? footHtml(r, url ? originalHtml(url) : '') : ''); }
function draw() {
  if (!page?.open) return;
  const r = at.recipe, title = r ? r.title : at.title, label = r ? r.kind : '';
  $('#recipe-page-title').textContent = window.displayName(title || 'Recipe');
  $('#recipe-page-kind').textContent = ['veg', 'egg', 'chicken', 'fish', 'meat'].includes(label) ? label : 'Recipe';
  const url = link(r ? r.sourceUrl : at.sourceUrl), original = url ? originalHtml(url) : '';
  const body = r ? (phone() ? heroHtml(r) + phoneBody(r) : wideBody(r))
    : at.state === 'gone' ? `<div class="rp-none" role="status"><p><b>This recipe was deleted.</b> The plan still has its name.</p>${original}</div>`
    : at.state === 'error' ? `<div class="rp-none" role="alert"><p>Couldn’t load this recipe.</p><button type="button" class="soft-button" data-rp="again">Try again</button>${original}</div>`
    : `${title ? heroHtml({ title, list: (window.Tiles?.names(at.id) || []).map(name => ({ name })) }) : ''}<p class="meta-copy" role="status">Loading the recipe…</p>`;
  page.classList.toggle('has-hero', body.includes('<div class="rp-hero"'));
  const cards = put($('.routine-sheet-body'), body);
  if (cooking() && cards) toStep(Math.min(step, steps() - 1), false);
  drawFoot(); // the empty page has its own link
}

// News from elsewhere: never under a finger that is on its way to the next step.
function redraw() { if (!page?.open || window.Rooms?.hold('recipe', redraw)) return; draw(); }

/* ---------- loading ---------- */
async function load() {
  const mine = ++ask, id = at.id;
  pantrySig = pantryNames();
  let state = 'error', recipe = null;
  try {
    const res = await fetch(`/api/recipes/${id}`);
    if (res.status === 404) state = 'gone';
    else if (res.ok) { recipe = (await res.json()).recipe; state = 'ready'; }
  } catch { /* no answer: state stays 'error' */ }
  await moving; // the plate lands before anything under it is drawn again
  if (mine !== ask || at?.id !== id) return;
  if (recipe) keep(id, recipe); else if (state === 'gone') cache.delete(id);
  // A failed refresh keeps the copy that is already showing.
  if (state === 'error' && at.recipe) return;
  at = { ...at, state, recipe };
  redraw();
}

/* ---------- open and close ---------- */
function open(id, hint = {}) {
  id = Number(id);
  if (!Number.isInteger(id) || id <= 0 || ensure().open) return;
  const known = window.findRecipeById(id) || {};
  at = { id, title: hint.title || known.title || '', sourceUrl: hint.sourceUrl || known.sourceUrl || '', state: 'loading', recipe: cache.get(id) || null, opener: document.activeElement };
  document.body.append(page); // last, so a message lands in this window and not one under it
  // The plate travels when the page can show it straight away: the name is enough.
  const plate = (at.recipe || at.title) && at.opener?.querySelector?.('.dish-plate');
  const was = phone() ? places()[id] : null;
  pane = was && ['ing', 'how'].includes(was.pane) ? was.pane : ''; step = was && Number.isInteger(was.step) && was.step > 0 ? was.step : 0;
  page.classList.toggle('is-from-plate', !!plate);
  moving = travel(() => plate, () => page.querySelector('.rp-hero .dish-plate'), () => {
    page.showModal(); draw();
    if (cooking()) toStep(Math.min(step, steps() - 1), false); // a closed page forgets how far it was scrolled
    $('.routine-sheet-body').scrollTop = 0;
    $('[data-rp="close"]').focus();
    load();
  });
}
// `still`: something else opens straight after, so the plate has no time to travel.
function close({ focus = true, still = false } = {}) {
  if (!page?.open) return;
  ask++;
  const { id, opener } = at;
  const plate = focus && !still && page.classList.contains('is-from-plate') && $('.routine-sheet-body').scrollTop < 120 && page.querySelector('.rp-hero .dish-plate');
  travel(() => plate, () => cameFrom(id, opener)?.querySelector('.dish-plate'), () => shut(id, opener, focus));
}
// What opened it, found again when the card was redrawn meanwhile.
function cameFrom(id, opener) {
  const shown = e => e && e.isConnected && e.getClientRects().length && !e.closest('[inert]');
  return shown(opener) && opener !== document.body ? opener : [...document.querySelectorAll(`[data-open-recipe="${id}"]`)].find(shown);
}
function shut(id, opener, focus) {
  if (!page.open) return;
  page.close();
  if (!focus) return;
  const target = cameFrom(id, opener) || document.querySelector('dialog[open] .routine-sheet-close') || document.getElementById('app-header-title');
  target?.focus({ preventScroll: true });
}
const add = names => window.addPantryMissingToShopping(encodeURIComponent(JSON.stringify(names)));
async function onClick(e) {
  if (window.HomeIdle?.guardActive?.()) return;
  if (e.target === page) { close(); return; }
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.rp === 'close') close();
  else if (b.dataset.rp === 'again') { at.state = 'loading'; draw(); load(); }
  else if (b.dataset.rp === 'first') { toStep(0, false); keepPlace(); page.querySelector('[data-rp="next"]')?.focus({ preventScroll: true }); }
  else if (b.dataset.rpPane) { pane = b.dataset.rpPane; keepPlace(); draw(); if (cooking()) toStep(step, false); page.querySelector(`[data-rp-pane="${pane}"]`).focus({ preventScroll: true }); }
  else if (b.dataset.rp === 'prev' || b.dataset.rp === 'next') { const n = step + (b.dataset.rp === 'next' ? 1 : -1); if (n >= 0 && n < steps()) { toStep(n, true); keepPlace(); (page.querySelector(`[data-rp="${b.dataset.rp}"]`) || page.querySelector('[data-rp="first"]'))?.focus({ preventScroll: true }); } }
  else if (b.dataset.rp === 'delete') { const { id } = at, plan = planned(id); close({ still: true }); window.HomeMeals?.close(); window.openRecipeDeletePopup(id, plan); }
  else if (b.dataset.rp === 'edit') { const r = at.recipe; window.RecipeEdit.open(r, saved => { if (at && at.id === saved.id) { keep(saved.id, saved); at = { ...at, title: saved.title, sourceUrl: saved.sourceUrl, recipe: saved }; draw(); } }); }
  else if (b.dataset.rp === 'plan') { const { id } = at; close({ still: true }); window.HomeMeals?.close(); window.openPlanSheet(id); }
  else if (b.dataset.rpBuy || b.dataset.rp === 'all') {
    b.disabled = true;
    await add(b.dataset.rpBuy ? [b.dataset.rpBuy] : toBuy(at.recipe));
    if (b.isConnected) b.disabled = false;
    draw();
    // The button that was pressed is gone or was disabled: carry on from the next one.
    if (page.open && !page.contains(document.activeElement)) (page.querySelector('[data-rp-buy]') || $('.routine-sheet-body')).focus({ preventScroll: true });
  }
}
window.addEventListener('home-state:changed', () => { if (!page?.open) return; redraw(); if (at.recipe && pantrySig !== pantryNames()) load(); });
window.addEventListener('home-idle:change', e => { if (e.detail?.mode === 'day' || e.detail?.mode === 'night') close({ focus: false }); });
// Any [data-open-recipe] on any screen opens its recipe.
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-open-recipe]');
  if (b && !window.HomeIdle?.guardActive?.()) open(b.dataset.openRecipe, { title: b.dataset.title, sourceUrl: b.dataset.url });
});
function keep(id, recipe) { cache.set(id, recipe); window.dispatchEvent(new CustomEvent('home-recipe:loaded', { detail: { id, recipe } })); }
// For a plate: the recipe if it is known, asked for once if not. null when it can't be had.
async function fetchOnce(id) {
  id = Number(id);
  if (cache.has(id)) return cache.get(id);
  try { const res = await fetch(`/api/recipes/${id}`); if (!res.ok) return null; const { recipe } = await res.json(); keep(id, recipe); return recipe; } catch { return null; }
}
window.HomeRecipe = { open, close, fetch: fetchOnce, get: id => cache.get(Number(id)) || null };
})();
