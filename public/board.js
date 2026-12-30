/* Today: loads what the board shows, and draws dinner, the water row, the header and the
   menu. The calendar draws itself (calendar.js), and so do the to-dos (todo.js).
   How the tiles look is in tiles.js. Every tap that logs something goes through
   window.HomeRoutine (person.js), so a lost answer is always handled the same way.
   The board only reads counts from /api/routine/board: no supplement name, dose or
   private habit ever reaches this page. */
(() => {
'use strict';
const R = window.BoardRules, HH = window.Household, H = window.HabitRules;
const KIOSK_KEY = 'home-kiosk';
const UNDO_MS = 8000;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => HH.num(n);
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } }
};

/* ---------- clock (the demo and the tests may set it with ?now=) ---------- */
const clock = (() => {
  let offset = 0;
  const p = new URLSearchParams(location.search).get('now');
  if (p && HH.demo) {
    const t = Date.parse(p);
    if (Number.isFinite(t)) offset = t - Date.now();
  }
  return { now: () => new Date(Date.now() + offset), overridden: offset !== 0 };
})();
window.HomeClock = clock;

const kiosk = store.get(KIOSK_KEY) === '1';
document.body.classList.toggle('is-kiosk', kiosk);

const phoneQuery = window.matchMedia('(max-width: 560px)'), wideQuery = window.matchMedia('(min-width: 901px)');
const isPhone = () => phoneQuery.matches && !kiosk;
// 901 px is where Today gets its second column, so turning a tablet draws again.
const layoutMode = () => isPhone() ? 'phone' : wideQuery.matches ? 'wide' : 'upright';

/* ---------- data ---------- */
const data = {
  board: null, boardError: null, boardAt: 0,
  upcoming: null, upcomingError: null, upcomingAt: 0,
  weather: null, weatherAt: 0
};
// After a log finishes, log taps are ignored briefly so an accidental double tap
// on the kitchen screen can't record twice, however fast the server answers.
const COOLDOWN_MS = 800;
let pendingUndo = null, undoTimer = null, lastDay = null, cooldownUntil = 0, logging = false;

async function getJson(url) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: ctrl.signal });
    const type = r.headers.get('content-type') || '';
    // A sign-in page in front of the app answers with a page, not JSON.
    if (r.redirected || !/json/i.test(type)) throw Object.assign(new Error('signin'), { signin: true });
    const body = await r.json();
    if (!r.ok) throw Object.assign(new Error(body.error || `HTTP ${r.status}`), { status: r.status });
    return body;
  } finally { clearTimeout(timer); }
}

function idle() { return !!window.HomeIdle?.isIdle?.(); }

async function loadBoard() {
  try { data.board = await getJson('/api/routine/board'); data.boardError = null; data.boardAt = Date.now(); }
  catch (e) { data.boardError = e.signin ? 'signin' : 'failed'; data.board = null; }
  render();
}
async function loadUpcoming() {
  try { data.upcoming = await getJson('/api/board/upcoming'); data.upcomingError = null; data.upcomingAt = Date.now(); }
  catch (e) { data.upcomingError = e.signin ? 'signin' : 'failed'; data.upcoming = null; }
  render();
}
async function loadWeather(force = false) {
  const maxAge = idle() ? 30 * 60000 : 10 * 60000;
  if (!force && data.weather && Date.now() - data.weatherAt < maxAge) return;
  try { data.weather = await getJson('/api/weather'); data.weatherAt = Date.now(); } catch { /* keep last; header shows -- */ }
  renderTop();
}
// The next event of the quiet screen is only read on the kitchen screen.
function loadAll() { return Promise.all([loadBoard(), kiosk ? loadUpcoming() : null, loadWeather(), window.HomeCalendar?.reload?.()]); }

/* ---------- what the lists say ---------- */
function householdState() {
  try { return window.HomeState?.get?.() || null; } catch { return null; }
}
function mealText(slot) {
  if (!slot) return '';
  if (typeof slot === 'string') return slot.trim();
  if (slot.status === 'skip') return '';
  return String(slot.manual || slot.title || '').trim();
}
function tonight() {
  const st = householdState();
  if (!st || !st.meals) return null;
  const weekday = R.homeParts(clock.now()).weekday;
  const slot = st.meals[weekday] && st.meals[weekday].dinner;
  const text = mealText(slot);
  if (!text || /^open$/i.test(text)) return null;
  const mins = slot && typeof slot === 'object' && Number.isFinite(slot.totalTimeMinutes) ? slot.totalTimeMinutes : null;
  const recipeId = slot && typeof slot === 'object' && Number(slot.recipeId) > 0 ? Number(slot.recipeId) : null;
  return { text, mins, recipeId, url: recipeId ? String(slot.sourceUrl || '') : '' };
}

/* ---------- routine helpers ---------- */
// Whose phone this is, for the order on a phone.
function ownPerson() {
  const p = store.get('home-routine-person');
  return HH.has(p) ? p : 'a';
}
function routineState() { return window.HomeRoutine?.state?.() || { busy: false, uncertain: null, stale: false }; }
function blocked() {
  const s = routineState();
  return !window.HomeRoutine || s.busy || !!s.uncertain || s.stale || !data.board;
}

/* ---------- habits ---------- */
// Each person's habits for today: water, supplements and walks have circles in the water
// row, the others are rows in To do. Private ones arrive without their name.
function habitList(person) {
  const p = data.board && data.board.people && data.board.people[person];
  return p && Array.isArray(p.habits) ? p.habits : [];
}
function habitsState() { return data.board ? 'ready' : data.boardError ? 'error' : 'loading'; }
// Several confirmed supplements read "Supplement 1", "Supplement 2" in board order.
function habitName(h, list) {
  if (h.source !== 'supplement') return h.name;
  const supps = list.filter(x => x.source === 'supplement');
  return supps.length > 1 ? `Supplement ${supps.indexOf(h) + 1}` : 'Supplement';
}
function stepAria(h, name, who) {
  if (h.source === 'water') return `Log ${h.step} ml of water for ${who}`;
  return `Add ${H.stepText(h.step, h.unit)} to ${name} for ${who}`;
}
// A tap without an answer, or habits that couldn't load: said at the top of To do.
function routineAlert() {
  const rs = routineState();
  if (rs.uncertain) return `<div class="hb-alert" role="alert"><span><b>Not confirmed:</b> ${esc(rs.uncertain.label)}. Retrying sends the same request, so it can't log twice.</span><button type="button" data-hb="retry">Retry same check-in</button><button type="button" data-hb="drop">Check what was recorded</button></div>`;
  if (rs.stale) return `<div class="hb-alert" role="alert"><span>Refresh before logging again.</span><button type="button" data-hb="reload">Refresh</button></div>`;
  if (data.boardError) {
    const signin = data.boardError === 'signin';
    return `<div class="hb-alert" role="alert"><span>${signin ? 'Signed out of Home OS. Sign in again to see today’s habits.' : 'Today’s habits couldn’t load. Nothing shown is a guess.'}</span><button type="button" data-hb="${signin ? 'signin' : 'reload'}">${signin ? 'Sign in again' : 'Try again'}</button></div>`;
  }
  return '';
}
// To do is drawn again only when something it shows has changed, so a refresh never
// interrupts a tap or moves the focus.
let todoSig = '';
function renderTodo(root) {
  const alert = root.querySelector('#hb-routine-alert'), html = routineAlert();
  if (alert && alert.innerHTML !== html) alert.innerHTML = html;
  const sig = JSON.stringify([layoutMode(), habitsState(), blocked(), ownPerson(), phoneQuery.matches, HH.people.map(habitList)]);
  if (sig === todoSig && root.querySelector('#top3-people .top3-person, #top3-people .top3-empty')) return;
  todoSig = sig;
  window.HomeTop3?.render?.();
}
/* ---------- dinner and the circles ---------- */
function dinnerTile() {
  const st = householdState(), day = R.homeParts(clock.now()).weekday;
  const slot = st && st.meals && (st.meals[day] || {}).dinner;
  return window.Tiles.dinnerTile({ loading: !st || !st.meals, skipped: !!slot && slot.status === 'skip', t: tonight(), day });
}
function renderWater(root) {
  const host = root.querySelector('#hb-water');
  if (!host || !window.Tiles) return;
  const own = ownPerson(), dis = blocked(), tiles = HH.tiles;
  host.hidden = !tiles.water && !tiles.supplement && !tiles.walks;
  host.closest('.hb-layout').classList.toggle('no-water', host.hidden);
  if (host.hidden) return;
  window.Tiles.water(host, HH.people.sort((a, b) => (b === own) - (a === own)).map(person => {
    const p = data.board && data.board.people && data.board.people[person], name = HH.name(person), list = habitList(person), h = list.find(x => x.source === 'water');
    // One circle for all supplements, taken or not, and never a name: this hangs in the kitchen.
    const supps = list.filter(x => x.source === 'supplement'), taken = supps.filter(x => x.complete).length, next = supps.find(x => !x.complete), many = supps.length > 1;
    const supp = supps.length ? { key: next ? next.key : '', pct: Math.round(taken / supps.length * 100), complete: !next, disabled: dis && !!next, label: next ? `Supplement${many ? 's' : ''} for ${name}, ${many ? `${taken} of ${supps.length} taken. Mark the next one taken` : 'not taken yet. Mark it taken'}` : `Supplement${many ? 's' : ''} for ${name}, ${many ? `all ${supps.length} ` : ''}taken today. Open ${name}'s details` } : null;
    // Late once its time has passed today (the person's page sets it).
    const at = p?.lateAt, now = R.homeParts(clock.now());
    if (supp && next && at && data.board.day === now.day && now.minutes >= Number(at.slice(0, 2)) * 60 + Number(at.slice(3))) { supp.late = true; supp.label = supp.label.replace('. Mark', ', late. Mark'); }
    const w = list.find(x => x.source === 'walks');
    const walks = w ? { key: 'walks', pct: Math.round(w.done / w.target * 100), complete: w.complete, disabled: dis && !w.complete, count: `${w.done}/${w.target}`, label: w.complete ? `Walks for ${name}, all ${w.target} done today. Open ${name}'s details` : `Walks for ${name}, ${w.done} of ${w.target} done. Log the walk after ${w.next.meal}` } : null;
    return { person, name, supp, walks, ring: h ? { key: h.key, pct: Math.round(H.fraction(h) * 100), complete: h.complete, disabled: dis, label: `Water for ${name}, ${H.progressText(h)}. ${stepAria(h, 'Water', name)}` } : null };
  }));
}
// So To do never says "All done" while a supplement is still waiting beside the water.
function supplementLeft(person) { return habitList(person).some(h => h.source === 'supplement' && !h.complete); }
// The other open habits, as tiles.js rows. Finished ones leave the list; their
// Undo is in the message and in the person's details.
function phoneHabits(person) {
  const list = habitList(person), who = HH.name(person);
  return H.splitDone(list).open.filter(h => h.source === 'custom').map(h => {
    const name = habitName(h, list), progress = H.progressText(h);
    return { key: h.key, name, amount: h.kind === 'amount', pct: Math.round(H.fraction(h) * 100), progress, disabled: blocked(), label: h.kind === 'amount' ? stepAria(h, name, who) : h.target > 1 ? `Done once more: ${name} for ${who}, ${progress} so far` : `Done: ${name} for ${who}` };
  });
}
function renderDinner(root) {
  const host = root.querySelector('#hb-dinner-body');
  if (!host) return;
  const html = dinnerTile();
  if (host.dataset.sig !== html) { host.innerHTML = html; host.dataset.sig = html; window.HomeCalendar?.refit?.(); }
}
// The page order is the reading and Tab order, so the tiles move with the layout.
function placeTiles() {
  const dinner = document.querySelector('.hb-dinner'), water = document.querySelector('.hb-water'), left = document.querySelector('.hb-col-a'), todo = document.querySelector('.hb-todo');
  if (!dinner || !water || !left || !todo) return;
  if (layoutMode() === 'wide') { if (dinner.parentElement !== left) left.append(dinner, water); }
  else if (todo.previousElementSibling !== water) { todo.before(dinner); todo.before(water); }
}
function render() {
  const root = document.getElementById('home-board');
  if (!root) return;
  const active = document.activeElement;
  const focusKey = active && root.contains(active) && active.dataset && active.dataset.hb ? `[data-hb="${active.dataset.hb}"]${active.dataset.person ? `[data-person="${active.dataset.person}"]` : ''}${active.dataset.key ? `[data-key="${CSS.escape(active.dataset.key)}"]` : ''}` : null;
  renderTodo(root);
  window.HomeCalendar?.render?.(root.querySelector('.hb-cal'));
  renderDinner(root);
  renderWater(root);
  // Keep keyboard focus on the same control after a refresh.
  if (focusKey && !root.contains(document.activeElement)) root.querySelector(focusKey)?.focus();
  renderTop();
  window.dispatchEvent(new CustomEvent('home-board:rendered'));
}

function renderTop() {
  const host = document.getElementById('hb-top');
  if (!host) return;
  const now = clock.now();
  const p = R.homeParts(now);
  const date = HH.day(p.day, { weekday: 'long', day: 'numeric', month: 'long' });
  const temp = data.weather && Number.isFinite(Number(data.weather.temperatureC ?? data.weather.temperature)) ? `${Math.round(Number(data.weather.temperatureC ?? data.weather.temperature))}°` : '--°';
  host.querySelector('.hb-top-date').textContent = date;
  const title = document.getElementById('wall-date'), phoneDay = document.getElementById('phone-day');
  if (phoneDay) phoneDay.textContent = p.weekday;
  if (title) title.textContent = date;
  host.querySelector('.hb-clock').textContent = R.clockLabel(now);
  host.querySelector('.hb-weather-temp').textContent = temp;
  const icon = host.querySelector('.hb-weather i');
  if (icon) icon.className = `fa-solid ${weatherIcon(data.weather, now)}`;
  const open = host.querySelector('.hb-weather-open');
  if (open) {
    open.querySelector(':scope > i').className = `fa-solid ${weatherIcon(data.weather, now)}`;
    open.querySelector('.hb-open-temp').textContent = temp;
    // Pollen, only when there is enough to matter. It is a forecast for one day, so what
    // was fetched yesterday is not shown.
    const fresh = data.weatherAt && R.homeDay(new Date(data.weatherAt)) === R.homeDay(new Date());
    const pollen = window.Tiles?.pollen(fresh ? data.weather?.pollen : null) || { html: '', said: '' }, spot = open.querySelector('.pt-pollen');
    if (spot.dataset.was !== pollen.html) { spot.innerHTML = pollen.html; spot.dataset.was = pollen.html; }
    spot.hidden = !pollen.html;
    open.setAttribute('aria-label', `Weather, ${temp === '--°' ? 'not loaded' : temp.replace('°', ' degrees')}${pollen.said}`);
  }
}

function weatherIcon(w, now) {
  const c = String((w && w.condition) || '').toLowerCase();
  if (/rain|drizzle|shower/.test(c)) return 'fa-cloud-rain';
  if (/thunder/.test(c)) return 'fa-cloud-bolt';
  if (/snow/.test(c)) return 'fa-snowflake';
  if (/fog|mist|haze/.test(c)) return 'fa-smog';
  if (/clear|sun/.test(c)) return R.isNight(now) || R.homeParts(now).hour >= 18 || R.homeParts(now).hour < 7 ? 'fa-moon' : 'fa-sun';
  return 'fa-cloud';
}
window.HomeBoardWeatherIcon = weatherIcon;

/* ---------- actions ---------- */
function showUndo(text, undoFn, { warn = false } = {}) {
  const el = document.getElementById('hb-undo');
  if (!el) return;
  clearTimeout(undoTimer);
  pendingUndo = undoFn || null;
  el.classList.toggle('is-warn', warn);
  el.innerHTML = `<span>${esc(text)}</span>${undoFn ? '<button type="button" data-hb="undo">Undo</button>' : ''}`;
  el.hidden = false;
  undoTimer = setTimeout(() => { el.hidden = true; pendingUndo = null; }, undoFn ? UNDO_MS : 4000);
}
async function log(person, fields, label, { undoable = true, row = null } = {}) {
  if (!window.HomeRoutine || logging || Date.now() < cooldownUntil) return;
  logging = true;
  let out;
  const gone = window.Tiles?.leaving(row);
  try { out = await window.HomeRoutine.log(person, fields, label); await gone; }
  finally { logging = false; cooldownUntil = Date.now() + COOLDOWN_MS; }
  todoSig = ''; // whatever happened, redraw the tapped row from the server's answer
  await loadBoard();
  if (!out || out.status === 'blocked') { showUndo('Finish the open check-in first.', null, { warn: true }); return; }
  if (out.status === 'uncertain') { showUndo(`Not confirmed: ${label}. Use Retry above.`, null, { warn: true }); return; }
  if (out.status === 'refused') { showUndo(out.code === 409 ? 'Not saved: it changed on another device. The board is refreshed.' : 'Not saved.', null, { warn: true }); return; }
  if (out.status === 'noop') { showUndo(`Already recorded: ${label}.`); return; }
  const ev = out.result && out.result.event;
  if (!undoable || !ev) { showUndo(`${cap(label)} saved.`); return; }
  const day = data.board ? data.board.expectedDay : ev.day;
  const needsRevision = ev.type === 'supplement' || ev.type === 'walk';
  showUndo(`${cap(label)} saved.`, async () => {
    const res = await window.HomeRoutine.log(person, { undoes: ev.id, ...(needsRevision ? { expectedRevision: ev.id, expectedDay: day } : {}) }, `undo ${label}`, true);
    await loadBoard();
    showUndo(res && (res.status === 'saved' || res.status === 'noop') ? 'Undone.' : 'Undo not confirmed. Open their card to check.', null, { warn: !(res && (res.status === 'saved' || res.status === 'noop')) });
  });
}
function onClick(e) {
  if (window.HomeIdle?.guardActive?.()) { e.preventDefault(); e.stopPropagation(); return; }
  const b = e.target.closest('[data-hb]');
  if (!b) return;
  if (b.disabled) return;
  const a = b.dataset.hb, person = b.dataset.person;
  const p = person && data.board && data.board.people[person];
  if (a === 'undo') { const fn = pendingUndo; pendingUndo = null; document.getElementById('hb-undo').hidden = true; if (fn) fn(); return; }
  if (a === 'retry') { window.HomeRoutine?.retry().then(loadBoard); return; }
  if (a === 'drop') { window.HomeRoutine?.drop().then(loadBoard); return; }
  if (a === 'details') { window.HomeRoutine?.open?.(person, b); return; }
  if (a === 'reload') { window.HomeRoutine?.refresh?.(); loadAll(); return; }
  if (a === 'signin') { location.reload(); return; }
  if (!p || blocked()) return;
  const day = data.board.expectedDay, name = HH.name(person);
  if (a === 'habit') {
    const list = habitList(person), h = list.find(x => x.key === b.dataset.key);
    if (!h || h.complete && h.kind === 'check') return;
    // A phone row that this tap finishes folds away before the list is redrawn.
    const row = h.kind === 'check' && H.fraction({ ...h, done: h.done + 1 }) >= 1 ? b : null;
    if (h.source === 'water') { log(person, { type: 'water', amountMl: h.step }, `${h.step} ml water for ${name}`); return; }
    if (h.source === 'supplement') { log(person, { type: 'supplement', supplementId: h.handle, status: 'taken', expectedRevision: h.revision ?? null, expectedDay: day }, `${habitName(h, list).toLowerCase()} for ${name}`, { row }); return; }
    if (h.source === 'walks') { if (h.next) log(person, { type: 'walk', meal: h.next.meal, expectedRevision: h.next.revision ?? null, expectedDay: day }, `walk after ${h.next.meal} for ${name}`); return; }
    const what = h.private ? 'private habit' : h.name;
    if (h.kind === 'check') { log(person, { type: 'habit', habitId: h.handle, expectedDay: day }, `${what} for ${name}`, { row }); return; }
    log(person, { type: 'habit', habitId: h.handle, amount: h.step, expectedDay: day }, `${H.stepText(h.step, h.private ? null : h.unit)} of ${what} for ${name}`);
  }
}
/* ---------- the menu, and pinning this device as the kitchen screen ---------- */
function appsMenu() {
  const tabs = [['today', 'Today', 'fa-house'], ['food', 'Meals', 'fa-utensils'], ['pantry', 'Pantry', 'fa-jar'], ['shopping', 'Shopping', 'fa-cart-shopping']];
  return `${kiosk ? '<button type="button" role="menuitem" data-apps="quiet"><i class="fa-solid fa-moon" aria-hidden="true"></i>Quiet screen</button><div class="hb-menu-sep" role="separator"></div>' + tabs.map(([id, label, icon]) => `<button type="button" role="menuitem" data-apps="tab" data-tab="${id}"><i class="fa-solid ${icon}" aria-hidden="true"></i>${label}</button>`).join('') + '<div class="hb-menu-sep" role="separator"></div>' : ''}${themeHtml(true)}<div class="hb-menu-sep" role="separator"></div>
    <button type="button" role="menuitem" data-apps="settings"><i class="fa-solid fa-gear" aria-hidden="true"></i>Home settings</button>
    <button type="button" role="menuitemcheckbox" aria-checked="${kiosk}" data-apps="pin"><i class="fa-solid ${kiosk ? 'fa-square-check' : 'fa-square'} hb-check" aria-hidden="true"></i>Use this device as the kitchen screen</button>
    <p class="hb-menu-note">${kiosk ? 'On: goes quiet after 2 minutes, hides private views and updates itself when idle.' : 'For a tablet on the wall. Turn it on from the home screen app there. Leave it off on phones.'}</p>`;
}
function setupTop() {
  const host = document.getElementById('hb-top');
  if (!host) return;
  host.innerHTML = `<span class="hb-top-date"></span><span class="hb-clock" aria-label="Time"></span><span class="hb-weather"><i class="fa-solid fa-cloud" aria-hidden="true"></i><span class="hb-weather-temp">--°</span></span>${kiosk ? '' : '<button type="button" class="hb-weather-open" data-top="weather" aria-expanded="false" aria-controls="weather-status"><span class="pt-pollen" aria-hidden="true" hidden></span><i class="fa-solid fa-cloud" aria-hidden="true"></i><span class="hb-open-temp">--°</span></button>'}`;
  const wrap = document.getElementById('hb-apps-wrap');
  if (wrap) {
    wrap.innerHTML = `<button type="button" class="hb-pill" id="hb-apps" aria-haspopup="menu" aria-expanded="false" aria-controls="hb-apps-menu"><i class="fa-solid ${kiosk ? 'fa-grip' : 'fa-ellipsis'}" aria-hidden="true"></i><span${kiosk ? '' : ' class="hb-sr"'}>${kiosk ? 'Apps' : 'Board options'}</span></button><div class="hb-apps-menu" id="hb-apps-menu" role="menu" hidden>${appsMenu()}</div>`;
    const btn = wrap.querySelector('#hb-apps'), menu = wrap.querySelector('#hb-apps-menu');
    const close = (focus) => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
    btn.onclick = () => { const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) menu.querySelector('[data-apps=quiet], [data-theme-pick][aria-checked=true]')?.focus(); };
    wrap.onkeydown = e => { if (e.key === 'Escape' && !menu.hidden) close(true); };
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(false); });
    menu.onclick = e => {
      const b = e.target.closest('[data-apps]'); if (!b) return;
      if (b.dataset.apps === 'quiet') { close(false); window.HomeIdle?.enter?.(); return; }
      if (b.dataset.apps === 'settings') { location.href = '/settings'; return; }
      if (b.dataset.apps === 'tab') { close(false); window.switchTab?.(b.dataset.tab); return; }
      if (b.dataset.apps === 'pin') {
        const on = !kiosk;
        if (on && !window.confirm('Use this device as the shared kitchen screen? It will go quiet when idle and hide private views. Do this on the kitchen tablet only.')) return;
        if (on) store.set(KIOSK_KEY, '1'); else store.del(KIOSK_KEY);
        location.reload();
      }
    };
  }
  host.onclick = e => {
    // The header's weather opens the full card above the board.
    const w = e.target.closest('[data-top=weather]');
    if (!w) return;
    const on = document.body.classList.toggle('is-weather-open');
    w.setAttribute('aria-expanded', String(on));
    const card = document.querySelector('.weather-card');
    if (card && card.classList.contains('is-open') !== on) window.toggleWeatherCard?.();
    if (on) window.scrollTo({ top: 0, behavior: 'instant' });
  };
}

/* ---------- theme ---------- */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
// Auto follows the device. The home has a default (Settings), and each device can choose
// its own. index.html's first script reads the same, so the page never starts wrong.
const THEME_KEY = 'home-theme', THEMES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
const themeFrom = v => (THEMES.some(([id]) => id === v) ? v : HH.theme);
let theme = themeFrom(store.get(THEME_KEY));
// `menu` for the board's menu, whose items need menu roles; the phone's person page has plain buttons.
function themeHtml(menu) {
  const where = `Colours on this ${menu ? 'screen' : 'phone'}`;
  return `<div class="theme-pick" role="group" aria-label="${where}"><span class="theme-label" aria-hidden="true">${where}</span><span class="theme-seg">${THEMES.map(([id, label]) => `<button type="button" data-theme-pick="${id}" ${menu ? 'role="menuitemradio" aria-checked' : 'aria-pressed'}="${theme === id}">${label}</button>`).join('')}</span>${menu && kiosk ? '<p class="hb-menu-note" id="theme-night" hidden>Stays dark until morning, then Light.</p>' : ''}</div>`;
}
function setTheme(next, keep = true) {
  theme = themeFrom(next);
  if (keep) store.set(THEME_KEY, theme);
  for (const b of document.querySelectorAll('[data-theme-pick]')) b.setAttribute(b.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed', String(b.dataset.themePick === theme));
  applyTheme();
}
// Dark also on the kitchen screen when it is woken at night, whatever was picked.
function applyTheme() {
  const night = !!window.HomeIdle?.nightWake?.();
  const dark = theme === 'dark' || (theme === 'auto' && darkQuery.matches) || night;
  document.body.classList.toggle('dark', dark);
  const wait = document.getElementById('theme-night'); if (wait) wait.hidden = !(night && theme === 'light'); // or Light would seem to do nothing
  const meta = document.querySelector('meta[name=theme-color]');
  // Standby: match the photo's top edge, so iPadOS may draw its status bar to suit.
  const quiet = window.HomeIdle?.isIdle?.() && window.HomeIdle.mode();
  if (meta && quiet) { meta.content = quiet === 'night' ? '#000000' : '#33454f'; return; }
  if (meta) meta.content = dark ? '#12142b' : '#fbfaf7';
}

/* ---------- init ---------- */
function init() {
  const root = document.getElementById('home-board');
  if (!root || !R) return;
  setupTop();
  root.addEventListener('click', onClick, true);
  document.getElementById('hb-undo')?.addEventListener('click', onClick);
  window.addEventListener('home-routine:changed', () => { render(); if (!routineState().busy) loadBoard(); });
  window.addEventListener('home-state:changed', () => render());
  darkQuery.addEventListener?.('change', applyTheme);
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-theme-pick]'); if (b) setTheme(b.dataset.themePick); });
  window.addEventListener('storage', e => { if (e.key === THEME_KEY || e.key === null) setTheme(store.get(THEME_KEY), false); }); // another tab of this browser
  new MutationObserver(applyTheme).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  window.addEventListener('home-idle:change', applyTheme);
  let mode = layoutMode();
  window.addEventListener('resize', () => { const now = layoutMode(); if (now !== mode) { mode = now; placeTiles(); applyTheme(); render(); window.HomeTop3?.load?.(); } });
  placeTiles();
  applyTheme();
  render();
  loadAll();
  lastDay = R.homeDay(clock.now());
  // Clock every 15 s; refresh cadences slow down while idle.
  setInterval(() => {
    renderTop();
    const day = R.homeDay(clock.now());
    if (day !== lastDay) { const prev = lastDay; lastDay = day; window.HomeCalendar?.dayChanged?.(prev); loadAll(); }
    if (document.visibilityState !== 'visible') return;
    const quiet = idle();
    if (Date.now() - data.boardAt > (quiet ? 5 : 1) * 60000 && !routineState().busy && !document.querySelector('dialog[open]')) loadBoard();
    if (kiosk && Date.now() - data.upcomingAt > (quiet ? 15 : 5) * 60000) loadUpcoming();
    loadWeather();
    // Finished events, and when the calendar is read again (calendar.js).
    window.HomeCalendar?.tick?.();
    renderWater(root); // a supplement turns late by the clock
  }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadAll(); });
}

window.HomeBoard = {
  getJson,
  phoneHabits,
  supplementLeft,
  redrawDinner: () => { const root = document.getElementById('home-board'); if (root) renderDinner(root); },
  habitsState,
  ownPerson,
  snapshot: () => ({ board: data.board, boardError: data.boardError, boardAt: data.boardAt, upcoming: data.upcoming, upcomingError: data.upcomingError, weather: data.weather, tonight: tonight() }),
  reload: loadAll,
  applyTheme,
  themeHtml,
  isPhone,
  kiosk
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
