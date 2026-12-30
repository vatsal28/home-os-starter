/* Meals: the week you planned, and one sheet to change any meal. The tab shows "This week"
   first and "All recipes" second. A day here, tonight's tile on Today and an empty slot all
   open the same sheet: pick a recipe, or say Leftovers, Eating out or anything typed.
   The rules are in mealPlan.js. Saves go through householdSave() in app.js: one meal.set
   with the date of the row and what the sheet showed, so a plan that someone else has just
   changed is never overwritten. */
(() => {
'use strict';
const P = window.HomeMealPlan, R = window.BoardRules, HH = window.Household;
if (!P || !R) return;
const clock = window.HomeClock || { now: () => new Date() };
const QUICK = ['Leftovers', 'Eating out', 'Takeaway'];
const TYPES = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
const esc = s => window.escapeHtml(s);
const today = () => R.homeDay(clock.now());
const meals = () => window.HomeState?.get?.()?.meals || {};
const rows = () => P.weekRows(meals(), today());
const $ = id => document.getElementById(id);
const names = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

/* ---------- which half of the tab ---------- */
let view = 'week';
function show(next, { focus = false } = {}) {
  view = next === 'all' ? 'all' : 'week';
  document.body.dataset.meals = view; // phones: what the header offers
  $('meals-week').hidden = view !== 'week';
  $('meals-all').hidden = view !== 'all';
  document.querySelectorAll('#meals-view [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  if (focus) document.querySelector(`#meals-view [data-view="${view}"]`)?.focus({ preventScroll: true });
}

/* ---------- what the pantry lacks ---------- */
let coverage = {}, coverSig = '', coverFailed = false, coverReady = false;
async function loadCoverage(list) {
  const ids = [...new Set(list.flatMap(r => TYPES.map(([t]) => r[t].recipeId)).filter(Boolean))].sort((a, b) => a - b);
  const pantry = window.HomeState?.get?.()?.pantry || [];
  const sig = JSON.stringify([ids, pantry.map(i => i.name)]);
  if (sig === coverSig) return;
  coverSig = sig; coverReady = !ids.length;
  if (!ids.length) { coverage = {}; coverFailed = false; return; }
  try {
    const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 10000); // a weak signal is not "Checking…" for ever
    const res = await fetch(`/api/recipes/coverage?ids=${ids.join(',')}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error();
    const body = await res.json();
    if (sig !== coverSig) return; // the plan or the pantry moved on
    coverage = body.recipes || {}; coverFailed = false; coverReady = true;
  } catch {
    if (sig !== coverSig) return;
    coverage = {}; coverFailed = true; coverSig = ''; // asked again on the next draw
  }
  draw({ load: false });
}
function pantryText(id) {
  const c = coverage[id];
  if (!c || !c.needed) return coverReady ? 'no ingredients saved' : '';
  if (!c.missing.length) return 'all in the pantry';
  return c.missing.length > 2 ? `missing ${c.missing.length} things` : `missing ${names(c.missing.map(m => m.toLowerCase()))}`;
}

/* ---------- the week ---------- */
const about = m => [m.otherDate ? `for ${P.dateLabel(m.otherDate)}` : '', m.minutes ? `${m.minutes} min` : '', m.recipeId ? pantryText(m.recipeId) : ''].filter(Boolean).join(', ');
function rowHtml(r) {
  const d = r.dinner, sub = about(d);
  const others = TYPES.slice(0, 2).filter(([t]) => r[t].text).map(([t, label]) => `<span class="wk-other"><b>${label}</b> ${esc(window.displayName(r[t].text))}</span>`).join('');
  return `<li class="wk-day${r.offset === 0 ? ' is-today' : ''}${d.text ? '' : ' is-empty'}"><button type="button" class="wk-open" data-wk="${r.day}" aria-haspopup="dialog">
    <span class="wk-date"><span class="hb-sr">${r.offset < 2 ? `${r.label}, ` : ''}</span><small>${r.day.slice(0, 3)}</small><b class="hb-num">${Number(r.date.slice(8))}</b></span>
    <span class="wk-text"><span class="hb-sr">Dinner: </span><span class="wk-title">${d.text ? esc(window.displayName(d.text)) : 'Nothing planned'}</span>${sub ? `<span class="wk-sub hb-num">${esc(sub)}</span>` : ''}</span>
    ${others ? `<span class="wk-others">${others}</span>` : ''}
    <span class="wk-cue" aria-hidden="true">${d.text ? '<i class="fa-solid fa-chevron-right"></i>' : 'Add'}</span></button></li>`;
}
// What is still to buy for the week (rooms.js draws it).
function missingParts(list) {
  if (coverFailed) return { note: 'Couldn’t check the pantry for this week.' };
  if (!coverReady) return { note: 'Checking the pantry…' };
  const shopping = (window.HomeState?.get?.()?.shopping || []).map(i => i.name), m = P.weekMissing(list, coverage, shopping, R.homeParts(clock.now()).hour);
  const skipped = [...m.unchecked, ...m.unknown];
  return { names: m.missing.map(window.displayName), add: esc(encodeURIComponent(JSON.stringify(m.missing))), done: !m.missing.length && m.listed.length > 0, not: skipped.length ? `Not checked: ${esc(names(skipped.map(window.displayName)))}.` : '' };
}
let drawn = '';
function draw({ load = true } = {}) {
  const host = $('meals-week-list');
  if (host && window.HomeState?.failed?.()) { host.innerHTML = drawn = ''; return; }
  if (!host || !window.HomeState?.get?.()?.meals) return;
  const list = rows();
  const board = window.Rooms.wide(), days = !board && !window.Rooms.list;
  // Under a finger the cards stay as they are, and this comes back when they are still.
  const wait = days && window.Rooms.hold('week', () => draw({ load: false }));
  const html = wait ? drawn : days || board ? window.Rooms[board ? 'board' : 'week'](list, { spoken: about, dateLabel: P.dateLabel, missing: missingParts(list) }) : `<ol class="wk-list">${list.map(rowHtml).join('')}</ol>${window.Rooms.foot(missingParts(list))}`;
  if (html !== drawn) {
    const a = document.activeElement, key = host.contains(a) ? (['mdGo', 'openRecipe', 'wk'].filter(k => a.dataset[k]).map(k => `[data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${a.dataset[k]}"]`)[0] || ('mdList' in a.dataset ? '[data-md-list]' : 'mdBuy' in a.dataset ? '[data-md-buy]' : '[data-wk-missing]')) : '';
    host.innerHTML = html; drawn = html;
    if (days) window.Rooms.settleWeek(host);
    if (key) (host.querySelector(key) || host.querySelector('.wk-open, .md-go[aria-pressed="true"], .md-board .md-main'))?.focus({ preventScroll: true });
  }
  if (sheet?.open) { const was = changed; drawPlanned(); if (sheet.open && was !== changed) drawResults(); }
  if (load) loadCoverage(list);
}

/* ---------- the sheet ---------- */
let sheet = null, at = null, opener = '', results = [], query = '', ask = 0, saving = false, searchTimer = 0;
// `seen`: what the sheet showed for each meal, and so what a choice may replace.
// `changed`: someone else changed it since; every choice waits until that is read.
// `tried`: a choice sent without an answer. It may have saved, so finding it there is us.
let seen = {}, changed = false, tried = null;
const slotNow = () => rows().find(r => r.date === at.date);
const same = (a, b) => P.planKey(a) === P.planKey(b);
const wasOurs = slot => !!tried && tried.date === at.date && tried.type === at.type && same(tried.slot, slot);
const held = () => saving || changed ? ' disabled' : '';
function setHtml(el, html) { if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; } }
const mealName = () => `${at.day} ${at.type}`;
function ensureSheet() {
  if (sheet) return sheet;
  sheet = document.createElement('dialog');
  sheet.id = 'meal-sheet';
  sheet.className = 'routine-sheet meal-sheet';
  sheet.setAttribute('aria-labelledby', 'meal-sheet-title');
  sheet.innerHTML = `<div class="routine-sheet-inner"><div class="routine-sheet-head"><div class="routine-sheet-titles"><p class="today-eyebrow" id="meal-sheet-date"></p><h2 id="meal-sheet-title"></h2></div>
      <button type="button" class="routine-sheet-close" data-ms="close" aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
    <div class="routine-sheet-body"><div class="ms-types" role="group" aria-label="Which meal"></div>
      <div id="ms-changed" role="alert"></div><div id="ms-planned"></div><p class="sheet-error" id="ms-error" role="alert"></p>
      <form class="ms-form" novalidate><label class="find-or-add"><span class="hb-sr">Search recipes, or type any meal</span><i class="fa-solid fa-magnifying-glass find-or-add-icon" aria-hidden="true"></i><input id="ms-input" class="home-input find-or-add-input" type="text" maxlength="120" autocomplete="off" enterkeyhint="done" placeholder="Search, or type any meal"></label></form>
      <div class="ms-quick">${QUICK.map(q => `<button type="button" class="plan-chip" data-ms-text="${q}">${q}</button>`).join('')}</div>
      <div id="ms-results" aria-live="polite"></div></div></div>`;
  document.body.append(sheet);
  sheet.addEventListener('cancel', e => { e.preventDefault(); close(); });
  sheet.addEventListener('click', onSheetClick);
  sheet.querySelector('form').addEventListener('submit', e => { e.preventDefault(); useTyped(); });
  sheet.querySelector('#ms-input').addEventListener('input', e => {
    query = e.target.value.trim(); results.waiting = true; drawResults(); // these still answer the last search
    clearTimeout(searchTimer); searchTimer = setTimeout(search, 220);
  });
  return sheet;
}
function drawPlanned() {
  const r = slotNow();
  if (!r) { dayPassed(); return; }
  const m = r[at.type], replace = document.activeElement?.closest?.('#ms-planned, #ms-changed, #ms-results, .ms-quick');
  if (!saving && !same(m.slot, seen[at.type])) {
    if (wasOurs(m.slot)) { seen[at.type] = m.slot; tried = null; $('ms-error').textContent = `${m.text ? window.displayName(m.text) : 'The change'} was saved after all.`; }
    else changed = true;
  } else if (!saving) changed = false;
  $('meal-sheet-date').textContent = `${r.offset < 2 ? `${r.label}, ` : ''}${P.dateLabel(r.date)}`;
  $('meal-sheet-title').textContent = mealName();
  sheet.querySelector('.ms-types').innerHTML = TYPES.map(([t, label]) => `<button type="button" class="plan-chip${t === at.type ? ' is-active' : ''}" data-ms-type="${t}" aria-pressed="${t === at.type}">${label}</button>`).join('');
  const sub = about(m), link = /^https?:\/\//i.test(m.sourceUrl) ? m.sourceUrl : '';
  setHtml($('ms-changed'), changed ? `<div class="ms-changed"><p>${m.text ? `<b>${esc(window.displayName(m.text))}</b> was just planned here on another device.` : 'This meal was just removed on another device.'}</p><div><button type="button" class="soft-button" data-ms="again">Choose something else</button><button type="button" class="soft-button" data-ms="keep">${m.text ? 'Keep it' : 'Leave it empty'}</button></div></div>` : '');
  if (changed) $('ms-error').textContent = '';
  sheet.querySelectorAll('.ms-quick button').forEach(b => { b.disabled = saving || changed; });
  $('ms-planned').innerHTML = m.text && !changed ? `<div class="ms-planned"><p><b>${esc(window.displayName(m.text))}</b>${sub ? `<span class="hb-num">${esc(sub)}</span>` : ''}</p><div>${m.recipeId ? `<button type="button" class="soft-button" data-open-recipe="${m.recipeId}" data-title="${esc(m.text)}" data-url="${esc(link)}" aria-haspopup="dialog">View recipe</button>` : link ? `<a class="soft-button" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open original</a>` : ''}<button type="button" class="soft-button" data-ms="remove"${held()}>Remove</button></div></div>` : '';
  if (replace && (!sheet.contains(document.activeElement) || document.activeElement.disabled)) sheet.querySelector(changed ? '[data-ms="again"]' : '[data-ms="close"]').focus();
}
function dayPassed() {
  close();
  window.showToast('That day has passed, so nothing was saved', { duration: 5000 });
}
// What the home would rather not eat (Settings) comes last here, and is never offered
// without searching.
const rank = r => HH.food.avoid.includes(r.kind) ? 2 : r.kind ? 0 : 1;
const likedFirst = list => list.map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
function drawResults() {
  const typed = query ? `<button type="button" class="ms-row" data-ms-text="${esc(query)}"${held()}><span><b>Just write “${esc(query)}”</b></span><i class="fa-solid fa-pen" aria-hidden="true"></i></button>` : '';
  const list = results.map(r => window.Rooms.recipeChoice(r, held())).join('');
  const head = results.state === 'loading' || results.waiting ? 'Looking for recipes…' : results.state === 'error' ? 'Recipes couldn’t load. You can still type a meal.' : query ? (results.length ? 'Recipes' : 'No recipe matches') : results.cookable ? 'Ready, or nearly' : results.length ? 'Ideas' : '';
  $('ms-results').innerHTML = `${typed}${head ? `<h3>${head}</h3>` : ''}${list}`;
}
async function search() {
  const mine = ++ask, q = query;
  results = Object.assign([], { state: 'loading' }); drawResults();
  const get = async extra => {
    const res = await fetch(`/api/recipes?${new URLSearchParams({ mealType: at.type, ...extra })}`);
    if (!res.ok) throw new Error();
    return (await res.json()).recipes || [];
  };
  let next;
  try {
    if (q) next = likedFirst(await get({ q, limit: 40 })).slice(0, 8);
    else {
      const offer = extra => get({ ideas: '1', limit: 6, ...extra });
      next = await offer({ cookable: '1' });
      if (next.length) next.cookable = true; else next = await offer({});
    }
  } catch { next = Object.assign([], { state: 'error' }); }
  if (mine !== ask || !sheet?.open) return;
  results = next; drawResults();
}
function open(day, type = 'dinner') {
  const r = rows().find(x => x.day === day);
  if (!r || ensureSheet().open) return;
  const a = document.activeElement;
  opener = a?.dataset?.wk ? `[data-wk="${a.dataset.wk}"]` : a?.dataset?.plan ? `[data-plan="${a.dataset.plan}"]` : a?.dataset?.ptMeal ? '.pt-dinner' : '';
  at = { day, date: r.date, type }; query = ''; saving = changed = false; results = [];
  seen = Object.fromEntries(TYPES.map(([t]) => [t, r[t].slot]));
  $('ms-input').value = ''; $('ms-error').textContent = '';
  drawPlanned(); sheet.showModal(); sheet.querySelector('.routine-sheet-body').scrollTop = 0;
  // A keyboard popping up over the choices helps nobody: only a mouse user lands in the field.
  (window.matchMedia('(hover: hover) and (pointer: fine)').matches ? $('ms-input') : sheet.querySelector('[data-ms="close"]')).focus();
  search();
}
function close({ focus = true } = {}) {
  if (!sheet?.open) return;
  clearTimeout(searchTimer); ask++;
  sheet.close();
  if (focus) ([...document.querySelectorAll(opener || '#none')].find(e => e.getClientRects().length) || $('app-header-title'))?.focus({ preventScroll: true });
}
const label = (op) => `${op.day} ${op.mealType}`;
const saidWithUndo = (said, op, before) => window.showToast(said, { duration: 6000, undo: () => window.undoChange([{ ...op, slot: before, expect: op.slot }]) });
// The newest plan, waiting for a refresh that is already running.
async function refresh() {
  for (let i = 0; i < 50 && window.fetchState.loading; i++) await new Promise(r => setTimeout(r, 100));
  await window.fetchState({ background: true });
}
// The sheet is gone and nobody knows whether it saved. Sending the same change again is safe.
function notConfirmed(op, said, before) {
  window.showToast(`Not confirmed: ${label(op)}`, { duration: 10000, action: { label: 'Retry', run: async () => {
    const out = await window.householdSave([op]);
    if (out.ok) { window.renderAll(); saidWithUndo(said, op, before); }
    else if (out.refused) { await refresh(); window.showToast(`${label(op)} not changed. ${out.message}`, { duration: 6000 }); }
    else notConfirmed(op, said, before);
  } } });
}
async function save(slot, said) {
  if (saving) return;
  if (changed) { sheet.querySelector('[data-ms="again"]').focus(); return; }
  const { day, date, type } = at;
  if (!slotNow()) { dayPassed(); return; }
  let before = seen[type] || '';
  const next = slot ? { ...slot, date } : '';
  let op = { op: 'meal.set', day, mealType: type, slot: next, expect: before };
  saving = true; $('ms-error').textContent = ''; drawPlanned(); drawResults();
  let out = await window.householdSave([op]);
  if (out.refused && !out.copy) {
    await refresh();
    // Refused because our own unanswered choice did save: this one replaces that.
    const now = rows().find(r => r.date === date)?.[type].slot || '';
    if (tried && tried.date === date && tried.type === type && same(tried.slot, now)) {
      before = now; op = { ...op, expect: now };
      out = await window.householdSave([op]);
    }
  }
  saving = false;
  const here = sheet.open && at.date === date && at.type === type;
  if (out.ok) {
    tried = null;
    if (here) close();
    window.renderAll();
    saidWithUndo(said, op, before);
    return;
  }
  if (!out.refused) tried = { date, type, slot: next };
  if (!here) {
    if (out.refused) window.showToast(`${label(op)} not changed. ${out.message}`, { duration: 6000 });
    else notConfirmed(op, said, before);
    return;
  }
  drawPlanned(); drawResults(); // says so itself when another device changed the meal
  if (sheet.open && !changed) $('ms-error').textContent = out.refused ? out.message : 'Not confirmed. It may have saved. Check your connection, then choose again.';
}
function pickText(text) {
  const t = String(text || '').trim();
  if (t) save({ mode: 'manual', title: t, manual: t, status: 'planned' }, `${mealName()}: ${t}`);
}
function pickRecipe(id) {
  const r = results.find(x => Number(x.id) === Number(id));
  if (r) save(window.recipeToSlot(r, at.type), `${mealName()}: ${window.displayName(r.title)}`);
}
// Enter: the recipe with exactly that name, otherwise just the words.
function useTyped() {
  const t = $('ms-input').value.trim().toLowerCase(), r = t && results.find(x => String(x.title).trim().toLowerCase() === t);
  if (r) pickRecipe(r.id); else pickText($('ms-input').value);
}
function onSheetClick(e) {
  if (window.HomeIdle?.guardActive?.()) return;
  if (e.target === sheet) { close(); return; }
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.ms === 'close' || b.dataset.ms === 'keep') close();
  else if (b.dataset.ms === 'again') { seen[at.type] = slotNow()?.[at.type].slot || ''; changed = false; drawPlanned(); drawResults(); sheet.querySelector('.ms-types .is-active').focus(); }
  else if (b.dataset.ms === 'remove') save('', `Removed ${mealName()}`);
  else if (b.dataset.msType) { at.type = b.dataset.msType; $('ms-error').textContent = ''; changed = false; seen[at.type] = slotNow()?.[at.type].slot || ''; drawPlanned(); sheet.querySelector(`[data-ms-type="${at.type}"]`).focus(); search(); }
  else if (b.dataset.msText) pickText(b.dataset.msText);
  else if (b.dataset.msRecipe) pickRecipe(b.dataset.msRecipe);
}

/* ---------- start ---------- */
function init() {
  if (!$('meals-week')) return;
  $('meals-view').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) show(b.dataset.view); });
  $('meals-week').addEventListener('click', e => {
    const day = e.target.closest('[data-wk]'), add = e.target.closest('[data-wk-missing]'), b = e.target.closest('button');
    if (b && window.Rooms.weekClick($('meals-week-list'), b, () => draw({ load: false }))) return;
    if (day) { day.focus({ preventScroll: true }); open(day.dataset.wk, day.dataset.wkType || 'dinner'); }
    else if (add && !add.disabled) { add.disabled = true; Promise.resolve(window.addPantryMissingToShopping(add.dataset.wkMissing)).finally(() => { add.disabled = false; draw(); }); }
  });
  window.addEventListener('home-state:changed', () => draw());
  window.addEventListener('home-idle:change', e => { if (e.detail?.mode === 'day' || e.detail?.mode === 'night') close({ focus: false }); });
  let day = today();
  setInterval(() => { if (today() !== day) { day = today(); draw(); } else if (coverFailed) draw(); }, 30000);
  show('week'); draw();
}
window.HomeMeals = { open, close, show, draw, get view() { return view; } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
