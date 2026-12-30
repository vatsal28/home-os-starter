/* The page itself: the four tabs, the lists and how they are saved, recipes, the weather
   card and the messages at the bottom. Loaded after the shared rules and before the files
   that draw each tab. The functions here are global on purpose: the buttons in index.html
   and the other files call them by name. */
const HH = window.Household;
/* ---------- what is known ---------- */
let state = { meals: {}, shopping: [], pantry: [], chores: [] };
let mealPrefs = { veg: false, fast: false, highProtein: false, cookable: false };
let recipeDb = { query: '', loading: false, loadingMore: false, recipes: [], daily: [], error: '', ideasLoading: false, ideasError: '', total: 0, offset: 0, limit: 12, hasMore: false, knowsProtein: false };
let recipeDbSearchTimer = null;
let pendingRecipeDelete = null;
let weatherSummary = { loading: false, error: '', data: null };
let pantrySearchQuery = '';
let pantryEditCategoryChoice = 'auto';
let selectedPantryCategory = 'veggies';
const PANTRY_CATEGORIES = [
    { id: 'veggies', label: 'Veggies', icon: 'fa-leaf', keywords: ['tomato','potato','onion','garlic','carrot','capsicum','pepper','spinach','palak','lettuce','cabbage','cauliflower','broccoli','beans','peas','cucumber','okra','bhindi','aubergine','eggplant','mushroom','courgette','zucchini','beetroot','radish','veg'] },
    { id: 'fruits', label: 'Fruits', icon: 'fa-apple-whole', keywords: ['apple','banana','orange','berry','berries','blueberry','strawberry','raspberry','grape','mango','kiwi','pear','peach','plum','melon','watermelon','pineapple','lemon','lime','avocado','cherry','fruit'] },
    { id: 'protein', label: 'Protein', icon: 'fa-egg', keywords: ['chicken','fish','salmon','tuna','prawn','egg','tofu','tempeh','soy','lentil','dal','chickpea','chana','rajma','kidney bean','protein'] },
    { id: 'dairy', label: 'Dairy', icon: 'fa-cheese', keywords: ['milk','cheese','paneer','yogurt','yoghurt','curd','skyr','kefir','cream','butter','ghee','buttermilk','mozzarella','cheddar','parmesan','ricotta','mascarpone'] },
    { id: 'grains', label: 'Grains', icon: 'fa-wheat-awn', keywords: ['rice','atta','flour','pasta','noodle','noodles','oats','cereal','quinoa','couscous','rava','semolina','poha','dalia','grain','bread','batter','idly','dosa'] },
    { id: 'herbs', label: 'Herbs', icon: 'fa-seedling', keywords: ['fresh coriander','coriander leaves','cilantro','parsley','basil','mint','rosemary','thyme','dill','chives','sage','curry leaves','bay leaves','oregano','kasuri methi','fenugreek leaves'] },
    { id: 'spices', label: 'Spices & Condiments', icon: 'fa-mortar-pestle', keywords: ['masala','spice','turmeric','haldi','cumin','jeera','coriander','dhaniya','paprika','cinnamon','cardamom','elaichi','clove','chilli powder','garam','seasoning','chilli','chili','ginger','salt','tea','coffee','vinegar','stock cube','bouillon'] },
    { id: 'sauces', label: 'Sauces', icon: 'fa-bottle-droplet', keywords: ['sauce','ketchup','mayo','mayonnaise','mustard','chutney','pickle','relish','dressing','dip','salsa','soy sauce','hot sauce','peri','sriracha','tabasco','pesto','jam','honey','paste'] }
];
let shoppingQuery = '';
let pantryEditReturnFocus = null;

/* ---------- reading and saving the lists ---------- */
const L = window.HomeLastLists, ANSWER_MS = 8000;
const homeToday = () => L.day(Date.now());
// What is on screen: `text` is the server's own answer it was drawn from, `at` when
// that came, and `copy` says it is the one kept from last time (lastLists.js). Until
// the server has answered once, a copy can be read and ticked, nothing else.
const lists = { text: '', at: 0, copy: false, late: false, why: '' };
const listsReady = () => lists.at > 0;

async function fetchState({ background = false } = {}) {
    // Reading the planner never confirms a write. Keep save feedback independent.
    if (fetchState.loading) return;
    fetchState.loading = true;
    const epoch = householdSave.epoch, ctrl = new AbortController();
    // A weak signal can leave a request hanging for ever, and Try again with it.
    const timer = setTimeout(() => ctrl.abort(), ANSWER_MS);
    fetchState.asked = !background;
    renderListStatus();
    let response = null;
    try {
        // A sign-in page lives on another site: left alone it looks like no answer.
        response = await fetch('/api/state', { signal: ctrl.signal, redirect: 'manual', cache: 'no-store' });
        if (!response.ok || L.reason({ response }) === 'signin') throw new Error();
        const text = await response.text(), next = JSON.parse(text);
        // A save that finished while this was loading is newer than this answer.
        if (epoch === householdSave.epoch) {
            const news = text !== fetchState.lastApplied;
            adoptState(next, text, news);
            if (news) { renderAll(); fetchWeatherSummary(); }
        }
        lists.why = '';
    } catch {
        // An answer cut off half way is no answer.
        lists.why = L.reason({ online: navigator.onLine, response: response && !(response.ok && L.reason({ response }) !== 'signin') ? response : null });
        if (!listsReady()) window.dispatchEvent(new Event('home-state:changed'));
    } finally {
        clearTimeout(timer);
        fetchState.loading = false;
        renderListStatus();
    }
}

// A device sends what changed, never its whole copy of the household
// (server/lists.js). The answer is what is saved now, with everyone's changes.
// `text` is kept for next time as it came, before this device's ticks go over it.
function adoptState(next, text, news = true) {
    Object.assign(lists, { text, at: Date.now(), copy: false, why: '' });
    L.save(localStorage, text, lists.at);
    fetchState.lastApplied = text;
    if (news) layOut(next);
}
function layOut(next) {
    state = next;
    L.dropPassedMeals(state, homeToday());
    overlayTicks();
}
// The same lists again without what this page did to them.
function layOutAgain() { if (lists.text) layOut(JSON.parse(lists.text)); }

// Before the first answer. `lastApplied` stays empty, so any answer replaces it.
function showCopy() {
    const kept = L.load(localStorage, Date.now());
    if (!kept) return;
    Object.assign(lists, { text: kept.text, at: kept.at, copy: true });
    layOut(JSON.parse(kept.text));
    // The other files draw parts of this, so it waits for them.
    document.addEventListener('DOMContentLoaded', () => { if (lists.copy) renderAll(); renderListStatus(); });
    // Most answers come before anyone could read this.
    setTimeout(() => { lists.late = true; renderListStatus(); }, 1500);
}
// A change that isn't a tick, while all there is is a copy: say why not.
function copyOnly() {
    if (!lists.copy) return '';
    fetchState({ background: true });
    return L.onlyTicks(lists.why);
}

// One message for every list, on every tab.
function renderListStatus() {
    const banner = document.getElementById('planner-status'), words = banner.querySelector('span'), retry = banner.querySelector('button');
    const stuck = ticksStuck && pendingTicks.length, busy = !!fetchState.loading && fetchState.asked;
    const text = L.message({ why: lists.why, at: lists.at, now: Date.now(), waiting: stuck ? pendingTicks.length : 0, changes: pendingTicks.some(t => t.undo), late: lists.copy && lists.late }) || (listsReady() ? '' : 'Loading…');
    if (!text && document.activeElement === retry) document.getElementById('app-header-title').focus({ preventScroll: true });
    if (words.textContent !== text) words.textContent = text;
    banner.hidden = !text;
    banner.dataset.why = lists.why;
    retry.hidden = !lists.why;
    const label = lists.why === 'signin' ? 'Sign in' : busy ? 'Trying…' : 'Try again';
    if (retry.textContent !== label) retry.textContent = label;
    retry.toggleAttribute('aria-disabled', busy && lists.why !== 'signin');
    renderTickNote();
}
function retryLists() {
    // The page itself has to be asked for: that is what leads to signing in (sw.js).
    if (lists.why === 'signin') { location.href = '/?signin=1'; return; }
    flushTicks();
    fetchState();
}

// A page left open: yesterday's dinner goes at midnight, and lists too old to trust go too.
let listsDay = homeToday();
function keepListsHonest() {
    const today = homeToday();
    if (today !== listsDay) { listsDay = today; if (listsReady() && L.dropPassedMeals(state, today)) renderAll(); renderListStatus(); }
    if (listsReady() && lists.why && !L.usable(lists.at, Date.now())) {
        Object.assign(lists, { text: '', at: 0, copy: false }); fetchState.lastApplied = ''; L.drop(localStorage);
        state = { ...state, meals: {}, shopping: [], pantry: [] };
        renderAll(); renderListStatus();
    }
}

// Returns { ok: true, results } once the server has answered, or
// { ok: false, refused, message }. `refused` means the server said no and
// nothing changed. Otherwise there was no answer: it may have saved, and
// sending the same ops again is safe.
async function householdSave(ops, { quiet = false } = {}) {
    const no = quiet ? '' : copyOnly(); // only ticks are sent quietly
    if (no) return { ok: false, refused: true, copy: true, message: no };
    const syncInd = document.getElementById('sync-indicator');
    if (!quiet) syncInd.innerHTML = '<i class="fa-solid fa-rotate animate-spin text-muted"></i> <span class="text-muted">Saving</span>';
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 12000);
    let result;
    try {
        const res = await fetch('/api/household', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ops }),
            redirect: 'manual',
            signal: ctrl.signal
        });
        const data = await res.json(); // a sign-in page is not an answer
        if (res.ok && data.ok) {
            householdSave.epoch++;
            adoptState(data.state, JSON.stringify(data.state));
            renderListStatus(); // the server has answered
            result = { ok: true, results: data.results };
        } else {
            result = { ok: false, refused: res.status < 500, message: data.error || 'Not saved.' };
        }
    } catch {
        result = { ok: false, refused: false, message: 'Not confirmed. Check your connection.' };
    } finally {
        clearTimeout(timer);
    }
    if (!quiet) syncInd.innerHTML = result.ok
        ? '<span class="sync-dot"></span><span class="">Saved</span>'
        : '<i class="fa-solid fa-circle-xmark text-danger"></i> <span class="text-danger">Not saved</span>';
    return result;
}
householdSave.epoch = 0;

// One change with its outcome: `done(results, retried)` returns the message and
// the ops that undo it. Without an answer nothing on screen changes, and Retry
// sends the same ops. On a retry, "gone" or "exists" is most likely our own
// first try, saved with its answer lost.
async function saveChange(ops, what, done, retried = false) {
    const out = await householdSave(ops);
    if (!out.ok) {
        if (out.refused) { showToast(out.message, { duration: 5000 }); fetchState({ background: true }); }
        else showToast(`Not confirmed: ${what}`, { duration: 10000, action: { label: 'Retry', run: () => saveChange(ops, what, done, true) } });
        return out;
    }
    renderAll();
    const { message, undo, batch } = done(out.results, retried);
    showToast(message, undo && undo.length ? { duration: 6000, undo: () => undoChange(undo) } : {});
    if (batch) showToast.batch = batch;
    return out;
}

async function undoChange(ops) {
    const out = await householdSave(ops);
    if (out.ok) { renderAll(); showToast('Undone'); return; }
    if (out.refused) { showToast('Undo skipped: it was changed on another device', { duration: 5000 }); fetchState({ background: true }); return; }
    showToast('Undo not confirmed', { duration: 10000, action: { label: 'Retry', run: () => undoChange(ops) } });
}

// Unique across phones: two taps in the same millisecond must not share an id.
const newItemId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

// ---------- shopping ticks that work without a signal ----------
// A tick is kept on this device first, then sent. Until the server answers it
// stays in this queue, laid over whatever the server says, and Shopping says so.
// `tried` is stored before each send: from then on the server may have saved it,
// even if no answer came, so its Undo has to be sent as well. That Undo waits
// here too ({ undo: true }), so it can't be lost or claimed too early.
// `tick` names this device and the item, and `n` only grows. The server notes
// what each tick really took off the list, so an Undo sent hours later can't bring
// back something another person bought (server/shoppingTicks.js).
const TICKS_KEY = 'home-shopping-ticks';
let pendingTicks = (() => {
    try { const v = JSON.parse(localStorage.getItem(TICKS_KEY) || '[]'); return Array.isArray(v) ? v.filter(t => t && t.item && t.item.name) : []; } catch { return []; }
})();
const DEVICE = (() => {
    const made = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    try { const had = localStorage.getItem('home-device'); if (had) return had; localStorage.setItem('home-device', made); } catch { /* private mode: new on each visit */ }
    return made;
})();
let lastN = pendingTicks.reduce((n, t) => Math.max(n, t.n || 0), 0);
const stamp = t => { lastN = Math.max(lastN + 1, Date.now()); return { ...t, tick: `${DEVICE}:${t.item.id}`.slice(0, 200), n: lastN }; };
let ticksStuck = false;
const sameItem = (a, b) => String(a.id) === String(b.id);

function storeTicks() {
    try { localStorage.setItem(TICKS_KEY, JSON.stringify(pendingTicks)); } catch { /* private mode: kept in this page only */ }
}

// One entry per item: the last thing you did to it is what gets sent.
function queueTick(tick) {
    Object.assign(tick, stamp(tick));
    pendingTicks = [...pendingTicks.filter(t => !sameItem(t.item, tick.item)), tick];
    storeTicks();
    overlayTicks();
}

function overlayTicks() {
    if (!pendingTicks.length) return;
    const ticked = pendingTicks.filter(t => !t.undo);
    state.shopping = (state.shopping || []).filter(item => !ticked.some(t => sameItem(t.item, item)));
    pendingTicks.filter(t => t.undo).forEach(putBack);
}

function putBack({ item, at }) {
    const name = String(item.name).trim().toLowerCase();
    if (state.shopping.some(i => sameItem(i, item) || String(i.name).trim().toLowerCase() === name)) return;
    state.shopping.splice(at, 0, item);
}

function renderTickNote() {
    const note = document.getElementById('shopping-offline');
    if (!note) return;
    // The message at the top counts them too when there is one.
    const n = pendingTicks.length, show = ticksStuck && n > 0 && !lists.why, what = pendingTicks.some(t => t.undo) ? 'change' : 'tick';
    note.hidden = !show;
    const text = show ? `${n} ${what}${n === 1 ? '' : 's'} saved on this device, not confirmed yet. ${navigator.onLine ? 'Home OS isn’t answering.' : 'No connection.'}` : '';
    const el = note.querySelector('span');
    if (el.textContent !== text) el.textContent = text;
}

function flushTicks() {
    if (!pendingTicks.length) return Promise.resolve();
    if (flushTicks.running) return flushTicks.running;
    const sending = pendingTicks.slice(0, 30), refused = []; // each is at most two changes; the server takes 60
    sending.forEach(t => { t.tried = true; });
    storeTicks();
    const send = async ticks => {
        const out = await householdSave(ticks.flatMap(t => !t.undo ? [{ op: 'shopping.remove', id: t.item.id, tick: t.tick, n: t.n }]
            : [{ op: 'shopping.untick', id: t.item.id, tick: t.tick, n: t.n, at: t.at },
                // `want`: not only undone but asked for by name, so it has to be there.
                ...(t.want ? [{ op: 'shopping.add', item: { id: t.item.id, name: t.item.name }, at: t.at }] : [])]), { quiet: true });
        let at = 0;
        if (out.ok) for (const t of ticks) { t.gone = !!t.undo && !t.want && out.results[at].status === 'gone'; at += t.want ? 2 : 1; }
        return out;
    };
    // By entry, not by item: what was tapped meanwhile replaced its entry and stays.
    const settle = ticks => { pendingTicks = pendingTicks.filter(t => !ticks.includes(t)); storeTicks(); };
    flushTicks.running = (async () => {
        let out = await send(sending);
        if (out.ok) settle(sending);
        // A refusal saved none of them: go one at a time and drop only the culprit.
        else if (out.refused) for (const t of sending) {
            if (sending.length > 1) out = await send([t]);
            if (!out.ok && !out.refused) break;
            if (out.refused) { t.refused = true; refused.push(t); }
            settle([t]);
        }
        ticksStuck = !out.ok && !out.refused;
        if (refused.length) {
            const names = refused.slice(0, 2).map(t => displayName(t.item.name)).join(' and ') + (refused.length > 2 ? ` and ${refused.length - 2} more` : '');
            showToast(`Home OS couldn’t change ${names}`, { duration: 6000 });
            fetchState.lastApplied = 'stale';
            fetchState({ background: true });
        }
        // Drawn from the answer itself now that these no longer lie over it: it also
        // carries the other phone's changes.
        if (out.ok) { layOutAgain(); renderAll(); }
        const bought = sending.filter(t => t.gone);
        if (bought.length) showToast(bought.length === 1 ? `${displayName(bought[0].item.name)} was already off the list` : `${bought.length} were already off the list`, { duration: 5000 });
    })().finally(() => {
        flushTicks.running = null;
        renderListStatus();
        // Anything ticked while that was on its way.
        if (!ticksStuck && pendingTicks.length) flushTicks();
    });
    return flushTicks.running;
}

/* ---------- weather ---------- */
// The times in a forecast are the clock at home, so they are read as text.
const rainMm = mm => `${mm > 0 && mm < 10 ? Number(mm.toFixed(1)) : Math.round(mm)} mm`; // the backup service says how much rain, not how likely
function rainSummary(data) {
    const hours = Array.isArray(data?.hourly) ? data.hourly : [];
    const known = key => hours.map(h => h[key]).filter(Number.isFinite), chance = known('precipitationProbability'), amounts = known('precipitationMm');
    if (chance.length) return `${Math.round(Math.max(...chance))}%`;
    return amounts.length ? rainMm(amounts.reduce((a, b) => a + b, 0)) : '--';
}
// Which sky the card shows (css/starter.css draws it) and which icon.
function sky(condition, time, windKph) {
    const c = String(condition || '').toLowerCase(), hour = Number(String(time || '').slice(11, 13));
    if (/thunder/.test(c)) return ['storm', 'fa-cloud-bolt'];
    if (/snow|freezing/.test(c)) return ['snow', 'fa-snowflake'];
    if (/rain|drizzle|shower|sleet/.test(c)) return ['rain', 'fa-cloud-rain'];
    if (/fog|mist|haze/.test(c)) return ['fog', 'fa-smog'];
    if (time && (hour >= 21 || hour < 6)) return ['night', 'fa-moon'];
    if (Number(windKph) >= 40) return ['wind', 'fa-wind'];
    return /clear/.test(c) ? ['clear', 'fa-sun'] : ['cloud', 'fa-cloud'];
}
function toggleWeatherCard() {
    const card = document.querySelector('.weather-card'), open = card.classList.toggle('is-open');
    document.getElementById('weather-toggle').setAttribute('aria-expanded', String(open));
}
function renderHourlyWeather(data) {
    const el = document.getElementById('today-hourly-weather'), hours = Array.isArray(data?.hourly) ? data.hourly.slice(0, 5) : [];
    el.hidden = !hours.length;
    el.innerHTML = hours.map(h => {
        const rain = Number.isFinite(h.precipitationProbability) ? `${Math.round(h.precipitationProbability)}%` : Number.isFinite(h.precipitationMm) ? rainMm(h.precipitationMm) : '';
        return `<div class="weather-hour-card"><div class="weather-hour-time">${escapeHtml(String(h.time || '').slice(11, 16))}</div><div class="weather-hour-icon"><i class="fa-solid ${sky(h.condition, h.time, h.windKph)[1]}" aria-hidden="true"></i><span class="sr-only">${escapeHtml(h.condition || '')}</span></div><div class="weather-hour-temp">${Number.isFinite(h.temperatureC) ? `${Math.round(h.temperatureC)}°` : '--'}</div><div class="weather-hour-rain">${rain}</div></div>`;
    }).join('');
}
function renderWeatherSummary() {
    const { data, error, loading } = weatherSummary, card = document.querySelector('.weather-card');
    if (!card) return;
    document.getElementById('weather-retry').hidden = !error;
    const shown = error ? null : data, look = shown ? sky(shown.condition, shown.observedAt, shown.windKph) : ['', 'fa-cloud'];
    card.dataset.sky = look[0];
    document.getElementById('today-weather-condition').innerHTML = `<i class="fa-solid ${look[1]}" aria-hidden="true"></i>`;
    document.getElementById('today-weather-temp').textContent = shown ? `${Math.round(shown.temperatureC)}°` : '--°';
    document.getElementById('today-weather-meta').textContent = error || (shown ? [shown.condition, shown.location].filter(Boolean).join(' in ') : loading ? 'Loading weather…' : '');
    document.getElementById('today-rain-value').textContent = shown ? rainSummary(shown) : '--';
    document.getElementById('today-wind-value').textContent = shown ? `${Math.round(shown.windKph)} km/h` : '--';
    // Pollen is only forecast in Europe. Elsewhere there is nothing to say, so nothing is.
    const pollen = shown?.pollen, known = !!pollen && pollen.indexText !== 'Unknown';
    document.getElementById('weather-pollen').hidden = !known;
    document.getElementById('today-pollen-count').textContent = known ? pollen.indexText : '';
    const note = document.getElementById('today-pollen-note');
    note.textContent = known ? pollen.kind || '' : ''; note.hidden = !note.textContent;
    renderHourlyWeather(shown);
    document.getElementById('weather-credit').textContent = shown ? { 'met-norway': 'Weather from MET Norway (CC BY 4.0)', 'open-meteo': 'Weather from Open-Meteo (CC BY 4.0)' }[shown.source] || '' : '';
}
async function fetchWeatherSummary() {
    Object.assign(weatherSummary, { loading: true, error: '' });
    renderWeatherSummary();
    try {
        const res = await fetch('/api/weather', { cache: 'no-store' });
        if (!res.ok) throw new Error();
        weatherSummary.data = await res.json();
    } catch { weatherSummary.error = 'Weather unavailable'; } finally {
        weatherSummary.loading = false;
        renderWeatherSummary();
    }
}

/* ---------- tabs ---------- */
const APP_TABS = ['today', 'food', 'pantry', 'shopping'];
const TAB_TITLES = { today: 'Today', food: 'Meals', pantry: 'Pantry', shopping: 'Shopping' };
let currentTab = 'today';

function resolveInitialTab() {
    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get('tab') || localStorage.getItem('home-os-tab') || 'today';
    return APP_TABS.includes(requestedTab) ? requestedTab : 'today';
}

function rememberTab(tabId) {
    localStorage.setItem('home-os-tab', tabId);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tabId);
    url.searchParams.delete('view');
    window.history.replaceState({}, '', url);
}

// The save indicator speaks only about saves. Loading and refreshing stay silent. A save
// shows "Saving", then "Saved" for a moment. A failure stays until the next success.
(() => {
    const el = document.getElementById('sync-indicator');
    if (!el || !window.MutationObserver) return;
    let saving = false, timer = 0;
    new MutationObserver(() => {
        const text = el.textContent.trim();
        clearTimeout(timer);
        if (/^Saving/.test(text)) {
            saving = !!window.HomeUpdate?.hasWrites?.();
            el.dataset.sync = saving ? 'saving' : 'idle';
        } else if (/Saved/.test(text)) {
            el.dataset.sync = saving ? 'saved' : 'idle';
            if (saving) timer = setTimeout(() => { el.dataset.sync = 'idle'; }, 2500);
            saving = false;
        } else {
            el.dataset.sync = 'error';
            saving = false;
        }
    }).observe(el, { childList: true, subtree: true, characterData: true });
})();

// Text enlargement can grow the bar. Keep the dock, toasts and page
// clearance aligned without feeding the measurement back into its minimum.
if (window.ResizeObserver) {
    new ResizeObserver(([entry]) => {
        const bar = entry.target;
        const height = bar.offsetHeight - parseFloat(getComputedStyle(bar).paddingBottom);
        const root = document.documentElement.style;
        if (height && matchMedia('(max-width: 1023px)').matches) root.setProperty('--nav-h', height + 'px');
        else root.removeProperty('--nav-h');
    }).observe(document.getElementById('bottom-nav'));
}

// Preserve the reading position on each section, not across unrelated lists.
const sectionScroll = new Map();
document.getElementById('bottom-nav').addEventListener('click', event => {
    if (event.detail === 0 && event.target.closest('.nav-button')) {
        document.getElementById('app-header-title').focus({ preventScroll: true });
    }
});
function switchTab(tabId, { persist = true } = {}) {
    if (!APP_TABS.includes(tabId)) tabId = 'today';
    const before = currentTab, changing = before !== tabId;
    if (changing) sectionScroll.set(currentTab, window.scrollY);
    currentTab = tabId;
    if (persist) rememberTab(tabId);
    document.body.setAttribute('data-view', tabId);

    // Hidden panels are inert too, so Tab never lands on an off-screen control.
    document.querySelectorAll('.tab-content').forEach(el => {
        el.classList.add('hidden');
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
    });
    const panel = document.getElementById(`tab-${tabId}`);
    panel.classList.remove('hidden');
    panel.removeAttribute('inert');
    panel.removeAttribute('aria-hidden');

    APP_TABS.forEach(t => {
        const btn = document.getElementById(`btn-tab-${t}`);
        btn.classList.toggle('is-active', t === tabId);
        btn.setAttribute('aria-current', t === tabId ? 'page' : 'false');
    });

    // The page title lives in the app header, so there is one title per screen
    // instead of a header pill plus a per-tab heading.
    document.body.dataset.tab = tabId;
document.getElementById('app-header-title').textContent = TAB_TITLES[tabId];
    document.querySelectorAll('[data-header-sub]').forEach(el => {
        el.classList.toggle('hidden', el.dataset.headerSub !== tabId);
    });
    document.querySelectorAll('[data-header-actions]').forEach(el => {
        const on = el.dataset.headerActions === tabId;
        el.classList.toggle('hidden', !on);
        el.toggleAttribute('inert', !on);
    });

    if (tabId === 'food') ensureRecipeDbLoaded();
    if (changing) window.scrollTo({ top: sectionScroll.get(tabId) || 0, behavior: 'instant' });
    if (changing) window.Rooms?.enter(panel, before, tabId);
}

// Today and Meals read the lists through this, never a copy.
window.HomeState = {
    get: () => listsReady() ? state : null, // null: nothing is known yet, which isn't the same as empty
    failed: () => !!lists.why && !listsReady(), // the message at the top says why
};

function renderAll() {
    window.dispatchEvent(new Event('home-state:changed'));
    renderWeatherSummary();
    renderFoodTab();
    renderPantryTab();
    renderShoppingTab();
    switchTab(currentTab, { persist: false });
    ensureRecipeDbLoaded();
}

function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    }[char]));
}

function titleCase(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').replace(/\p{L}[\p{L}'’.-]*/gu, word => {
        if (word.length <= 2 && word === word.toUpperCase()) return word;
        return word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase();
    });
}

function displayName(value) {
    return titleCase(value) || String(value || '');
}

/* ---------- recipes ---------- */
// Phones keep the filters behind the search. How many are on always shows.
function toggleRecipeFilters() {
    const open = document.getElementById('meals-all').toggleAttribute('data-filters');
    document.getElementById('recipe-filter-toggle').setAttribute('aria-expanded', String(open));
}

const RECIPE_FILTERS = ['veg', 'fast', 'highProtein', 'cookable'];
function renderMealPrefButtons() {
    for (const f of RECIPE_FILTERS) { const b = document.getElementById(`meal-filter-${f}`); if (b) { b.classList.toggle('is-active', mealPrefs[f]); b.setAttribute('aria-pressed', String(mealPrefs[f])); } }
    // Nobody can filter on a number that no recipe has.
    const protein = document.getElementById('meal-filter-highProtein');
    if (protein) protein.hidden = !recipeDb.knowsProtein && !mealPrefs.highProtein;
    const on = RECIPE_FILTERS.filter(k => mealPrefs[k]).length, toggle = document.getElementById('recipe-filter-toggle');
    if (toggle) { toggle.querySelector('span').textContent = on || ''; toggle.setAttribute('aria-label', on ? `Filters, ${on} on` : 'Filters'); }
}

async function addPantryMissingToShopping(encodedMissing) {
    let missing = [];
    try { missing = JSON.parse(decodeURIComponent(encodedMissing)); } catch (e) { return; }
    if (!Array.isArray(missing)) return;
    const ops = missing.map(name => String(name || '').trim()).filter(Boolean).slice(0, 50)
        .map((name, at) => ({ op: 'shopping.add', item: { id: newItemId() + at, name }, at }));
    if (!ops.length) return;
    const no = copyOnly();
    if (no) { showToast(no, { duration: 5000 }); return; }
    await reclaimTicks(ops.map(op => op.item.name));
    await saveChange(ops, 'adding to shopping', results => {
        const mine = new Set(ops.map(op => String(op.item.id))); // also ours when a retry finds them there
        const seen = new Set(); // one name sent twice comes back as the same item
        const added = results.filter(x => mine.has(String(x.item.id)) && !seen.has(String(x.item.id)) && seen.add(String(x.item.id)));
        return added.length
            ? { message: `Added ${added.length} to shopping`, undo: added.map(x => ({ op: 'shopping.remove', id: x.item.id })) }
            : { message: 'Already on shopping list' };
    });
}

function renderRecipeCard(recipe) { return recipe ? Rooms.recipeTile(recipe) : ''; }

// Redraws only when something changed, and puts focus back on the same button of
// the same recipe: a background refresh used to drop it.
function setCards(el, html) {
    if (setCards.last.get(el) === html) return;
    const a = document.activeElement, card = el.contains(a) && a.closest('.recipe-card');
    const id = card && card.dataset.recipeId, cls = card && a.classList[0];
    el.innerHTML = html;
    setCards.last.set(el, html);
    if (id && cls) [...el.querySelectorAll('.recipe-card')].find(c => c.dataset.recipeId === id)?.querySelector(`.${cls}`)?.focus({ preventScroll: true });
}
setCards.last = new WeakMap();

function renderDailyRecipeIdeas() {
    const el = document.getElementById('today-recipe-ideas');
    if (!el) return;
    setCards(el, recipeDb.ideasLoading && !recipeDb.daily.length
        ? '<p class="meta-copy py-2">Looking for ideas…</p>'
        : recipeDb.ideasError
            ? `<p class="t-label font-bold text-danger py-2">${escapeHtml(recipeDb.ideasError)}</p>`
            : recipeDb.daily.length
                ? `<div class="daily-idea-grid">${recipeDb.daily.map(renderRecipeCard).join('')}</div>`
                : '<p class="meta-copy py-2">No ideas yet. Add a recipe under All recipes.</p>');
}

function renderRecipePagination() {
    const el = document.getElementById('recipe-db-pagination');
    if (!el) return;
    const shown = recipeDb.recipes.length;
    const total = Number(recipeDb.total || shown || 0);
    if (!shown && !recipeDb.loading && !recipeDb.error) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    el.classList.toggle('hidden', !shown);
    const label = total ? `Showing ${shown} of ${total} recipes` : `Showing ${shown} recipes`;
    el.innerHTML = `
        <p class="recipe-count-label">${escapeHtml(label)}</p>
        ${recipeDb.hasMore ? `<button type="button" class="recipe-load-more" onclick="loadMoreRecipeDbResults()" ${recipeDb.loadingMore ? 'disabled' : ''}>${recipeDb.loadingMore ? '<i class="fa-solid fa-rotate animate-spin"></i> Loading…' : 'Load more recipes'}</button>` : ''}
    `;
}

function renderRecipeDbResults() {
    const el = document.getElementById('recipe-db-results');
    if (!el) return;
    if (recipeDb.loading && !recipeDb.recipes.length) {
        renderRecipePagination();
        setCards(el, `
            <div class="recipe-card space-y-3" aria-label="Loading recipes">
                <span class="skeleton-line h-3 w-24"></span>
                <span class="skeleton-line h-5 w-4/5"></span>
                <span class="skeleton-line h-3 w-2/3"></span>
            </div>
            <div class="recipe-card space-y-3" aria-label="Loading recipes">
                <span class="skeleton-line h-3 w-20"></span>
                <span class="skeleton-line h-5 w-3/4"></span>
                <span class="skeleton-line h-3 w-1/2"></span>
            </div>
        `);
        return;
    }
    if (recipeDb.error) {
        renderRecipePagination();
        setCards(el, `<p class="t-label font-bold text-danger py-2">${escapeHtml(recipeDb.error)}</p>`);
        return;
    }
    if (!recipeDb.recipes.length) {
        renderRecipePagination();
        setCards(el, `
            <div class="card-default empty-state recipe-empty-state p-5 text-center space-y-3">
                <span class="empty-state-glyph">🍲</span>
                <h3 class="t-body font-bold text-ink">Nothing matched.</h3>
                <p class="muted-copy">Try a shorter word, or see what the pantry covers.</p>
                <div class="flex flex-wrap justify-center gap-2">
                    <button type="button" onclick="clearRecipeFilters()" class="recipe-chip">Clear filters</button>
                    <button type="button" onclick="showCookableRecipes()" class="recipe-chip is-active">What can we cook now?</button>
                </div>
            </div>
        `);
        return;
    }
    setCards(el, recipeDb.recipes.map(renderRecipeCard).join(''));
    renderRecipePagination();
}

// A new or changed recipe, from recipeEdit.js.
async function recipeSaved(recipe) {
    recipeDb.daily = [];
    await loadRecipeDbResults();
    refreshDailyRecipeIdeas(true);
    window.HomeMeals?.draw?.();
    return recipe;
}

function findRecipeById(recipeId) {
    const id = Number(recipeId);
    return (recipeDb.recipes || []).find(recipe => Number(recipe.id) === id)
        || (recipeDb.daily || []).find(recipe => Number(recipe.id) === id)
        || window.HomeRecipe?.get(id) // opened from the plan, so in neither list
        || null;
}

// ---------- Plan-recipe sheet (Recipes -> meal plan) ----------
let planSheet = { recipeId: null, day: null, mealType: null };

function openPlanSheet(recipeId, event) {
    if (event) event.stopPropagation();
    const recipe = findRecipeById(recipeId);
    if (!recipe) { showToast('Could not load that recipe'); return; }
    const targets = HomeMealPlan.planTargets(homeToday());
    planSheet = {
        recipeId: Number(recipeId),
        day: targets[1].day,
        mealType: HomeMealPlan.defaultMealType(recipe)
    };
    rememberOpener(recipeId);
    document.getElementById('plan-sheet-error').textContent = '';
    renderPlanSheet();
    const backdrop = document.getElementById('plan-sheet-backdrop');
    if (backdrop) backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('plan-sheet-confirm')?.focus(), 0);
}

function closePlanSheet(event) {
    if (event && event.target !== event.currentTarget) return;
    const backdrop = document.getElementById('plan-sheet-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    document.body.style.overflow = '';
    planSheet = { recipeId: null, day: null, mealType: null };
    returnFocus();
}

function setPlanSheetDay(day) {
    planSheet.day = day;
    renderPlanSheet();
}

function setPlanSheetMeal(mealType) {
    planSheet.mealType = mealType;
    renderPlanSheet();
}

function renderPlanSheet() {
    if (!planSheet.recipeId) return;
    const recipe = findRecipeById(planSheet.recipeId);
    const title = document.getElementById('plan-sheet-title');
    if (title) title.textContent = displayName(recipe?.title || 'Recipe');
    const targets = HomeMealPlan.planTargets(homeToday());
    const daysEl = document.getElementById('plan-sheet-days');
    if (daysEl) {
        daysEl.innerHTML = targets.map(t => `
            <button type="button" role="radio" aria-checked="${t.day === planSheet.day}" class="plan-chip ${t.day === planSheet.day ? 'is-active' : ''}" onclick="setPlanSheetDay('${t.day}')">${escapeHtml(t.label)}</button>
        `).join('');
    }
    const mealsEl = document.getElementById('plan-sheet-meals');
    if (mealsEl) {
        mealsEl.innerHTML = HomeMealPlan.MEAL_TYPES.map(meal => `
            <button type="button" role="radio" aria-checked="${meal === planSheet.mealType}" class="plan-chip ${meal === planSheet.mealType ? 'is-active' : ''}" onclick="setPlanSheetMeal('${meal}')">${meal.charAt(0).toUpperCase() + meal.slice(1)}</button>
        `).join('');
    }
    const currentSlot = state.meals?.[planSheet.day]?.[planSheet.mealType] || '';
    planSheet.shown = currentSlot;
    const occupant = HomeMealPlan.slotSummary(currentSlot);
    const replacesEl = document.getElementById('plan-sheet-replaces');
    if (replacesEl) {
        const isSame = currentSlot && typeof currentSlot === 'object' && Number(currentSlot.recipeId) === Number(planSheet.recipeId);
        replacesEl.classList.toggle('hidden', !occupant || isSame);
        replacesEl.innerHTML = occupant && !isSame ? `<i class="fa-solid fa-rotate"></i> Replaces: <strong>${escapeHtml(displayName(occupant))}</strong>` : '';
    }
    const label = document.getElementById('plan-sheet-confirm-label');
    if (label) label.textContent = `Plan for ${HomeMealPlan.describePlanTarget(planSheet.day, planSheet.mealType, homeToday())}`;
}

async function confirmPlanSheet() {
    const { recipeId, day, mealType, shown } = planSheet;
    const recipe = findRecipeById(recipeId);
    const button = document.getElementById('plan-sheet-confirm');
    if (!recipe || !day || !mealType) { closePlanSheet(); return; }
    if (button.disabled) return;
    const newSlot = recipeToSlot(recipe, mealType);
    const phrase = HomeMealPlan.describePlanTarget(day, mealType, homeToday());
    const error = document.getElementById('plan-sheet-error');
    error.textContent = '';
    button.disabled = true;
    // `shown` is what the sheet said it replaces; if someone changed it since, ask again.
    const out = await householdSave([{ op: 'meal.set', day, mealType, slot: newSlot, expect: shown || '' }]);
    button.disabled = false;
    const stillOpen = planSheet.recipeId === recipeId;
    if (!out.ok) {
        if (out.refused && !out.copy) await fetchState({ background: true });
        if (!stillOpen) { showToast(`Not planned for ${phrase}`, { duration: 5000 }); return; }
        renderPlanSheet();
        error.textContent = out.copy ? out.message : out.refused ? `${out.message} Check it, then plan again.` : `${out.message} Your plan is still here, so you can try again.`;
        button.focus();
        return;
    }
    if (stillOpen) closePlanSheet();
    renderAll();
    const same = out.results[0].status === 'exists';
    showToast(same ? `Already planned for ${phrase}` : `Planned for ${phrase}`, same ? {} : {
        duration: 6000,
        undo: () => undoChange([{ op: 'meal.set', day, mealType, slot: shown || '', expect: newSlot }])
    });
}

function openRecipeDeletePopup(recipeId, planned = '') {
    const recipe = findRecipeById(recipeId);
    if (!recipe) return;
    pendingRecipeDelete = { id: Number(recipe.id), title: displayName(recipe.title || 'this recipe') };
    const modal = document.getElementById('recipe-delete-modal');
    const copy = document.getElementById('recipe-delete-modal-copy');
    const button = document.getElementById('recipe-delete-confirm');
    if (copy) copy.textContent = `${planned ? `${planned}. ` : ''}Remove “${pendingRecipeDelete.title}” from your recipes? This can’t be undone.${planned ? ' The plan keeps only its name.' : ''}`;
    if (button) {
        button.disabled = false;
        button.textContent = 'Delete';
    }
    if (modal) {
        rememberOpener(recipeId);
        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        // Cancel, not Delete: Enter must never delete by accident.
        modal.querySelector('.recipe-delete-cancel').focus();
    }
}

function closeRecipeDeletePopup() {
    pendingRecipeDelete = null;
    const modal = document.getElementById('recipe-delete-modal');
    if (!modal || !modal.classList.contains('is-open')) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    returnFocus();
}

async function confirmRecipeDelete() {
    if (!pendingRecipeDelete?.id) return;
    const recipeId = Number(pendingRecipeDelete.id);
    const button = document.getElementById('recipe-delete-confirm');
    if (button) {
        button.disabled = true;
        button.textContent = 'Deleting…';
    }
    try {
        const res = await fetch(`/api/recipes/${recipeId}`, { method: 'DELETE' });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || 'delete failed');
        }
        recipeDb.recipes = (recipeDb.recipes || []).filter(recipe => Number(recipe.id) !== recipeId);
        recipeDb.daily = (recipeDb.daily || []).filter(recipe => Number(recipe.id) !== recipeId);
        recipeDb.total = Math.max(0, Number(recipeDb.total || 0) - 1);
        renderRecipeDbResults();
        renderDailyRecipeIdeas();
        closeRecipeDeletePopup();
        showToast('Recipe deleted');
    } catch (e) {
        if (button) {
            button.disabled = false;
            button.textContent = 'Delete';
        }
        showToast('Could not delete recipe');
    }
}

async function askRecipes(params) {
    const res = await fetch(`/api/recipes?${new URLSearchParams(params)}`);
    if (!res.ok) throw new Error('recipes failed');
    return res.json();
}

// A failed lookup tries again by itself: after 2, 5 and 15 seconds, then every 30.
function retryRecipes(key, load) {
    const t = retryRecipes[key] = retryRecipes[key] || { tries: 0 };
    clearTimeout(t.timer);
    t.timer = setTimeout(load, [2000, 5000, 15000, 30000][Math.min(t.tries++, 3)]);
}
retryRecipes.done = key => { clearTimeout(retryRecipes[key]?.timer); delete retryRecipes[key]; };

// One idea for each meal of the day, never the same twice, and only what the food choices
// in Settings allow. Searching and All recipes still show everything.
async function refreshDailyRecipeIdeas(force = false) {
    if (!force && recipeDb.daily.length) { renderDailyRecipeIdeas(); return; }
    const mine = refreshDailyRecipeIdeas.ask = (refreshDailyRecipeIdeas.ask || 0) + 1;
    recipeDb.ideasLoading = true;
    recipeDb.ideasError = '';
    renderDailyRecipeIdeas();
    try {
        const daily = [];
        for (const mealType of HomeMealPlan.MEAL_TYPES) {
            const { recipes } = await askRecipes({ mealType, ideas: '1', limit: '100' });
            const fits = recipes.filter(r => r.mealType.split(',').includes(mealType) && !daily.some(d => d.id === r.id));
            if (fits.length) daily.push(fits[Math.floor(Math.random() * Math.min(fits.length, 12))]);
        }
        if (mine !== refreshDailyRecipeIdeas.ask) return; // a newer request is on its way
        recipeDb.daily = daily;
        retryRecipes.done('ideas');
        refreshDailyRecipeIdeas.day = homeToday();
    } catch (e) {
        if (mine !== refreshDailyRecipeIdeas.ask) return;
        recipeDb.ideasError = 'Could not load recipe ideas. Trying again…';
        retryRecipes('ideas', () => refreshDailyRecipeIdeas(true));
    } finally {
        if (mine === refreshDailyRecipeIdeas.ask) { recipeDb.ideasLoading = false; renderDailyRecipeIdeas(); }
    }
}

async function loadRecipeDbResults({ append = false } = {}) {
    const mine = loadRecipeDbResults.ask = (loadRecipeDbResults.ask || 0) + 1;
    if (append) recipeDb.loadingMore = true;
    else {
        recipeDb.loading = true;
        recipeDb.offset = 0;
        recipeDb.total = 0;
        recipeDb.hasMore = false;
        recipeDb.recipes = [];
    }
    recipeDb.error = '';
    renderRecipeDbResults();
    try {
        const query = recipeDb.query.trim();
        const offset = append ? recipeDb.recipes.length : 0;
        const params = { mealType: 'dinner', limit: String(recipeDb.limit), offset: String(offset) };
        if (query) params.q = query;
        if (mealPrefs.veg) params.veg = '1';
        if (mealPrefs.highProtein) params.highProtein = '1';
        if (mealPrefs.cookable) params.cookable = '1';
        if (mealPrefs.fast) params.maxMinutes = '30';
        const data = await askRecipes(params);
        if (mine !== loadRecipeDbResults.ask) return; // a newer search is on its way
        retryRecipes.done('list');
        const nextRecipes = data.recipes || [];
        recipeDb.recipes = append ? [...recipeDb.recipes, ...nextRecipes] : nextRecipes;
        recipeDb.total = Number(data.total || recipeDb.recipes.length || 0);
        recipeDb.offset = Number(data.offset || offset || 0);
        recipeDb.hasMore = Boolean(data.hasMore);
        recipeDb.knowsProtein = Boolean(data.knowsProtein);
        renderMealPrefButtons();
    } catch (e) {
        if (mine !== loadRecipeDbResults.ask) return;
        if (append) showToast('Couldn’t load more recipes', { duration: 5000, action: { label: 'Retry', run: loadMoreRecipeDbResults } });
        else {
            recipeDb.error = 'Could not load recipes. Trying again…';
            retryRecipes('list', () => loadRecipeDbResults());
        }
    } finally {
        if (mine === loadRecipeDbResults.ask) {
            recipeDb.loading = false;
            recipeDb.loadingMore = false;
            renderRecipeDbResults();
        }
    }
}

function loadMoreRecipeDbResults() {
    if (recipeDb.loading || recipeDb.loadingMore || !recipeDb.hasMore) return;
    loadRecipeDbResults({ append: true });
}

function handleRecipeDbSearch(query) {
    recipeDb.query = query;
    renderRecipeDbResults();
    if (recipeDbSearchTimer) clearTimeout(recipeDbSearchTimer);
    recipeDbSearchTimer = setTimeout(() => loadRecipeDbResults(), 220);
}

function clearRecipeFilters() {
    mealPrefs = { veg: false, fast: false, highProtein: false, cookable: false };
    recipeDb.query = '';
    const input = document.getElementById('recipe-db-search');
    if (input) input.value = '';
    renderMealPrefButtons();
    loadRecipeDbResults();
}

// From "Nothing matched": the recipes the pantry already covers.
function showCookableRecipes() {
    clearRecipeFilters();
    toggleMealPref('cookable');
}

function ensureRecipeDbLoaded() {
    renderFoodTab();
    // One at a time, and with only a copy to show the next try is already set: every
    // failure makes the following one wait longer.
    const soon = key => lists.copy && retryRecipes[key];
    if (!recipeDb.recipes.length && !recipeDb.loading && !soon('list')) loadRecipeDbResults();
    if (refreshDailyRecipeIdeas.day !== homeToday() ? !recipeDb.ideasLoading && !soon('ideas') : false) refreshDailyRecipeIdeas(true);
}

function renderFoodTab() {
    renderMealPrefButtons();
    renderDailyRecipeIdeas();
    renderRecipeDbResults();
}

/* ---------- pantry ---------- */
function normalizePantryName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ');
}

function pantryItemKey(name) {
    return normalizePantryName(name).toLowerCase();
}

function ensurePantry() {
    if (!Array.isArray(state.pantry)) state.pantry = [];
    state.pantry = state.pantry.filter(item => item && item.name);
    return state.pantry;
}

function findPantryItem(name) {
    const key = pantryItemKey(name);
    return ensurePantry().find(item => pantryItemKey(item.name) === key);
}

async function addPantryItemFromQuery() {
    const name = normalizePantryName(pantrySearchQuery);
    if (!name) return;
    const typed = pantrySearchQuery;
    const id = `pantry-${newItemId()}`;
    await saveChange([{ op: 'pantry.add', id, name }], `adding ${displayName(name)}`, ([result]) => {
        // Anything typed while it saved stays.
        if (pantrySearchQuery === typed) {
            pantrySearchQuery = '';
            const input = document.getElementById('pantry-search-input');
            if (input) input.value = '';
        }
        selectedPantryCategory = pantryCategoryId(result.item);
        renderPantryTab();
        const shown = displayName(result.item.name);
        return result.item.id !== id
            ? { message: `${shown} is already in the pantry` }
            : { message: `Added ${shown} to pantry`, undo: [{ op: 'pantry.remove', id: result.item.id }] };
    });
}

function handlePantrySearchKeydown(event) {
    if (event.key !== 'Enter') return;
    const query = pantrySearchQuery.trim();
    if (!query || findPantryItem(query)) return;
    event.preventDefault();
    addPantryItemFromQuery();
}

function renderPantryEditCategoryGrid() {
    const grid = document.getElementById('pantry-edit-category-grid');
    const hidden = document.getElementById('pantry-edit-category');
    const autoLabel = document.getElementById('pantry-edit-auto-label');
    if (!grid) return;
    const itemId = document.getElementById('pantry-edit-id')?.value;
    const item = ensurePantry().find(entry => String(entry.id) === String(itemId));
    const draftName = normalizePantryName(document.getElementById('pantry-edit-name')?.value || item?.name || '');
    const derived = pantryCategoryById(derivePantryCategoryId({ name: draftName })).label;
    if (hidden) hidden.value = pantryEditCategoryChoice;
    if (autoLabel) autoLabel.textContent = pantryEditCategoryChoice === 'auto' ? `Auto: ${derived}` : 'Manual override';
    const options = [{ id: 'auto', label: `Auto${derived ? ` (${derived})` : ''}` }, ...PANTRY_CATEGORIES.map(category => ({ id: category.id, label: category.label }))];
    grid.innerHTML = options.map(option => `
        <button type="button" onclick="setPantryEditCategory('${option.id}')" class="pantry-edit-category-chip ${pantryEditCategoryChoice === option.id ? 'is-active' : ''}" aria-pressed="${pantryEditCategoryChoice === option.id ? 'true' : 'false'}">
            ${escapeHtml(option.label)}
        </button>
    `).join('');
}

function setPantryEditCategory(categoryId) {
    pantryEditCategoryChoice = categoryId === 'auto' ? 'auto' : pantryCategoryById(categoryId).id;
    renderPantryEditCategoryGrid();
}

function closePantryEditSheet(event) {
    if (event && event.target?.id !== 'pantry-edit-backdrop') return;
    const backdrop = document.getElementById('pantry-edit-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    document.body.style.overflow = '';
    if (pantryEditReturnFocus?.isConnected) pantryEditReturnFocus.focus({preventScroll: true});
    pantryEditReturnFocus = null;
}

function editPantryItemName(id) {
    const item = ensurePantry().find(entry => String(entry.id) === String(id));
    if (!item) return;
    const backdrop = document.getElementById('pantry-edit-backdrop');
    const idInput = document.getElementById('pantry-edit-id');
    const nameInput = document.getElementById('pantry-edit-name');
    const title = document.getElementById('pantry-edit-title');
    if (!backdrop || !idInput || !nameInput) return;
    pantryEditReturnFocus = document.activeElement;
    idInput.value = item.id;
    document.getElementById('pantry-edit-quantity').value = item.quantity || '';
    document.getElementById('pantry-edit-error').textContent = '';
    nameInput.value = item.name;
    if (title) title.textContent = item.name;
    pantryEditCategoryChoice = pantryCategoryById(item.categoryOverride).id === item.categoryOverride ? item.categoryOverride : 'auto';
    renderPantryEditCategoryGrid();
    backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => nameInput.focus(), 0);
}

async function savePantryEdit(event) {
    event.preventDefault();
    const id = document.getElementById('pantry-edit-id')?.value;
    const nextName = normalizePantryName(document.getElementById('pantry-edit-name')?.value || '');
    if (!id || !nextName) return;
    const error = document.getElementById('pantry-edit-error');
    const submit = document.querySelector('#pantry-edit-sheet [type=submit]');
    if (submit.disabled) return;
    error.textContent = '';
    submit.disabled = true;
    const out = await householdSave([{ op: 'pantry.update', id, name: nextName, quantity: document.getElementById('pantry-edit-quantity').value, categoryOverride: pantryEditCategoryChoice === 'auto' ? '' : pantryCategoryById(pantryEditCategoryChoice).id }]);
    submit.disabled = false;
    if (!out.ok) { error.textContent = out.message; return; }
    closePantryEditSheet();
    renderAll();
}

async function markPantryFinished(id) {
    const at = ensurePantry().findIndex(entry => String(entry.id) === String(id));
    if (at < 0) return;
    const item = state.pantry[at], name = displayName(item.name);
    await saveChange([{ op: 'pantry.remove', id: item.id }], `removing ${name}`, ([result], retried) => result.status === 'gone' && !retried
        ? { message: `${name} was already gone` }
        : { message: `Removed ${name}`, undo: [{ op: 'pantry.restore', item: result.item || item, at: result.at ?? at }] });
}

let movedBatch = [];
async function markPantryToBuy(id) {
    const at = ensurePantry().findIndex(entry => String(entry.id) === String(id));
    if (at < 0) return;
    const item = state.pantry[at], name = displayName(item.name), shoppingId = newItemId();
    const no = copyOnly();
    if (no) { showToast(no, { duration: 5000 }); return; }
    await reclaimTicks([item.name]);
    await saveChange([{ op: 'pantry.tobuy', id: item.id, shoppingId }], `moving ${name}`, ([result], retried) => {
        const ours = (state.shopping || []).some(i => String(i.id) === String(shoppingId));
        const listed = ours || (state.shopping || []).some(i => pantryItemKey(i.name) === pantryItemKey(item.name));
        if (result.status === 'gone' && !(retried && listed)) return { message: `${name} was already gone` };
        const back = [
            { op: 'pantry.restore', item: result.item || item, at: result.at ?? at },
            ...(ours ? [{ op: 'shopping.remove', id: shoppingId }] : [])
        ];
        // Several swiped while the message still shows are one message, and one
        // Undo brings them all back. Last out, first back, so each lands where it was.
        movedBatch = movedBatch.length && showToast.batch === movedBatch ? [back, ...movedBatch] : [back];
        return { message: movedBatch.length === 1 ? `Moved ${name} to shopping` : `Moved ${movedBatch.length} to shopping`, undo: movedBatch.flat(), batch: movedBatch };
    });
}

function pantryMatchesSearch(item, query) {
    const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const haystack = [
        item.name,
        item.quantity
    ].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token));
}

function handlePantrySearch(value) {
    pantrySearchQuery = String(value || '');
    renderPantryTab({ now: true });
}

function clearPantrySearch() {
    pantrySearchQuery = '';
    const input = document.getElementById('pantry-search-input');
    if (input) input.value = '';
    renderPantryTab({ now: true });
}

function derivePantryCategoryId(item) {
    const name = pantryItemKey(item?.name || '');
    // Nut/seed butters are spreads, not dairy products.
    if (name.includes('peanut butter') || name.includes('almond butter') || name.includes('cashew butter')) return 'spices';
    const category = PANTRY_CATEGORIES.find(entry => (entry.keywords || []).some(keyword => name.includes(keyword)));
    return category ? category.id : 'spices';
}

function pantryCategoryId(item) {
    const override = String(item?.categoryOverride || '').trim().toLowerCase();
    if (PANTRY_CATEGORIES.some(category => category.id === override)) return override;
    return derivePantryCategoryId(item);
}

function pantryCategoryById(id) {
    return PANTRY_CATEGORIES.find(category => category.id === id) || PANTRY_CATEGORIES[0];
}

function handlePantryCategory(id) {
    selectedPantryCategory = pantryCategoryById(id).id;
    renderPantryTab({ now: true });
}

function pantryCategoryButtons(items) {
    const counts = Object.fromEntries(PANTRY_CATEGORIES.map(category => [category.id, 0]));
    items.forEach(item => {
        counts[pantryCategoryId(item)] = (counts[pantryCategoryId(item)] || 0) + 1;
    });
    if (!PANTRY_CATEGORIES.some(category => category.id === selectedPantryCategory)) selectedPantryCategory = PANTRY_CATEGORIES[0].id;
    return PANTRY_CATEGORIES
        .map(category => `
            <button onclick="handlePantryCategory('${category.id}')" class="pantry-category-tab ${selectedPantryCategory === category.id ? 'is-active' : ''}" aria-pressed="${selectedPantryCategory === category.id ? 'true' : 'false'}">
                <i class="fa-solid ${escapeHtml(category.icon || 'fa-jar')}"></i>
                <span class="pantry-category-label">${escapeHtml(category.label)}</span>
                <span class="pantry-category-count">${counts[category.id] || 0}</span>
            </button>
        `).join('');
}

const pantryRow = (item, category = '') => Rooms.pantryRow(item, String(item.quantity || '').trim(), category);

function renderPantryTab(how) {
    // A row is under a finger or folding away. What someone types or picks draws at once.
    if (!how?.now && window.Tiles?.hold(renderPantryTab, 'pantry')) return;
    const container = document.getElementById('pantry-list-container');
    if (!container) return;
    if (!listsReady()) { container.innerHTML = ''; return; }
    const pantry = ensurePantry().filter(item => !window.Rooms?.leaving(item.id));
    const pantryCountLabel = document.getElementById('pantry-count-label');
    if (pantryCountLabel) pantryCountLabel.textContent = `${pantry.length} item${pantry.length === 1 ? '' : 's'}`;
    if (!pantry.length) {
        container.innerHTML = `
            <div class="card-default empty-state p-6 text-center space-y-2">
                <span class="empty-state-glyph">🥫</span>
                <h3 class="t-body font-bold text-ink">Nothing in the pantry yet.</h3>
                <p class="muted-copy">Add what you have, and recipes will say what is missing.</p>
            </div>
        `;
        return;
    }
    const query = pantrySearchQuery.trim(), grouped = !query && !!window.Rooms?.wide(); // room for every group at once
    const visiblePantry = query ? pantry.filter(item => pantryMatchesSearch(item, query)) : pantry;
    const hasExactMatch = query ? Boolean(findPantryItem(query)) : true;
    if (!PANTRY_CATEGORIES.some(category => category.id === selectedPantryCategory)) selectedPantryCategory = PANTRY_CATEGORIES[0].id;
    const selectedCategory = pantryCategoryById(selectedPantryCategory);
    // A search looks everywhere; the categories come back when it is cleared.
    const pantryItems = query ? visiblePantry : visiblePantry.filter(item => pantryCategoryId(item) === selectedPantryCategory);
    container.innerHTML = `
        ${query ? `
            <div class="card-muted p-3 flex items-center justify-between gap-3">
                <p class="meta-copy"><b>${visiblePantry.length}</b> match${visiblePantry.length === 1 ? '' : 'es'} for “${escapeHtml(query)}”</p>
                <button onclick="clearPantrySearch()" class="t-label font-black text-green px-2 py-1">Clear</button>
            </div>
        ` : ''}
        ${query && !hasExactMatch ? `
            <button type="button" onclick="addPantryItemFromQuery()" class="card-default pantry-inline-add p-3 w-full flex items-center gap-2 text-left">
                <span class="pantry-inline-add-icon"><i class="fa-solid fa-plus"></i></span>
                <span class="meta-copy font-black text-ink">Add “${escapeHtml(query)}” to pantry</span>
            </button>
        ` : ''}
        ${query && !visiblePantry.length ? '' : `
        <div class="pantry-browser">
            ${query || grouped ? '' : `<nav class="pantry-category-list" aria-label="Pantry categories">
                ${pantryCategoryButtons(visiblePantry)}
            </nav>`}
            <div class="pantry-items-stack${grouped ? ' is-grouped' : ''}">
                ${grouped ? Rooms.pantryGroups(PANTRY_CATEGORIES, visiblePantry, pantryCategoryId, pantryRow) : pantryItems.length ? pantryItems.map(item => pantryRow(item, query ? pantryCategoryById(pantryCategoryId(item)).label : '')).join('') : `<div class="empty-state"><p class="meta-copy">Nothing in ${escapeHtml(selectedCategory.label)} yet.</p></div>`}
            </div>
        </div>`}
        ${query && !visiblePantry.length ? `
            <div class="card-default empty-state p-6 text-center space-y-2">
                <span class="empty-state-glyph">🔎</span>
                <h3 class="t-body font-bold text-ink">Nothing in the pantry matches “${escapeHtml(query)}”.</h3>
                <p class="muted-copy">Press Enter or + to add it, or try a shorter word.</p>
            </div>
        ` : ''}
    `;
    window.Rooms?.placeActs();
}

/* ---------- shopping ---------- */
function renderShoppingTab() {
    if (window.Rooms?.shoppingBusy()) return; // a ticked row is still folding; it draws when done
    const container = document.getElementById('shopping-list-container');
    const progressLabel = document.getElementById('shopping-progress-label');
    if (!listsReady()) { container.innerHTML = ''; return; }
    const allItems = state.shopping || [];
    const items = shoppingQuery
        ? allItems.filter(i => displayName(i.name).toLowerCase().includes(shoppingQuery))
        : allItems;
    if (progressLabel) progressLabel.textContent = allItems.length ? `${allItems.length} item${allItems.length === 1 ? '' : 's'}` : '';

    if (allItems.length === 0) {
        container.innerHTML = `
            <div class="card-default empty-state p-6 text-center space-y-2">
                <span class="empty-state-glyph">🛒</span>
                <h3 class="t-body font-bold text-ink">Nothing to buy.</h3>
                <p class="muted-copy">Add something when it runs low.</p>
            </div>
        `;
        return;
    }

    if (items.length === 0) {
        container.innerHTML = `
            <div class="card-default empty-state p-6 text-center space-y-2">
                <span class="empty-state-glyph">🔍</span>
                <h3 class="t-body font-bold text-ink">Nothing on the list matches that.</h3>
                <p class="muted-copy">Press + to add it instead.</p>
            </div>
        `;
        return;
    }

    const rowHtml = item => {
        const name = displayName(item.name);
        return `<div class="shopping-row" role="button" tabindex="0" data-id="${escapeHtml(item.id)}" onclick="completeShoppingItem(this.dataset.id)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();completeShoppingItem(this.dataset.id);}" aria-label="Picked up ${escapeHtml(name)}, take it off the list"><div class="flex items-center gap-2.5 min-w-0 flex-1"><span class="shop-check-target" aria-hidden="true"></span><span class="shopping-item-name t-meta text-ink font-medium">${escapeHtml(name)}</span></div></div>`;
    };

    // One plain list, newest first.
    container.innerHTML = `<div class="shopping-active-stack${items.length > 8 ? ' is-long' : ''}">${items.map(rowHtml).join('')}</div>`;
}

function recipeToSlot(recipe, mealType) {
    return {
        mode: 'recipe',
        recipeId: recipe.id,
        title: recipe.title,
        mealType,
        sourceUrl: recipe.sourceUrl,
        totalTimeMinutes: recipe.totalTimeMinutes,
        cuisine: recipe.cuisine,
        status: 'planned'
    };
}

function toggleMealPref(pref) {
    mealPrefs[pref] = !mealPrefs[pref];
    renderMealPrefButtons();
    loadRecipeDbResults();
}

function showToast(message, opts = {}) {
    let toast = document.getElementById('home-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'home-toast';
        toast.className = 'home-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
    }
    // An open <dialog> covers the page and blocks taps outside it, so the
    // toast moves into it (and out again below, before the dialog is removed).
    const host = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
    if (toast.parentElement !== host) host.appendChild(toast);
    clearTimeout(showToast.timer);
    showToast.batch = null;
    const action = opts.undo ? { label: 'Undo', run: opts.undo } : opts.action;
    showToast.undoFn = action ? action.run : null;
    if (action) {
        toast.innerHTML = `<span class="home-toast-msg">${escapeHtml(message)}</span><button type="button" class="home-toast-undo" onclick="event.stopPropagation(); handleToastUndo();">${escapeHtml(action.label)}</button>`;
    } else {
        toast.textContent = message;
    }
    toast.classList.add('is-visible');
    const duration = opts.duration || 1800;
    showToast.timer = setTimeout(() => {
        toast.classList.remove('is-visible');
        showToast.undoFn = null;
        showToast.batch = null;
    }, duration);
}

document.addEventListener('close', e => {
    const toast = document.getElementById('home-toast');
    if (toast && e.target !== toast.parentElement) return;
    if (toast) document.body.appendChild(toast);
}, true);

function handleToastUndo() {
    const fn = showToast.undoFn;
    if (!fn) return;
    showToast.undoFn = null;
    const toast = document.getElementById('home-toast');
    if (toast) toast.classList.remove('is-visible');
    clearTimeout(showToast.timer);
    fn();
}

// Focus goes back to what opened the window; a redrawn recipe card is found again.
let modalOpener = null;
function rememberOpener(recipeId) { modalOpener = { el: document.activeElement, recipeId: String(recipeId) }; }
function returnFocus() {
    const from = modalOpener;
    modalOpener = null;
    if (!from) return;
    const card = [...document.querySelectorAll('.recipe-card')].find(c => c.dataset.recipeId === from.recipeId && c.getClientRects().length);
    const shown = from.el && from.el.isConnected && from.el !== document.body && from.el.getClientRects().length;
    (shown ? from.el : card?.querySelector('.recipe-overflow-trigger, .recipe-plan-button') || document.getElementById('app-header-title'))?.focus({ preventScroll: true });
}

function anyModalOpen() {
    return Boolean(
        document.getElementById('recipe-delete-modal')?.classList.contains('is-open') ||
        !document.getElementById('pantry-edit-backdrop')?.classList.contains('hidden') ||
        !document.getElementById('plan-sheet-backdrop')?.classList.contains('hidden')
    );
}

document.addEventListener('keydown', (e) => {
    const sheet = ['pantry-edit-sheet', 'plan-sheet'].map(id => document.getElementById(id)).find(el => el?.getClientRects().length)
        || document.querySelector('#recipe-delete-modal.is-open [role=alertdialog]');
    if (e.key === 'Tab' && sheet) {
        const controls = [...sheet.querySelectorAll('button,input:not([type=hidden]),select')].filter(el => !el.disabled && el.getClientRects().length);
        const first = controls[0], last = controls[controls.length - 1];
        if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    if (e.key !== 'Escape' || !anyModalOpen()) return;
    closeRecipeDeletePopup();
    const backdrop = document.getElementById('pantry-edit-backdrop');
    if (backdrop && !backdrop.classList.contains('hidden')) {
        closePantryEditSheet();
    }
    const planBackdrop = document.getElementById('plan-sheet-backdrop');
    if (planBackdrop && !planBackdrop.classList.contains('hidden')) {
        closePlanSheet();
    }
});

// Ticks made while the last message still shows are undone together.
let tickBatch = [];
function completeShoppingItem(id) {
    const at = (state.shopping || []).findIndex(i => String(i.id) === String(id));
    if (at < 0) return;
    const tick = { item: state.shopping[at], at };
    // An unconfirmed Undo of this item may have reached the server: still "tried".
    if (pendingTicks.some(t => t.tried && sameItem(t.item, tick.item))) tick.tried = true;
    queueTick(tick);
    window.Rooms?.tickAway(id, renderShoppingTab);
    renderShoppingTab();
    window.dispatchEvent(new Event('home-state:changed'));
    tickBatch = showToast.batch === tickBatch ? [...tickBatch, tick] : [tick];
    const batch = tickBatch, name = displayName(tick.item.name);
    showToast(batch.length === 1 ? `Cleared ${name} from shopping` : `Cleared ${batch.length} from shopping`, { duration: 6000, undo: () => undoTicks(batch) });
    showToast.batch = batch;
    renderTickNote();
    flushTicks();
}

async function undoTicks(batch) {
    showToast.batch = null;
    const back = [...batch].reverse(); // last out, first back, so each lands where it was
    const waiting = [];
    for (const tick of back) {
        const entry = pendingTicks.find(t => sameItem(t.item, tick.item));
        if (entry && !entry.tried) { // never left this device
            pendingTicks = pendingTicks.filter(t => t !== entry);
            storeTicks();
            layOutAgain(); // from the last answer: someone may have bought it meanwhile
        } else {
            const undo = { item: tick.item, at: tick.at, undo: true, tried: true };
            waiting.push(undo);
            queueTick(undo);
        }
    }
    renderShoppingTab();
    renderTickNote();
    window.dispatchEvent(new Event('home-state:changed'));
    if (waiting.length) showToast('Undoing…', { duration: 15000 });
    // The first flush may be the one that was already running.
    for (let i = 0; i < 3 && waiting.some(t => pendingTicks.includes(t)); i++) {
        await flushTicks();
        if (ticksStuck) break;
    }
    if (waiting.some(t => t.refused || t.gone)) return; // flushTicks said which
    if (waiting.some(t => pendingTicks.includes(t))) showToast('Undo not confirmed yet. It will be sent.', { duration: 5000 });
    else showToast('Undone');
}

// Adding something back while its tick still waits here means "not ticked after
// all". Sent as a plain add it would meet the old row, and the waiting tick would
// then remove it. Returns false when that could not be confirmed yet.
async function reclaimTicks(names) {
    const wanted = new Set(names.map(n => String(n || '').trim().toLowerCase()));
    const mine = pendingTicks.filter(t => !t.undo && wanted.has(String(t.item.name).trim().toLowerCase()));
    if (!mine.length) return true;
    const undos = mine.map(t => ({ item: t.item, at: t.at, undo: true, tried: true, want: true }));
    undos.forEach(queueTick);
    renderShoppingTab();
    for (let i = 0; i < 3 && undos.some(t => pendingTicks.includes(t)); i++) {
        await flushTicks();
        if (ticksStuck) break;
    }
    renderTickNote();
    return !undos.some(t => t.refused || pendingTicks.includes(t));
}

// Returns true, 'exists' (already on the open list) or false (not confirmed).
async function addShoppingItemByName(itemName) {
    const cleanName = String(itemName || '').trim();
    if (!cleanName) return false;
    const no = copyOnly();
    if (no) { showToast(no, { duration: 5000 }); return false; }
    const waiting = pendingTicks.some(t => !t.undo && String(t.item.name).trim().toLowerCase() === cleanName.toLowerCase());
    if (waiting) {
        const back = await reclaimTicks([cleanName]);
        if (!back) showToast(`${displayName(cleanName)} is back on this device, not confirmed yet`, { duration: 5000 });
        return back;
    }
    const out = await householdSave([{ op: 'shopping.add', item: { id: newItemId(), name: cleanName } }]);
    if (!out.ok) {
        showToast(out.refused ? out.message : 'Not confirmed. Check the shopping list.', { duration: 5000 });
        return false;
    }
    renderAll();
    return out.results[0].status === 'exists' ? 'exists' : true;
}

async function addShoppingItem(e, inputId = 'shop-input-name') {
    e.preventDefault();
    const nameInput = document.getElementById(inputId);
    const typed = nameInput.value;
    const added = await addShoppingItemByName(typed);
    if (!added) return;
    if (added === 'exists') showToast('Already on the list');
    if (nameInput.value !== typed) return; // already typing the next one
    nameInput.value = '';
    shoppingQuery = '';
    renderShoppingTab();
}

// One field, two jobs: type to narrow the run, press + or Enter to add.
function handleShoppingSearch(value) {
    shoppingQuery = String(value || '').trim().toLowerCase();
    renderShoppingTab();
}

/* ---------- start ---------- */
currentTab = resolveInitialTab();
// Left in the address, `signin` would make every later reload wait for the network (sw.js).
{ const url = new URL(location.href); if (url.searchParams.has('signin')) { url.searchParams.delete('signin'); history.replaceState({}, '', url); } }
showCopy();
switchTab(currentTab, { persist: false });
fetchState();
// What someone else changed shows up within 15 seconds.
setInterval(() => { keepListsHonest(); fetchState({ background: true }); flushTicks(); }, 15000);
// Back online: an attempt may still be timing out, so go again after it.
window.addEventListener('online', async () => { await flushTicks.running; flushTicks(); fetchState({ background: true }); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepListsHonest(); flushTicks(); fetchState({ background: true }); } });
flushTicks(); // ticks kept from last time
