/* The calendar on Today: one tile with the next event, the next few days on wider screens,
   and a sheet with any day and the month grid. Read only.
   Data: GET /api/board/month?month=YYYY-MM, titles and times only. A calendar that can't be
   read is named, and a month that failed says it is not a free month. Without any calendar
   the tile says how to add one: nothing linked is not the same as nothing planned.
   The rules are in calendarMonth.js. */
(() => {
'use strict';
const R = window.BoardRules;
const M = window.CalendarMonth, HH = window.Household;
if (!R || !M) return;
const clock = window.HomeClock || { now: () => new Date() };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const who = p => HH.two ? HH.name(p) : ''; // with one adult nobody needs telling whose it is
const WEEKDAYS = [['Mo', 'Monday'], ['Tu', 'Tuesday'], ['We', 'Wednesday'], ['Th', 'Thursday'], ['Fr', 'Friday'], ['Sa', 'Saturday'], ['Su', 'Sunday']];
const FRESH_MS = 5 * 60000;          // a cached month shows at once under this age
const CURRENT_MS = 5 * 60000;        // visible and current month refresh (15 min while idle)

const isPhone = () => !!window.HomeBoard?.isPhone?.();
const wide = () => window.matchMedia('(min-width: 901px)').matches;
const guard = () => !!window.HomeIdle?.guardActive?.();
const today = () => R.homeDay(clock.now());
const thisMonth = () => M.monthOf(today());

/* ---------- state ---------- */
const months = new Map();            // month -> { data, error, at, loading }
let view = thisMonth();              // the month the grid shows
let selected = null;                 // the day whose card is open, or was opened last
let focusDay = null;                 // the grid's one tab stop
let panel = null;                    // section.hb-cal
let monthEl = null;                  // .cal-month: the grid, which lives in the day sheet
let gridSig = '', agendaSig = '', dir = 0;
let card = null, cardDay = null, cardOpener = null;

function entry(month) { return months.get(month) || null; }
function stateOf(month) {
  const e = entry(month);
  if (e && e.data) return 'ready';
  if (e && e.error) return 'error';
  return 'loading';
}

/* ---------- data ---------- */
async function load(month, { force = false } = {}) {
  const e = entry(month);
  if (e && e.loading) return e.loading;
  if (!force && e && e.data && Date.now() - e.at < FRESH_MS) return null;
  const getJson = window.HomeBoard && window.HomeBoard.getJson;
  if (!getJson) return null;
  const next = { ...(e || {}), loading: null };
  next.loading = getJson(`/api/board/month?month=${encodeURIComponent(month)}`).then(body => {
    months.set(month, { data: body, error: null, at: Date.now(), loading: null });
  }, err => {
    // No stale data shown as current: a failed refresh drops the month's highlights.
    months.set(month, { data: null, error: err && err.signin ? 'signin' : 'failed', at: Date.now(), loading: null });
  }).then(() => { trim(); draw(); if (card && card.open && cardDay && M.monthOf(cardDay) === month) drawCard(); });
  months.set(month, next);
  return next.loading;
}
// Keep the months around the view and today; drop the rest.
function trim() {
  const keep = new Set([view, M.addMonths(view, -1), M.addMonths(view, 1), thisMonth(), M.addMonths(thisMonth(), 1)]);
  if (cardDay) keep.add(M.monthOf(cardDay));
  for (const m of [...months.keys()]) if (!keep.has(m) && months.size > 8) months.delete(m);
}
function prefetch() {
  for (const m of [M.addMonths(view, -1), M.addMonths(view, 1)]) {
    if (!M.monthAllowed(m, clock.now())) continue;
    const e = entry(m);
    if (!e || (!e.loading && (!e.data || Date.now() - e.at > FRESH_MS))) load(m);
  }
}
// The visible month, today's month and the next one (the "Next:" line).
async function reload({ force = false } = {}) {
  if (!HH.calendars) { draw(); return; }
  loadPlaces();
  const now = thisMonth();
  const jobs = [load(view, { force }), view !== now ? load(now, { force }) : null, load(M.addMonths(now, 1), { force: false })];
  draw();
  await Promise.all(jobs);
  prefetch();
}
function refreshDue() {
  if (!HH.calendars) return;
  loadPlaces();
  const quiet = !!window.HomeIdle?.isIdle?.();
  const max = quiet ? 15 * 60000 : CURRENT_MS;
  // The next few days can run into next month.
  for (const m of new Set([view, thisMonth(), ...(!isPhone() ? [M.addMonths(thisMonth(), 1)] : [])])) {
    const e = entry(m);
    if (!e || (!e.loading && Date.now() - (e.at || 0) > max)) load(m, { force: true });
  }
}

/* ---------- grid ---------- */
function monthHead() {
  const off = view !== thisMonth();
  const prev = M.addMonths(view, -1), next = M.addMonths(view, 1), now = clock.now();
  const can = m => M.monthAllowed(m, now);
  return `<div class="cal-head">
    <h2 id="hb-cal-title" aria-live="polite">${esc(M.monthTitle(view))}</h2>
    <div class="cal-nav">
      ${off ? `<button type="button" class="cal-pill" data-cal="today">Today</button>` : ''}
      <button type="button" class="cal-navbtn" data-cal="prev" aria-label="Previous month, ${esc(M.monthTitle(prev))}"${can(prev) ? '' : ' disabled'}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
      <button type="button" class="cal-navbtn" data-cal="next" aria-label="Next month, ${esc(M.monthTitle(next))}"${can(next) ? '' : ' disabled'}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
    </div>
  </div>`;
}
function tabDay() {
  const t = today();
  for (const d of [focusDay, selected, t]) if (d && M.monthOf(d) === view) return d;
  return `${view}-01`;
}
function gridHtml() {
  const t = today(), state = stateOf(view), e = entry(view);
  const data = state === 'ready' ? e.data : null;
  const failed = data ? data.failed : [];
  const stop = tabDay();
  const head = `<div class="cal-row cal-wk" role="row">${WEEKDAYS.map(([s, l]) => `<div role="columnheader" class="cal-wkday"><abbr title="${l}">${s}</abbr></div>`).join('')}</div>`;
  const rows = M.monthGrid(view).map(week => `<div class="cal-row" role="row">${week.map(day => {
    if (!day) return '<div role="gridcell" class="cal-cell is-blank"></div>';
    const info = data && data.days[day];
    const cls = ['cal-day'];
    if (info) cls.push('has-events');
    if (day === t) cls.push('is-today');
    if (day < t) cls.push('is-past');
    if (day === selected) cls.push('is-selected');
    const dots = info ? `<span class="cal-dots" aria-hidden="true">${info.people.map(p => `<i class="is-${p}"></i>`).join('')}</span>` : '';
    const label = M.cellLabel(day, info, { today: day === t, state: state === 'ready' ? 'ready' : state === 'error' ? 'error' : 'loading', failed });
    return `<div role="gridcell" class="cal-cell"><button type="button" class="${cls.join(' ')}" data-day="${day}" tabindex="${day === stop ? 0 : -1}" aria-label="${esc(label)}"${day === t ? ' aria-current="date"' : ''} aria-haspopup="dialog"><span class="cal-num hb-num">${Number(day.slice(8))}</span>${dots}</button></div>`;
  }).join('')}</div>`).join('');
  const anim = dir ? ` is-enter-${dir > 0 ? 'next' : 'prev'}` : '';
  return `${monthHead()}<div class="cal-grid" role="grid" aria-labelledby="hb-cal-title" aria-readonly="true" aria-busy="${state === 'loading'}">${head}<div class="cal-weeks${anim}" role="rowgroup">${rows}</div></div>`;
}

/* ---------- the tile ---------- */
function failedLine(failed) {
  if (!failed || !failed.length) return '';
  return `<p class="hb-alert cal-status" role="status">${esc(failed.join(', '))}: calendar unavailable.</p>`;
}
function errorAlert(kind, what = 'month') {
  const signin = kind === 'signin';
  return `<div class="hb-alert cal-status" role="alert"><span>${signin ? 'Signed out. Sign in again to see events.' : `Calendar unavailable. This is not a free ${what}.`}</span><button type="button" data-cal="${signin ? 'signin' : 'reload'}">${signin ? 'Sign in again' : 'Try again'}</button></div>`;
}
function eventRow(e, day, { nextId, now, ended = false } = {}) {
  const isNext = e.id === nextId, cd = isNext ? R.countdown(e, now) : '', place = placeOf(e), whose = who(e.person);
  return `<li class="hb-event cal-ev is-${e.person}${isNext ? ' is-next' : ''}${ended ? ' is-ended' : ''}"><span class="hb-when hb-num">${esc(M.timeLabel(e, day))}</span><span class="hb-title">${esc(e.title)}</span>${place ? `<span class="cal-place">${esc(place)}</span>` : ''}${whose || ended ? `<span class="hb-who">${esc([whose, ended ? 'Ended' : ''].filter(Boolean).join(' · '))}</span>` : ''}${cd ? `<span class="hb-countdown hb-num" data-countdown>${esc(cd)}</span>` : ''}</li>`;
}
// Where an event is comes from this week's places, which the kitchen screen never asks for.
let places = new Map(), placesAt = 0;
async function loadPlaces() {
  if (window.HomeBoard?.kiosk || Date.now() - placesAt < CURRENT_MS) return;
  placesAt = Date.now();
  try { places = new Map((await window.HomeBoard.getJson('/api/board/places')).places.map(p => [`${p.title}|${Date.parse(p.start)}`, p.place])); agendaSig = ''; draw(); } catch { /* the tile does without */ }
}
const placeOf = e => String(places.get(`${e.title}|${Date.parse(e.start)}`) || '').split(',')[0].trim();
function upNextHtml(e, { day, now, more }) {
  const isToday = day === today(), started = !e.allDay && Date.parse(e.start) <= now.getTime();
  let time, word = false;
  if (!e.allDay && !started) time = R.clockLabel(e.start);
  else { word = true; time = started ? 'Now' : isToday ? 'All day' : M.weekdayName(day).slice(0, 3); }
  const until = !e.allDay && e.end && e.end !== e.start ? `until ${R.clockLabel(e.end)}` : '';
  const when = isToday ? '' : day === R.addDays(today(), 1) ? 'Tomorrow' : M.dayShort(day);
  // Said only when it changes something: another day, or when it is on now.
  const sub = [when, e.allDay && !isToday ? 'all day' : '', started && isToday ? until : ''].filter(Boolean).join(', ');
  const rest = [e.person === 'together' ? '' : who(e.person), placeOf(e), started && isToday ? '' : until, more ? `${more} more today` : ''].filter(Boolean).join(', ');
  return `<button type="button" class="up-next" data-cal="${isToday ? 'details' : 'open'}" data-day="${day}" aria-haspopup="dialog"><span class="up-next-when"><span class="up-next-time hb-num${word ? ' is-word' : ''}">${esc(time)}</span>${more ? `<span class="up-next-more hb-num" aria-hidden="true">+${more} more</span>` : ''}</span><span class="up-next-text"><span class="up-next-title">${esc(e.title)}</span>${sub ? `<span class="up-next-sub hb-num">${esc(sub)}</span>` : ''}</span>${window.Tiles?.who(e.person) || ''}<span class="hb-sr">${rest ? `, ${esc(rest)}` : ''}. Open the day and the calendar</span></button>`;
}
function upNextParts() {
  const now = clock.now(), cur = thisMonth(), e = entry(cur), state = stateOf(cur);
  let body;
  if (!HH.calendars) return { sig: ['none'], html: '<h2 class="hb-sr" id="hb-cal-today">Up next</h2><a class="up-next is-clear" href="/settings#calendars"><span class="up-next-text"><span class="up-next-title">Add a calendar</span><span class="up-next-sub">to see what’s next here</span></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a>' };
  if (state === 'error') body = errorAlert(e.error);
  else if (state === 'loading') body = '<p class="hb-empty" role="status">Loading events…</p>';
  else {
    const a = M.todayAgenda(e.data, now), next = entry(M.addMonths(cur, 1));
    const ev = a.timed[0] || a.allDay[0];
    const later = ev ? null : M.nextAfterToday([e.data, next && next.data].filter(Boolean), now);
    body = failedLine(e.data.failed);
    if (ev) body += upNextHtml(ev, { day: a.day, now, more: a.timed.length + a.allDay.length - 1 });
    else if (later) body += upNextHtml(later, { day: later.firstDay, now, more: 0 });
    else body += `<button type="button" class="up-next" data-cal="details" aria-haspopup="dialog"><span class="up-next-time is-word">Free</span><span class="up-next-text"><span class="up-next-title">${e.data.failed.length ? 'Nothing in the calendars that loaded' : 'Nothing coming up'}</span></span><span class="hb-sr">. Open the calendar</span></button>`;
  }
  // Wider screens have room for the days ahead as well.
  if (state === 'ready' && !isPhone()) {
    const a = M.todayAgenda(e.data, now), next = entry(M.addMonths(cur, 1)), first = a.timed[0] || a.allDay[0] || M.nextAfterToday([e.data, next && next.data].filter(Boolean), now);
    body += soonHtml([e.data, next && next.data].filter(Boolean), next, first && first.id, now);
  }
  return { sig: [body], html: `<h2 class="hb-sr" id="hb-cal-today">Up next</h2>${body}` };
}
/* ---------- the next few days ---------- */
const shortDay = d => `${M.weekdayName(d).slice(0, 3)} ${Number(d.slice(8))}`;
function soonRow(r, now) {
  if (!r.day) return `<p class="soon-day is-free"><span class="soon-date hb-num">${r.from === r.to ? shortDay(r.from) : `${shortDay(r.from)} to ${shortDay(r.to)}`}</span><span class="soon-more">Nothing planned</span></p>`;
  const isToday = r.day === today(), shown = r.events.slice(0, r.events.length > 3 ? 2 : 3), more = r.events.length - shown.length;
  const when = e => !e.allDay ? (Date.parse(e.start) <= now.getTime() ? 'Now' : R.clockLabel(e.start)) : e.lastDay > r.day ? `to ${M.weekdayName(e.lastDay).slice(0, 3)}` : 'All day';
  return `<button type="button" class="soon-day" data-cal="open" data-day="${r.day}" aria-haspopup="dialog"><span class="soon-date hb-num">${isToday ? 'Today' : shortDay(r.day)}</span><span class="soon-list">${shown.map(e => `<span class="soon-event"><span class="soon-when hb-num">${esc(when(e))}</span><span class="soon-title">${esc(e.title)}</span>${HH.two ? `<span class="soon-dot is-${e.person}" aria-hidden="true"></span><span class="hb-sr">, ${esc(who(e.person))}</span>` : ''}</span>`).join('')}${more ? `<span class="soon-more">+${more} more</span>` : ''}</span></button>`;
}
function soonHtml(loaded, next, skipId, now) {
  const rows = M.comingUp(loaded, now, { skipId });
  // The end of a month needs the next one: say so rather than stop short in silence.
  const cut = next && next.error && rows.length < 4 ? `<p class="hb-alert cal-status" role="status">${esc(M.monthTitle(M.addMonths(thisMonth(), 1)))} couldn’t load.</p>` : '';
  return `<section class="soon" aria-labelledby="soon-title"><div class="hb-head"><h2 id="soon-title">Next few days</h2><button type="button" class="hb-headlink" data-cal="details" aria-haspopup="dialog">Calendar</button></div>${rows.map(r => soonRow(r, now)).join('')}${cut}</section>`;
}
// Days that don't fit on the first screen go, the furthest first.
function fitSoon() {
  const rows = [...panel.querySelectorAll('.soon-day')], col = panel.closest('.hb-col'), layout = panel.closest('.hb-layout');
  if (!rows.length || !col || !layout) return;
  rows.forEach(r => { r.hidden = false; });
  const room = window.innerHeight - layout.getBoundingClientRect().top - window.scrollY - 24, top = col.getBoundingClientRect().top;
  const over = () => room > 0 && Math.max(...[...col.children, panel.querySelector('.soon')].map(c => c.getBoundingClientRect().bottom)) - top > room;
  for (let i = rows.length - 1; i > 0 && over(); i--) rows[i].hidden = true;
}
/* ---------- draw ---------- */
function ensurePanel(root) {
  if (root) panel = root;
  if (!panel) panel = document.querySelector('#home-board .hb-cal');
  if (!panel) return null;
  if (!panel.querySelector('.cal-body')) {
    panel.innerHTML = '<div class="cal-body"><section class="cal-agenda is-upnext" aria-labelledby="hb-cal-today"></section></div>';
    panel.setAttribute('aria-labelledby', 'hb-cal-today');
    panel.addEventListener('click', onClick);
    panel.addEventListener('keydown', onKeydown);
    monthEl = document.createElement('div'); monthEl.className = 'cal-month';
    ensureCard().querySelector('.cal-card-scroll').append(monthEl);
    gridSig = agendaSig = '';
  }
  return panel;
}
function draw() {
  const p = ensurePanel();
  if (!p) return;
  const e = entry(view);
  const gsig = JSON.stringify([view, today(), selected, tabDay(), stateOf(view), e && e.at, e && e.error]);
  if (gsig !== gridSig) {
    const month = monthEl;
    const hadFocus = month.contains(document.activeElement) ? document.activeElement : null;
    const focusedDay = hadFocus && hadFocus.dataset.day;
    const focusedCtl = hadFocus && hadFocus.dataset.cal;
    month.innerHTML = gridHtml();
    dir = 0;
    gridSig = gsig;
    if (focusedDay) month.querySelector(`[data-day="${focusDay && M.monthOf(focusDay) === view ? focusDay : focusedDay}"]`)?.focus();
    else if (focusedCtl) (month.querySelector(`[data-cal="${focusedCtl}"]:not([disabled])`) || month.querySelector('[data-cal="next"]'))?.focus();
  }
  const parts = upNextParts();
  const asig = JSON.stringify(parts.sig);
  if (asig !== agendaSig) {
    const ag = p.querySelector('.cal-agenda');
    const had = ag.contains(document.activeElement) ? document.activeElement.dataset : null;
    const focused = had && had.cal, focusedDayRow = had && had.day;
    ag.innerHTML = parts.html;
    agendaSig = asig;
    if (focused) ((focusedDayRow && ag.querySelector(`[data-day="${focusedDayRow}"]`)) || ag.querySelector(`[data-cal="${focused}"]`) || ag.querySelector('[data-cal]'))?.focus({ preventScroll: true });
  }
  refit();
}
// Called by board.js render(); draws into the panel it owns.
function render(root) {
  ensurePanel(root);
  if (HH.calendars && !entry(view) && !entry(thisMonth())) { reload(); return; }
  draw();
}

let fitFrame = 0;
function refit() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => { if (panel && wide() && panel.querySelector('.soon')?.getClientRects().length) fitSoon(); });
}

/* ---------- navigation ---------- */
function go(month, d = 0) {
  if (!M.monthAllowed(month, clock.now()) || month === view) return;
  dir = d || (month > view ? 1 : -1);
  view = month;
  if (focusDay && M.monthOf(focusDay) !== view) focusDay = null;
  const e = entry(view);
  if (!e || (!e.loading && (!e.data || Date.now() - e.at > FRESH_MS))) load(view, { force: !!(e && e.data) });
  draw();
  prefetch();
}
function goToday() { focusDay = null; go(thisMonth()); }
function focusCell(day) {
  focusDay = day;
  if (M.monthOf(day) !== view) go(M.monthOf(day), day > view ? 1 : -1);
  else draw();
  monthEl?.querySelector(`.cal-day[data-day="${day}"]`)?.focus();
}
function onKeydown(e) {
  const b = e.target.closest && e.target.closest('.cal-day');
  if (!b) return;
  const to = M.moveDay(b.dataset.day, e.key);
  if (!to) return;
  e.preventDefault();
  if (!M.monthAllowed(M.monthOf(to), clock.now())) return;
  focusCell(to);
}
function onClick(e) {
  if (guard()) { e.preventDefault(); e.stopPropagation(); return; }
  const day = e.target.closest('.cal-day');
  if (day) { focusDay = day.dataset.day; openCard(day.dataset.day, day); return; }
  const b = e.target.closest('[data-cal]');
  if (!b || b.disabled) return;
  const a = b.dataset.cal;
  if (a === 'prev') go(M.addMonths(view, -1), -1);
  else if (a === 'next') go(M.addMonths(view, 1), 1);
  else if (a === 'today') { goToday(); monthEl.querySelector('[data-cal="next"]')?.focus(); }
  else if (a === 'more' || a === 'details') openCard(today(), b);
  else if (a === 'open') openCard(b.dataset.day, b);
  else if (a === 'reload') reload({ force: true });
  else if (a === 'signin') location.reload();
}

/* ---------- day card ---------- */
function ensureCard() {
  if (card) return card;
  card = document.createElement('dialog');
  card.id = 'hb-cal-card';
  // routine-sheet: the look of every sheet, and quiet.js knows it as one.
  card.className = 'routine-sheet hb-cal-sheet';
  card.setAttribute('aria-labelledby', 'hb-cal-card-title');
  card.innerHTML = `<div class="routine-sheet-inner"><div class="routine-sheet-head">
      <div class="routine-sheet-titles"><p class="today-eyebrow" id="hb-cal-card-eyebrow"></p><h2 id="hb-cal-card-title"></h2></div>
      <button type="button" class="cal-navbtn" data-card="prev" aria-label="Previous day"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
      <button type="button" class="cal-navbtn" data-card="next" aria-label="Next day"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      <button type="button" class="routine-sheet-close" data-card="close" aria-label="Close day"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div><div class="routine-sheet-body cal-card-scroll"><div class="cal-card-body"></div></div></div>`;
  document.body.append(card);
  card.addEventListener('click', e => {
    if (guard()) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.target === card) { closeCard(); return; } // the scrim
    if (e.target.closest('.cal-month')) { onClick(e); return; } // the grid is in here
    const b = e.target.closest('[data-card]');
    if (!b) return;
    if (b.dataset.card === 'close') closeCard();
    else if (b.dataset.card === 'prev') stepCard(-1);
    else if (b.dataset.card === 'next') stepCard(1);
    else if (b.dataset.card === 'reload') load(M.monthOf(cardDay), { force: true });
    else if (b.dataset.card === 'signin') location.reload();
  });
  card.addEventListener('keydown', e => { if (e.target.closest?.('.cal-month')) onKeydown(e); });
  card.addEventListener('cancel', e => { e.preventDefault(); closeCard(); });
  return card;
}
function cardHtml(day) {
  const m = M.monthOf(day), e = entry(m), now = clock.now(), t = today();
  if (!e || (!e.data && !e.error)) return '<p class="hb-empty" role="status">Loading events…</p>';
  if (e.error) {
    const signin = e.error === 'signin';
    return `<div class="hb-alert" role="alert"><span>${signin ? 'Signed out. Sign in again to see events.' : 'Calendar unavailable. This is not a free day.'}</span><button type="button" data-card="${signin ? 'signin' : 'reload'}">${signin ? 'Sign in again' : 'Try again'}</button></div>`;
  }
  const data = e.data;
  const list = M.dayEvents(data, day);
  const failed = failedLine(data.failed);
  if (!list.length) {
    const calm = data.failed.length ? 'Nothing in the calendars that loaded.' : `Nothing on ${M.dayTitle(day)}.`;
    return `${failed}<p class="cal-card-empty">${esc(calm)}</p>`;
  }
  const at = now.getTime();
  const isToday = day === t;
  const open = isToday ? list.filter(x => x.allDay || Date.parse(x.end || x.start) > at) : list;
  const nextId = isToday ? (open.find(x => !x.allDay) || {}).id : null;
  const rows = list.map(x => {
    const ended = isToday && !x.allDay && Date.parse(x.end || x.start) <= at;
    return eventRow(x, day, { nextId, now, ended });
  }).join('');
  return `${failed}<ul class="hb-events cal-card-events">${rows}</ul>`;
}
function drawCard() {
  if (!card || !cardDay) return;
  const day = cardDay;
  card.querySelector('#hb-cal-card-eyebrow').textContent = M.relativeLabel(day, clock.now());
  card.querySelector('#hb-cal-card-title').textContent = M.dayTitle(day);
  card.querySelector('.cal-card-body').innerHTML = cardHtml(day);
  const now = clock.now();
  card.querySelector('[data-card="prev"]').disabled = !M.monthAllowed(M.monthOf(R.addDays(day, -1)), now);
  card.querySelector('[data-card="next"]').disabled = !M.monthAllowed(M.monthOf(R.addDays(day, 1)), now);
}
function openCard(day, opener) {
  if (!M.isDay(day)) return;
  const c = ensureCard();
  // Another day picked from the grid inside the open sheet: the sheet stays, and so does
  // what opened it.
  const within = c.open;
  cardDay = day;
  selected = day;
  if (!within) cardOpener = opener || document.activeElement;
  if (M.monthOf(day) !== view) go(M.monthOf(day));
  const e = entry(M.monthOf(day));
  if (!e || (!e.data && !e.loading) || (e.data && Date.now() - e.at > FRESH_MS)) load(M.monthOf(day));
  drawCard();
  draw();
  if (within) {
    c.querySelector('.cal-card-scroll').scrollTop = 0;
    monthEl.querySelector(`.cal-day[data-day="${day}"]`)?.focus({ preventScroll: true });
    return;
  }
  c.showModal();
  c.querySelector('[data-card="close"]').focus();
}
function stepCard(n) {
  if (!cardDay) return;
  const day = R.addDays(cardDay, n);
  if (!M.monthAllowed(M.monthOf(day), clock.now())) return;
  cardDay = day;
  selected = day;
  focusDay = day;
  if (M.monthOf(day) !== view) go(M.monthOf(day), n);
  const e = entry(M.monthOf(day));
  if (!e || (!e.data && !e.loading)) load(M.monthOf(day));
  drawCard();
  draw();
}
function closeCard({ restoreFocus = true } = {}) {
  if (!card || !card.open) return;
  card.close();
  cardDay = null;
  card.querySelector('.cal-card-body').innerHTML = '';
  // The grid went with the sheet: next time it opens on today again.
  selected = focusDay = null;
  view = thisMonth();
  draw();
  const from = cardOpener && cardOpener.isConnected && panel.contains(cardOpener) ? cardOpener : cardOpener?.dataset.day && panel.querySelector(`[data-day="${cardOpener.dataset.day}"]`);
  if (restoreFocus) (from || panel.querySelector('.up-next, [data-cal]'))?.focus({ preventScroll: true });
}

/* ---------- time ---------- */
// Every 15 seconds from board.js. The tile is drawn again only when it says something
// else, and never while someone's focus is in it.
function tick() {
  refreshDue();
  if (window.HomeIdle?.isIdle?.()) return;
  if (panel && panel.contains(document.activeElement)) return;
  const parts = upNextParts();
  if (JSON.stringify(parts.sig) !== agendaSig) { draw(); return; }
  if (card && card.open && cardDay === today()) {
    const body = card.querySelector('.cal-card-body');
    if (!card.contains(document.activeElement) || document.activeElement === card.querySelector('[data-card="close"]')) {
      const html = cardHtml(cardDay);
      if (body.innerHTML !== html) body.innerHTML = html;
    }
  }
}
// Back to the current month, no selection, card closed (kiosk idle).
function reset() {
  closeCard({ restoreFocus: false });
  selected = null;
  focusDay = null;
  if (view !== thisMonth()) { view = thisMonth(); }
  gridSig = '';
  draw();
}
// Midnight at home: the mark for today moves; the grid follows into the new month
// on the 1st unless someone had navigated away.
function dayChanged(prevDay) {
  if (prevDay && view === M.monthOf(prevDay)) view = thisMonth();
  if (selected === prevDay) selected = null;
  gridSig = agendaSig = '';
  reload({ force: true });
}

function init() {
  window.addEventListener('home-idle:change', e => {
    const mode = e.detail && e.detail.mode;
    if (mode === 'day' || mode === 'night') reset();
  });
  window.addEventListener('resize', refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
}

window.HomeCalendar = {
  render, tick, reset, refit, reload, dayChanged,
  state: () => ({ view, selected, cardDay, open: !!(card && card.open), months: [...months.keys()] })
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
