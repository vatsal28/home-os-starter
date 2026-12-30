/* The round + on every tab, and its small menu: something to buy, or something to do.
   Shopping stays open for the next item and offers what you added lately. A to-do is a
   name and who it is for, due today. "More options" hands it to the full form. Text that
   was typed is kept when the menu closes by accident. */
(() => {
'use strict';
const RECENT_KEY = 'home-board-recent';
const MAX_CHIPS = 4;
const EASE = 'cubic-bezier(.23, 1, .32, 1)';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }
};
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarse = window.matchMedia('(pointer: coarse)');
const HH = window.Household;
const nobody = () => HH.owners.at(-1); // either of you, or the one adult

let wrap, fab, pop;
let isOpen = false, step = 'menu', lastStep = 'menu', shopBusy = false, choreBusy = false;
let suppressed = false, kbField = null, closeAnim = null, frame = 0;
// Drafts live for this page session only, so a popover closed by accident
// (a tap outside, Esc) comes back with what was typed.
const drafts = { shop: '', chore: { name: '', owner: nobody() } };

/* ---------- what was added lately ---------- */
function householdState() {
  try { return window.HomeState?.get?.() || null; } catch { return null; }
}
function openShopping() { return ((householdState() || {}).shopping || []).filter(i => !i.checked); }
function suggestions() {
  const onList = new Set(openShopping().map(i => String(i.name || '').trim().toLowerCase()));
  const out = [], seen = new Set();
  const push = name => {
    const n = String(name || '').trim(), k = n.toLowerCase();
    if (!n || onList.has(k) || seen.has(k) || out.length >= MAX_CHIPS) return;
    seen.add(k); out.push(n);
  };
  let recent = [];
  try { recent = JSON.parse(store.get(RECENT_KEY) || '[]'); } catch { recent = []; }
  if (Array.isArray(recent)) recent.forEach(push);
  return out;
}
function rememberAdd(name) {
  let recent = [];
  try { recent = JSON.parse(store.get(RECENT_KEY) || '[]'); } catch { recent = []; }
  if (!Array.isArray(recent)) recent = [];
  recent = [name, ...recent.filter(n => String(n).toLowerCase() !== name.toLowerCase())].slice(0, 12);
  store.set(RECENT_KEY, JSON.stringify(recent));
}

/* ---------- steps ---------- */
const $ = sel => pop.querySelector(sel);
function head(title) {
  return `<div class="add-head"><button type="button" class="add-back" data-add="back" aria-label="Back to the Add menu"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><h2 class="add-title" id="add-pop-title">${esc(title)}</h2></div>`;
}
function menuHtml() {
  const shopSub = drafts.shop.trim() ? `Draft: ${drafts.shop.trim()}` : '';
  const choreSub = drafts.chore.name.trim() ? `Draft: ${drafts.chore.name.trim()}` : '';
  return `<div class="add-pop-body" data-step="menu">
    <h2 class="add-eyebrow" id="add-pop-title">Add to</h2>
    <div class="add-menu" role="group" aria-labelledby="add-pop-title">
      <button type="button" class="add-opt" data-add="shop"><span class="add-opt-ico is-shop" aria-hidden="true"><i class="fa-solid fa-cart-shopping"></i></span><span class="add-opt-text"><b>Shopping</b>${shopSub ? `<small>${esc(shopSub)}</small>` : ''}</span><i class="fa-solid fa-chevron-right add-opt-cue" aria-hidden="true"></i></button>
      <button type="button" class="add-opt" data-add="chore"><span class="add-opt-ico is-chore" aria-hidden="true"><i class="fa-solid fa-broom"></i></span><span class="add-opt-text"><b>To do</b>${choreSub ? `<small>${esc(choreSub)}</small>` : ''}</span><i class="fa-solid fa-chevron-right add-opt-cue" aria-hidden="true"></i></button>
    </div>
  </div>`;
}
function shopHtml() {
  return `<form class="add-pop-body add-form" data-add-form="shop" data-step="shop" autocomplete="off" novalidate>
    ${head('Add to shopping')}
    <div class="add-row">
      <label class="add-field"><span class="add-sr">Item to add to shopping</span><input id="add-shop-input" name="item" type="text" maxlength="80" placeholder="Add an item…" enterkeyhint="done" autocapitalize="sentences" autocomplete="off" spellcheck="true" value="${esc(drafts.shop)}"></label>
      <button type="submit" class="add-submit" id="add-shop-submit">Add</button>
    </div>
    <div class="add-chips" id="add-shop-chips" hidden></div>
    <p class="add-status" id="add-shop-status" role="status"></p>
  </form>`;
}
function choreHtml() {
  const d = drafts.chore;
  const chip = k => `<label class="add-chip-radio"><input type="radio" name="owner" value="${k}"${d.owner === k ? ' checked' : ''}><span>${esc(HH.name(k))}</span></label>`;
  return `<form class="add-pop-body add-form" data-add-form="chore" data-step="chore" autocomplete="off" novalidate>
    ${head('Add a to-do')}
    <label class="add-label" for="add-chore-name">Name</label>
    <div class="add-field"><input id="add-chore-name" name="name" type="text" maxlength="120" required aria-describedby="add-chore-note add-chore-error" enterkeyhint="done" autocapitalize="sentences" autocomplete="off" placeholder="e.g. Hoover the stairs" value="${esc(d.name)}"></div>
    ${HH.two ? `<fieldset class="add-who"><legend class="add-label">Who</legend><div class="add-who-chips">${HH.owners.map(chip).join('')}</div></fieldset>` : ''}
    <p class="add-note" id="add-chore-note">Due today, doesn’t repeat</p>
    <p class="add-error" id="add-chore-error" role="alert"></p>
    <div class="add-actions"><button type="button" class="add-more" data-add="more">More options</button><button type="submit" class="add-submit" id="add-chore-submit">Save</button></div>
  </form>`;
}
function updateShop() {
  if (!isOpen || step !== 'shop') return;
  const submit = $('#add-shop-submit');
  if (submit) submit.disabled = shopBusy;
  const host = $('#add-shop-chips');
  if (!host) return;
  const chips = suggestions();
  const html = chips.length ? `<span class="add-lab">Recent</span>${chips.map(c => `<button type="button" class="add-chip" data-add="chip" data-name="${esc(c)}" aria-label="Add ${esc(c)} to shopping"${shopBusy ? ' disabled' : ''}>+ ${esc(c)}</button>`).join('')}` : '';
  if (host.innerHTML !== html) host.innerHTML = html;
  host.hidden = !chips.length;
}

// One popover, three contents. The box grows or shrinks from its bottom edge
// (anchored to the button) with clip-path, and the new content fades in.
// Transform, opacity and clip-path only; no animation with reduced motion.
function morph(render) {
  const h1 = pop.offsetHeight;
  render();
  if (reduce.matches || pop.hidden) return;
  const h2 = pop.offsetHeight;
  const body = pop.querySelector('.add-pop-body'), bg = pop.querySelector('.add-pop-bg');
  body?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 40, easing: 'ease-out', fill: 'backwards' });
  if (!bg || Math.abs(h1 - h2) < 2) return;
  const full = 'inset(0px 0px 0px 0px round 20px)';
  if (h2 > h1) {
    const from = `inset(${h2 - h1}px 0px 0px 0px round 20px)`;
    bg.animate([{ clipPath: from }, { clipPath: full }], { duration: 220, easing: EASE });
    body?.animate([{ clipPath: from }, { clipPath: full }], { duration: 220, easing: EASE });
  } else {
    pop.style.minHeight = `${h1}px`;
    const a = bg.animate([{ clipPath: full }, { clipPath: `inset(${h1 - h2}px 0px 0px 0px round 20px)` }], { duration: 200, easing: EASE });
    const done = () => { pop.style.minHeight = ''; };
    a.onfinish = done; a.oncancel = done;
  }
}
function show(next, { focus = true } = {}) {
  step = next;
  const html = next === 'shop' ? shopHtml() : next === 'chore' ? choreHtml() : menuHtml();
  morph(() => {
    pop.innerHTML = `<div class="add-pop-bg" aria-hidden="true"></div>${html}`;
    pop.dataset.step = next;
    updateShop();
  });
  if (!focus) return;
  const target = next === 'shop' ? $('#add-shop-input') : next === 'chore' ? $('#add-chore-name') : $('.add-opt');
  target?.focus({ preventScroll: true });
  // Caret at the end of a restored draft.
  if (target && target.tagName === 'INPUT' && target.value) { try { target.setSelectionRange(target.value.length, target.value.length); } catch { /* not a text input */ } }
}

/* ---------- open / close ---------- */
function open() {
  if (isOpen || suppressed) return;
  if (closeAnim) { closeAnim.cancel(); closeAnim = null; }
  isOpen = true;
  const resume = (lastStep === 'shop' && drafts.shop.trim()) || (lastStep === 'chore' && drafts.chore.name.trim()) ? lastStep : document.body.dataset.tab === 'shopping' ? 'shop' : 'menu';
  pop.hidden = false;
  wrap.classList.add('is-open');
  fab.setAttribute('aria-expanded', 'true');
  show(resume);
  if (!reduce.matches) {
    pop.animate([{ opacity: 0, transform: 'translateY(6px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
  }
  viewport();
}
function close(returnFocus) {
  if (!isOpen) return;
  isOpen = false;
  lastStep = step;
  wrap.classList.remove('is-open', 'is-kb');
  fab.setAttribute('aria-expanded', 'false');
  const hadFocus = wrap.contains(document.activeElement);
  if (returnFocus || (hadFocus && returnFocus !== false)) fab.focus({ preventScroll: true });
  const finish = () => { if (!isOpen) { pop.hidden = true; pop.innerHTML = ''; pop.style.minHeight = ''; } closeAnim = null; };
  if (reduce.matches) { finish(); return; }
  closeAnim = pop.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px) scale(.97)' }], { duration: 130, easing: 'ease-out' });
  closeAnim.onfinish = finish;
  closeAnim.oncancel = () => { closeAnim = null; };
}
function toggle() { if (isOpen) close(true); else open(); }

/* ---------- shopping ---------- */
async function addShop(name) {
  const clean = String(name || '').trim();
  const input = () => $('#add-shop-input');
  const status = text => { const el = isOpen && step === 'shop' ? $('#add-shop-status') : null; if (el) el.textContent = text; };
  if (!clean) { input()?.focus({ preventScroll: true }); return; }
  if (shopBusy || typeof window.addShoppingItemByName !== 'function') return;
  shopBusy = true; updateShop();
  status(`Adding ${clean}…`);
  let res;
  try { res = await window.addShoppingItemByName(clean); } catch { res = false; }
  shopBusy = false;
  // Only clear what was submitted: anything typed while it saved stays.
  const clearIfSame = () => {
    if (drafts.shop.trim() === clean) drafts.shop = '';
    const el = input();
    if (el && el.value.trim() === clean) el.value = '';
  };
  if (res === 'exists') { clearIfSame(); updateShop(); status(`${clean} is already on the list.`); }
  else if (res === true) { rememberAdd(clean); clearIfSame(); updateShop(); status(`Added ${clean}.`); }
  else { updateShop(); status(`Not confirmed: ${clean}. Check the shopping list before adding again.`); }
  if (isOpen && step === 'shop') input()?.focus({ preventScroll: true });
}

/* ---------- chores ---------- */
function today() {
  const R = window.TodoRules;
  return window.HomeTop3?.data?.date || (R ? R.homeDateKey() : '');
}
function choreValue() {
  const f = $('form[data-add-form="chore"]');
  if (!f) return { ...drafts.chore };
  const owner = f.querySelector('input[name="owner"]:checked');
  return { name: f.elements.name.value, owner: owner ? owner.value : nobody() };
}
async function saveChore() {
  if (choreBusy) return;
  const R = window.TodoRules;
  const err = $('#add-chore-error'), input = $('#add-chore-name'), submit = $('#add-chore-submit');
  if (!R || !window.HomeTop3?.add) { if (err) err.textContent = 'To-dos aren’t available right now. Try again.'; return; }
  const v = choreValue();
  const q = R.quickChoreRequest(v, today());
  if (!q.ok) {
    err.textContent = q.error;
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    return;
  }
  input.removeAttribute('aria-invalid');
  err.textContent = '';
  choreBusy = true;
  if (submit) submit.disabled = true;
  try {
    const r = await window.HomeTop3.add(q.body.chore);
    const c = (r && r.chore) || q.body.chore;
    drafts.chore = { name: '', owner: nobody() };
    close(true);
    lastStep = 'menu';
    if (typeof window.showToast === 'function') window.showToast(`Added for today: ${c.name}${HH.two ? ` (${HH.name(c.owner)})` : ''}`, { duration: 3200 });
  } catch (e) {
    const el = isOpen && step === 'chore' ? $('#add-chore-error') : null;
    // A server answer (400 and friends) means nothing was saved: show its text.
    // No answer means it may or may not have saved, so never invite a blind retry.
    if (el) el.textContent = e && e.status ? (e.message || 'Couldn’t save. Try again.') : 'Not confirmed. Check the list before saving again.';
  } finally {
    choreBusy = false;
    const s = isOpen && step === 'chore' ? $('#add-chore-submit') : null;
    if (s) s.disabled = false;
  }
}
function moreOptions() {
  const v = choreValue();
  drafts.chore = { name: '', owner: nobody() };
  close(true);
  lastStep = 'menu';
  window.HomeTop3?.openAddForm?.({ name: v.name.trim(), owner: v.owner });
}

/* ---------- when to hide ---------- */
// Hidden while the kiosk is idle, while any dialog or sheet is open, and on touch
// devices while the keyboard is up for a field elsewhere on the page.
function modalOpen() {
  if (document.querySelector('dialog[open]')) return true;
  for (const el of document.querySelectorAll('[aria-modal="true"]')) {
    if (!wrap.contains(el) && el.getClientRects().length) return true;
  }
  return false;
}
function isTextField(el) {
  if (!el || el.disabled || el.readOnly) return false;
  if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
  if (el.tagName !== 'INPUT') return false;
  return ['text', 'search', 'email', 'number', 'tel', 'url', 'password', ''].includes((el.getAttribute('type') || '').toLowerCase());
}
function recompute() {
  frame = 0;
  if (!wrap) return;
  if (kbField && (!kbField.isConnected || document.activeElement !== kbField)) kbField = null;
  const hide = !!window.HomeIdle?.isIdle?.() || modalOpen() || !!kbField;
  if (hide !== suppressed) {
    suppressed = hide;
    wrap.classList.toggle('is-suppressed', hide);
    if (hide) {
      if (isOpen) close(false);
      wrap.setAttribute('inert', '');
      wrap.setAttribute('aria-hidden', 'true');
    } else {
      wrap.removeAttribute('inert');
      wrap.removeAttribute('aria-hidden');
    }
  }
  lift();
}
function schedule() { if (!frame) frame = requestAnimationFrame(recompute); }

// A toast sitting where the button is (phones) lifts the button and its menu
// above it, as a snackbar would, instead of covering either.
function lift() {
  let px = 0;
  if (!suppressed) {
    const fr = { left: wrap.offsetLeft, right: wrap.offsetLeft + wrap.offsetWidth, top: wrap.offsetTop, bottom: wrap.offsetTop + wrap.offsetHeight };
    for (const t of [document.getElementById('home-toast'), document.getElementById('hb-undo')]) {
      if (!t) continue;
      const visible = t.id === 'home-toast' ? t.classList.contains('is-visible') : !t.hidden;
      if (!visible || !t.getClientRects().length) continue;
      const r = t.getBoundingClientRect();
      const top = t.offsetTop || r.top, bottom = top + r.height;
      if (r.right > fr.left && r.left < fr.right && bottom > fr.top && top < fr.bottom) px = Math.max(px, Math.ceil(fr.bottom - top + 12));
    }
  }
  wrap.style.setProperty('--add-lift', `${px}px`);
}

// iOS keeps fixed elements on the layout viewport while the keyboard is up, so
// the menu would sit behind it: follow the visual viewport while typing in it.
function viewport() {
  const vv = window.visualViewport;
  if (!vv || !isOpen) { wrap?.classList.remove('is-kb'); return; }
  const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  const typing = wrap.contains(document.activeElement) && isTextField(document.activeElement);
  const on = typing && coarse.matches && kb > 120;
  wrap.classList.toggle('is-kb', on);
  if (on) { wrap.style.setProperty('--add-kb', `${kb}px`); wrap.style.setProperty('--add-vvh', `${Math.round(vv.height)}px`); }
}

// Long lists (Pantry, Recipes) have row actions at the right edge, so a floating
// button would always sit on one of them somewhere mid-list. Scrolling down moves
// it out of the way; scrolling up, the top or the end of the page, a tab change
// or keyboard focus brings it back. The open menu never moves.
let lastY = 0, scrolledAway = false;
const docked = window.matchMedia('(max-width: 560px)');
docked.addEventListener('change', () => setScrolledAway(false));
function setScrolledAway(on) {
  if (docked.matches && !document.body.classList.contains('is-kiosk')) on = false;
  if (on === scrolledAway) return;
  scrolledAway = on;
  wrap.classList.toggle('is-scrolled-away', on);
}
function onScroll() {
  const y = window.scrollY;
  if (isOpen) { lastY = y; return; }
  const dy = y - lastY;
  const atTop = y < 24, atEnd = y + window.innerHeight >= document.documentElement.scrollHeight - 24;
  if (atTop || atEnd || dy < -8) setScrolledAway(false);
  else if (dy > 8) setScrolledAway(true);
  if (Math.abs(dy) > 8 || atTop || atEnd) lastY = y;
}

/* ---------- events ---------- */
function onPopClick(e) {
  const b = e.target.closest('[data-add]');
  if (!b || b.disabled) return;
  const a = b.dataset.add;
  if (a === 'shop' || a === 'chore') { show(a); return; }
  // Back lands focus on the option it came from.
  if (a === 'back') { const from = step; show('menu', { focus: false }); pop.querySelector(`.add-opt[data-add="${from}"]`)?.focus({ preventScroll: true }); return; }
  if (a === 'chip') { addShop(b.dataset.name); return; }
  if (a === 'more') { moreOptions(); }
}
function onSubmit(e) {
  const f = e.target.closest('form[data-add-form]');
  if (!f) return;
  e.preventDefault();
  if (window.HomeIdle?.guardActive?.()) return;
  if (f.dataset.addForm === 'shop') addShop($('#add-shop-input')?.value);
  else saveChore();
}
function onInput(e) {
  const t = e.target;
  if (t.id === 'add-shop-input') drafts.shop = t.value;
  else if (t.id === 'add-chore-name') { drafts.chore.name = t.value; if (t.value.trim()) { t.removeAttribute('aria-invalid'); const err = $('#add-chore-error'); if (err) err.textContent = ''; } }
  else if (t.name === 'owner' && t.checked) drafts.chore.owner = t.value;
}

function init() {
  wrap = document.getElementById('add-fab-wrap');
  fab = document.getElementById('add-fab');
  pop = document.getElementById('add-pop');
  if (!wrap || !fab || !pop) return;
  fab.addEventListener('click', e => {
    if (window.HomeIdle?.guardActive?.()) { e.preventDefault(); return; }
    toggle();
  });
  // Keyboard focus brings it back (CSS :focus-visible keeps it shown).
  fab.addEventListener('keyup', () => setScrolledAway(false));
  window.addEventListener('scroll', onScroll, { passive: true });
  lastY = window.scrollY;
  new MutationObserver(() => { lastY = window.scrollY; setScrolledAway(false); }).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  pop.addEventListener('click', onPopClick);
  pop.addEventListener('submit', onSubmit);
  pop.addEventListener('input', onInput);
  pop.addEventListener('change', onInput);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen) { e.preventDefault(); close(true); }
  });
  // Tap or click outside closes it; the tap still reaches what it was aimed at.
  // Focus goes back to the button once the tap is over, unless the tap put it on
  // another control (a field, a button): that one keeps it.
  let refocus = false;
  const settleFocus = () => {
    if (!refocus) return;
    refocus = false;
    setTimeout(() => {
      const a = document.activeElement;
      if ((!a || a === document.body || a === document.documentElement) && !suppressed) fab.focus({ preventScroll: true });
    }, 0);
  };
  document.addEventListener('pointerdown', e => {
    if (isOpen && !wrap.contains(e.target)) { close(false); refocus = true; }
  }, true);
  document.addEventListener('click', settleFocus, true);
  document.addEventListener('pointercancel', settleFocus, true);
  // Tabbing out to another control closes it without pulling focus back.
  wrap.addEventListener('focusout', e => {
    if (isOpen && e.relatedTarget && !wrap.contains(e.relatedTarget)) close(false);
  });
  document.addEventListener('focusin', e => {
    const t = e.target;
    kbField = coarse.matches && isTextField(t) && !wrap.contains(t) ? t : null;
    schedule();
  });
  document.addEventListener('focusout', () => {
    // Focus moves after focusout; look again once it has landed.
    setTimeout(() => { const a = document.activeElement; kbField = coarse.matches && isTextField(a) && !wrap.contains(a) ? a : null; schedule(); }, 0);
  });
  // A dialog closing hands focus back synchronously, often to this button, so
  // un-hide in the same tick (capture runs before the dialog's own handler).
  // Its field is gone with it, so the keyboard rule no longer applies either.
  document.addEventListener('close', () => { kbField = null; recompute(); }, true);
  new MutationObserver(schedule).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open', 'class', 'hidden'] });
  new MutationObserver(schedule).observe(document.body, { childList: true });
  window.addEventListener('home-idle:change', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('home-state:changed', () => {
    if (!isOpen) return;
    if (step === 'shop') updateShop();
  });
  window.visualViewport?.addEventListener('resize', viewport);
  window.visualViewport?.addEventListener('scroll', viewport);
  pop.addEventListener('focusin', () => setTimeout(viewport, 300));
  recompute();
}

window.HomeAddMenu = {
  open, close: () => close(true), get isOpen() { return isOpen; }, get step() { return step; },
  // update.js: a typed draft blocks the kiosk's automatic update.
  hasDraft: () => !!(drafts.shop.trim() || drafts.chore.name.trim())
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
