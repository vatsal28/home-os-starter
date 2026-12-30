/* The quiet screen of the kitchen tablet: a photo and a clock by day, a dim clock at night.
   Only on a device that is pinned as the kitchen screen. It starts 2 minutes after the last
   touch, and waits while a window is open, something is typed or a save is on its way. An
   open sheet holds it off for 5 minutes and a recipe for 30, since hands may be busy.
   There is nothing to tap on it, and waking can never log anything: the first touch only
   wakes, and Today ignores taps for another half second. It always wakes on Today. */
(() => {
'use strict';
const R = window.BoardRules;
const clock = window.HomeClock || { now: () => new Date() };
const kiosk = (() => { try { return localStorage.getItem('home-kiosk') === '1'; } catch { return false; } })();
const GUARD_MS = 500;
const SHEET_HOLD_MS = 5 * 60 * 1000;
const IMAGES = ['/assets/idle/idle-1.jpg', '/assets/idle/idle-2.jpg', '/assets/idle/idle-3.jpg', '/assets/idle/idle-4.jpg'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let lastActivity = Date.now(), forced = false, shown = null, waking = false, guardUntil = 0, nightWake = false, overlay = null;

// A recipe is read with busy hands, so its page asks for longer (data-hold-minutes).
function sheetHold() {
  const asked = [...document.querySelectorAll('dialog.routine-sheet[open]')].map(d => Number(d.dataset.holdMinutes) || 0);
  return Math.max(SHEET_HOLD_MS, ...asked.map(m => m * 60000));
}
function holds() {
  const update = window.HomeUpdate;
  let pending = false;
  try { pending = !!sessionStorage.getItem('routine-pending'); } catch { pending = true; }
  return {
    dialog: !!document.querySelector('dialog[open]:not(.routine-sheet)') ||
      (!!document.querySelector('dialog.routine-sheet[open]') && !forced && Date.now() - lastActivity < sheetHold()) || !!window.anyModalOpen?.() || !!document.querySelector('.hb-apps-menu:not([hidden])'),
    draft: !!update?.hasDraft?.(),
    // Writes in flight only: an open dialog is the `dialog` hold above, so the
    // sheet's 5-minute limit isn't overridden here.
    work: update?.hasWrites ? update.hasWrites() : !!update?.hasOpenWork?.(),
    pending
  };
}
function activity() {
  if (shown) return; // the overlay handles its own wake
  lastActivity = Date.now();
  forced = false;
}

function dateLabel(now) {
  const p = R.homeParts(now);
  return window.Household.day(p.day, { weekday: 'long', day: 'numeric', month: 'long' });
}
// It answers two questions from across the room: what's next, and what's for dinner. {title, when}, or null when the week ahead is empty.
function nextEventLine(snapshot, now) {
  const u = snapshot.upcoming;
  if (!u || !u.events) return snapshot.upcomingError ? { title: 'Calendar unavailable', when: '' } : null;
  const shaped = R.shapeUpcoming({ events: u.events.map(e => ({ ...e, summary: e.title })), failed: u.failed }, now);
  const later = u.nextLater && u.nextLater.day > R.homeDay(now) ? u.nextLater : null;
  const e = shaped.events.find(x => !x.allDay) || shaped.events[0] || later;
  if (!e) return null;
  const today = R.homeDay(now), day = e.allDay ? e.day : R.homeDay(e.start);
  if (!e.allDay && R.countdown(e, now) === 'Now') return { title: e.title, when: `until ${R.clockLabel(e.end)}` };
  const M = window.CalendarMonth;
  const date = day <= today ? '' : day === R.addDays(today, 1) ? 'Tomorrow' : day < R.addDays(today, 7) ? M.weekdayName(day).slice(0, 3) : M.dayShort(day);
  return { title: e.title, when: [date, e.allDay ? (date ? '' : 'Today') : R.clockLabel(e.start)].filter(Boolean).join(' ') };
}

function paint() {
  if (!overlay || !shown) return;
  const now = clock.now();
  const p = R.homeParts(now);
  const time = R.clockLabel(now);
  const shift = R.clockShift(now);
  if (shown === 'night') {
    overlay.className = 'hb-idle hb-idle-night';
    overlay.innerHTML = `<div class="hb-idle-scene"><div class="hb-night-clock" style="transform:translate(${shift.x}px,${shift.y}px)"><p class="hb-night-numerals">${time}</p><p class="hb-night-date">${esc(dateLabel(now))}</p></div></div>`;
    return;
  }
  const snap = window.HomeBoard?.snapshot?.() || {};
  const next = nextEventLine(snap, now), dinner = snap.tonight;
  const lines = [next && ['Next', next.title, next.when], dinner && ['Tonight', dinner.text, dinner.mins ? `${dinner.mins} min` : '']].filter(Boolean);
  const w = snap.weather;
  const temp = w && Number.isFinite(Number(w.temperatureC)) ? `${Math.round(Number(w.temperatureC))}°` : '';
  const icon = window.HomeBoardWeatherIcon ? window.HomeBoardWeatherIcon(w, now) : 'fa-cloud';
  const img = IMAGES[R.imageForDay(p.day, IMAGES.length)];
  overlay.className = 'hb-idle hb-idle-day';
  overlay.innerHTML = `<div class="hb-idle-scene"><img class="hb-idle-photo" src="${img}" alt="">
    <div class="hb-idle-top"><span>${esc(dateLabel(now))}</span>${temp ? `<span class="hb-idle-weather"><i class="fa-solid ${icon}" aria-hidden="true"></i>${temp}</span>` : ''}</div>
    <div class="hb-idle-clock" style="transform:translate(${shift.x}px,${shift.y}px)"><p class="hb-idle-numerals">${time}</p>${snap.boardError === 'signin' ? '<p class="hb-idle-stale">Signed out. Tap, then sign in again.</p>' : ''}${lines.length ? `<dl class="hb-idle-lines">${lines.map(([label, title, small]) => `<div><dt>${label}</dt><dd><span>${esc(title)}</span>${small ? `<small>${esc(small)}</small>` : ''}</dd></div>`).join('')}</dl>` : ''}</div></div>`;
}

// Back to the top of Today, from any tab, before it goes quiet and again when it wakes.
function toTop() {
  if (document.body.dataset.tab !== 'today' && typeof window.switchTab === 'function') window.switchTab('today');
  try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch { window.scrollTo(0, 0); }
  const main = document.getElementById('app-main');
  if (main && main.scrollTop) main.scrollTop = 0;
}
function show(mode) {
  if (!overlay) return;
  if (shown === mode) { paint(); return; }
  const entering = !shown;
  shown = mode;
  nightWake = false;
  overlay.hidden = false;
  overlay.classList.remove('is-leaving');
  document.activeElement?.blur?.();
  paint();
  if (entering) toTop();
  window.dispatchEvent(new CustomEvent('home-idle:change', { detail: { mode } }));
}
function wake() {
  if (!shown) return;
  nightWake = shown === 'night';
  shown = null;
  forced = false;
  lastActivity = Date.now();
  toTop();
  overlay.classList.add('is-leaving');
  setTimeout(() => { if (!shown) { overlay.hidden = true; overlay.classList.remove('is-leaving'); } }, 320);
  window.dispatchEvent(new CustomEvent('home-idle:change', { detail: { mode: 'awake', nightWake } }));
  window.HomeBoard?.reload?.();
}
// Swallow the whole waking gesture. Nothing under the overlay sees it.
function swallow(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); }
function onDown(e) {
  if (!shown) return;
  swallow(e);
  waking = true;
  guardUntil = Date.now() + 60000; // until the finger lifts
}
function onUp(e) {
  if (!waking) return;
  swallow(e);
  waking = false;
  guardUntil = Date.now() + GUARD_MS;
  wake();
}

function evaluate() {
  if (waking) return;
  const now = clock.now();
  // The idle timer runs on the real clock; day/night follows the board clock.
  const state = R.idleState({ now: new Date(), lastActivity: forced ? -Infinity : lastActivity, holds: holds() });
  if (state.idle) show(R.isNight(now) ? 'night' : 'day');
  else if (shown) paint();
  // Leaving night ends the dark board that a night tap opened.
  if (nightWake && !R.isNight(now) && !shown) { nightWake = false; window.dispatchEvent(new CustomEvent('home-idle:change', { detail: { mode: 'awake' } })); }
}

function init() {
  window.HomeIdle = {
    idleMs: () => Date.now() - lastActivity,
    isIdle: () => !!shown,
    guardActive: () => waking || Date.now() < guardUntil,
    nightWake: () => nightWake || (!!shown && shown === 'night'),
    enter: () => { if (!kiosk) return; forced = true; evaluate(); },
    mode: () => shown || 'awake'
  };
  // The guard also protects plain clicks synthesised after the overlay is gone.
  window.addEventListener('click', e => { if (waking || Date.now() < guardUntil) swallow(e); }, true);
  if (!kiosk || !R) return;
  overlay = document.createElement('div');
  overlay.id = 'hb-idle';
  overlay.hidden = true;
  overlay.setAttribute('aria-label', 'Quiet screen. Tap anywhere to open Home OS.');
  overlay.setAttribute('role', 'button');
  overlay.tabIndex = -1;
  document.body.append(overlay);
  overlay.addEventListener('pointerdown', onDown, { capture: true });
  overlay.addEventListener('touchstart', onDown, { capture: true, passive: false });
  overlay.addEventListener('mousedown', swallow, { capture: true });
  overlay.addEventListener('contextmenu', swallow, { capture: true });
  window.addEventListener('pointerup', onUp, { capture: true });
  window.addEventListener('touchend', onUp, { capture: true, passive: false });
  window.addEventListener('pointercancel', onUp, { capture: true });
  window.addEventListener('touchcancel', onUp, { capture: true });
  window.addEventListener('keydown', e => {
    if (shown) { swallow(e); guardUntil = Date.now() + GUARD_MS; wake(); return; }
    activity();
  }, true);
  for (const type of ['pointerdown', 'touchstart', 'wheel', 'scroll', 'input']) window.addEventListener(type, activity, { capture: true, passive: true });
  setInterval(evaluate, 5000);
  // Paint the clock on the minute while idle.
  setInterval(() => { if (shown) paint(); }, 20000);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
