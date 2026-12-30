/* The last lists the server sent, kept on this device. Opened with no signal, or a weak
   one, the app shows these at once and says how old they are. They are only ever shown:
   the page never sends its lists back. Used by the page and the tests. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./household') : root.Household);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HomeLastLists = api;
})(typeof window !== 'undefined' ? window : null, function (H) {
  'use strict';
  // Raise VERSION when an older copy could no longer be drawn; it is then dropped.
  const VERSION = 1, TEXT = 'home-last-lists', AT = 'home-last-lists-at', HEAD = `v${VERSION}\n`;
  const KEEP_MS = 7 * 24 * 3600e3; // the plan covers a week, so an older one says nothing
  const SOON_MS = 3600e3; // a time this far ahead means the device's clock was wrong
  const part = (ms, options) => new Intl.DateTimeFormat('en-GB', { timeZone: H.tz, ...options }).format(new Date(ms));
  const day = ms => new Intl.DateTimeFormat('en-CA', { timeZone: H.tz }).format(new Date(ms));

  function drop(store) { for (const k of [TEXT, AT]) try { store.removeItem(k); } catch { /* private mode */ } }
  // `text` is the server's answer as it came. The time moves on with every answer, also
  // when nothing changed, and is written last: it can never be newer than the lists.
  function save(store, text, now) {
    try {
      if (store.getItem(TEXT) !== HEAD + text) { store.removeItem(AT); store.setItem(TEXT, HEAD + text); }
      store.setItem(AT, String(now));
    } catch { drop(store); } // full or private: better no copy than half of one
  }
  const usable = (at, now) => Number.isFinite(at) && at > 0 && now - at < KEEP_MS && at - now < SOON_MS;
  function load(store, now) {
    try {
      const raw = store.getItem(TEXT), at = Number(store.getItem(AT));
      if (raw && raw.startsWith(HEAD) && usable(at, now)) {
        const text = raw.slice(HEAD.length), s = JSON.parse(text);
        if (s && Array.isArray(s.shopping) && Array.isArray(s.pantry) && s.meals && typeof s.meals === 'object') return { text, at };
      }
    } catch { /* unreadable */ }
    drop(store);
    return null;
  }
  // "10:42" today, "Sunday 10:42" before that.
  function when(at, now) {
    const time = part(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return day(at) === day(now) ? time : `${part(at, { weekday: 'long' })} ${time}`;
  }
  // A plan whose date has passed is over, whatever day the copy is from. The server clears
  // these in what it sends (refreshMeals); a copy, or a page left open, has to do it here.
  function dropPassedMeals(state, today) {
    let changed = false;
    for (const meals of Object.values(state?.meals || {})) {
      if (!meals || typeof meals !== 'object') continue;
      for (const [type, slot] of Object.entries(meals)) if (slot && typeof slot === 'object' && /^\d{4}-\d\d-\d\d$/.test(slot.date || '') && slot.date < today) { meals[type] = ''; changed = true; }
    }
    return changed;
  }
  /* What stands between this page and the server, as one of three:
     'signal'  this device has no connection
     'signin'  something answered, but asks to sign in first
     'server'  no answer, or not a useful one */
  function reason({ online = true, response = null } = {}) {
    if (response) {
      const type = response.headers?.get?.('content-type') || '';
      if (response.type === 'opaqueredirect' || response.redirected || [401, 403].includes(response.status) || (response.ok && !/json/i.test(type))) return 'signin';
      return 'server';
    }
    return online === false ? 'signal' : 'server';
  }
  const SAYS = { signal: 'No signal.', server: 'Home OS isn’t answering.', signin: 'Signed out.' };
  // The one message. `at`: when the lists on screen were sent, or 0 when there are none.
  function message({ why = '', at = 0, now, waiting = 0, changes = false, late = false }) {
    const lists = at ? `Lists from ${when(at, now)}.` : '';
    if (!why) return late && lists ? `${lists} Checking for changes…` : '';
    const n = waiting ? `${waiting} ${changes ? 'change' : 'tick'}${waiting === 1 ? '' : 's'} waiting to be sent.` : '';
    return [SAYS[why], lists || 'Your lists couldn’t load.', n].filter(Boolean).join(' ');
  }
  const ONLY_TICKS = { signal: 'No signal, so only ticking works for now.', server: 'Home OS isn’t answering, so only ticking works for now.', signin: 'Signed out. Sign in to change this.', '': 'Still checking for changes. Try again in a moment.' };
  return { VERSION, KEEP_MS, save, load, drop, usable, when, day, dropPassedMeals, reason, message, onlyTicks: why => ONLY_TICKS[why || ''] };
});
