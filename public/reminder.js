/* On a person's page: the time a supplement counts as late, and a switch for a notification
   on this phone. The server sends it (server/reminders.js), sw.js shows it. The switch
   belongs to this device. The time is one for the person, everywhere. */
(function () {
'use strict';
const HH = window.Household, KEY = 'home-reminders'; // who this device asked for, so a changed address can be put right
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kiosk = (() => { try { return localStorage.getItem('home-kiosk') === '1'; } catch { return false; } })();
const mine = { get() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }, set(v) { try { if (v.length) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* private mode */ } } };
const state = { info: null, people: mine.get(), busy: false, note: '', bad: false };
const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const device = () => (window.matchMedia('(max-width: 560px)').matches ? 'phone' : 'device');

async function api(path, body) {
  const r = await fetch(`/api/routine/reminders${path}`, { cache: 'no-store', redirect: 'manual', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(Error(j?.error || 'No answer'), { said: j?.error });
  return j;
}
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(Error('No worker')), 8000))]);
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function subscription(create) {
  const reg = await worker(), old = await reg.pushManager.getSubscription(), want = state.info.publicKey;
  if (!create) return old;
  if (old) { const k = old.options?.applicationServerKey; if (!k || btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === want) return old; await old.unsubscribe(); }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(want) });
}

function html(person) {
  if (kiosk) return '';
  const name = HH.name(person), on = state.people.includes(person), t = state.info?.times?.[person] || '';
  // Push services want to know who is sending, and the demo never sends anything.
  const no = HH.demo ? 'The demo never sends notifications.' : state.info && !state.info.contact ? 'To get a notification, first add a contact address in Home settings.' : '';
  return `<div class="supp-remind" data-remind="${esc(person)}"><label class="supp-remind-row"><span>Late after</span><input type="time" data-remind-time value="${esc(t)}" required${state.info && !state.busy ? '' : ' disabled'} aria-label="${esc(name)}'s supplement is late after"></label>
    <button type="button" class="supp-remind-row" role="switch" aria-checked="${on}" data-remind-switch${state.info && !state.busy && !no ? '' : ' disabled'}><span>Remind me on this ${device()}</span><span class="supp-switch" aria-hidden="true"></span></button>
    <p class="supp-remind-note${state.bad ? ' is-bad' : ''}" role="status">${esc(state.note || no)}</p></div>`;
}
function draw() {
  for (const e of document.querySelectorAll('.supp-remind')) {
    const had = e.contains(document.activeElement) && (document.activeElement.matches('[data-remind-switch]') ? '[data-remind-switch]' : '[data-remind-time]');
    e.outerHTML = html(e.dataset.remind);
    if (had) document.querySelector(`.supp-remind ${had}`)?.focus();
  }
}
const say = (note, bad = false) => { state.note = note; state.bad = bad; };

let loading = null;
// Each time the page opens: the times, and whether this device is still signed up.
function load() {
  if (kiosk) return Promise.resolve();
  say('');
  return loading ||= (async () => {
    try {
      state.info = await api('');
      if (!able() || Notification.permission !== 'granted') { state.people = []; return; }
      const sub = await subscription(false), asked = mine.get();
      if (!sub && !asked.length) { state.people = []; return; }
      let have = sub ? (await api('/device', { endpoint: sub.endpoint })).people : [];
      // The browser gave this device a new address: sign it up again, without a test message.
      for (const person of asked) if (!have.includes(person)) have = (await api('/device', { subscription: (await subscription(true)).toJSON(), person, on: true, quiet: true })).people;
      state.people = have; mine.set(have);
    } catch { if (!state.info) say('Reminders can’t be reached right now.', true); }
  })().finally(() => { loading = null; draw(); });
}
async function toggle(person) {
  if (state.busy || !state.info) return;
  const on = !state.people.includes(person), name = HH.name(person), t = state.info.times[person];
  if (!able()) { say(apple() ? 'On an iPhone or iPad this works from the home screen app: add Home OS there first, then turn it on.' : 'This browser can’t show notifications.', true); return draw(); }
  state.busy = true;
  try {
    if (on) {
      const p = await Notification.requestPermission(); // first, while the tap still counts
      if (p !== 'granted') { say(p === 'denied' ? `Notifications are blocked for Home OS. Allow them in this ${device()}’s settings, then try again.` : 'Not turned on: notifications weren’t allowed.', true); return; }
      say('Turning on…'); draw();
      const r = await api('/device', { subscription: (await subscription(true)).toJSON(), person, on: true });
      state.people = r.people; mine.set(r.people);
      if (r.test === 'sent') say(`On. A test is on its way. You’ll hear if it isn’t ticked by ${t}.`); else say('Turned on, but the test message couldn’t be sent. Try again in a while.', true);
    } else {
      const sub = await subscription(false), r = sub ? await api('/device', { subscription: sub.toJSON(), person, on: false }) : { people: [] };
      state.people = r.people; mine.set(r.people); if (sub && !r.people.length) await sub.unsubscribe().catch(() => {});
      say(`Off. No more reminders about ${name} here.`);
    }
  } catch (e) { say(e.said || 'That didn’t work. Check the connection and try again.', true); } finally { state.busy = false; draw(); }
}
async function setTime(person, input) {
  if (!input.value || state.info?.times[person] === input.value) return;
  state.busy = true;
  try { state.info = await api('', { person, time: input.value }); say(`Saved. Late after ${state.info.times[person]}.`); window.HomeBoard?.reload?.(); }
  catch (e) { say(e.said || 'The time wasn’t saved. Check the connection and try again.', true); } finally { state.busy = false; draw(); }
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-remind-switch]'); if (b && !b.disabled) toggle(b.closest('[data-remind]').dataset.remind); });
document.addEventListener('change', e => { if (e.target.matches?.('[data-remind-time]')) setTime(e.target.closest('[data-remind]').dataset.remind, e.target); });
if (!kiosk && !HH.demo && mine.get().length) window.addEventListener('load', () => setTimeout(load, 4000));
// A tapped notification brings Today forward (sw.js).
navigator.serviceWorker?.addEventListener?.('message', e => { if (e.data?.type === 'home-show-today') window.switchTab?.('today'); });
window.SupplementReminder = { html, load };
})();
