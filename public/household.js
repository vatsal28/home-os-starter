/* Who lives here, where the home is, and what they want to see.
   One small object, shared by the server (require) and the page (a script tag).
   The server fills it from settings.json. The page gets the same values from the server,
   without calendar links, keys or the contact address.

   People have neutral ids: `a`, and `b` when there is a second adult. Their names and
   colours come from settings. `together` marks what both share, `either` a to-do that
   anyone can take. With one adult, `b`, `together` and `either` are never offered. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.Household = api; if (root.HOME_SETTINGS) api.configure(root.HOME_SETTINGS); }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  const IDS = ['a', 'b'];
  // Each colour has a day and a night version that can be read on every surface of the app.
  // Tests hold them to a contrast of 4.5:1, so add a colour here and run `npm test`.
  const COLORS = {
    green: { label: 'Green', day: ['#1c7350', '#dcf0e6'], night: ['#7fdcab', '#21433f'] },
    pink: { label: 'Pink', day: ['#a3387c', '#f9e3f0'], night: ['#f8a4d1', '#4a2c50'] },
    blue: { label: 'Blue', day: ['#1d5fae', '#e0ecfa'], night: ['#8fc4ff', '#22406a'] },
    orange: { label: 'Orange', day: ['#9c4510', '#fbe7da'], night: ['#ffb98a', '#4d3328'] },
    teal: { label: 'Teal', day: ['#0e6672', '#daf0f3'], night: ['#74d6e4', '#1d4450'] },
    purple: { label: 'Purple', day: ['#7a3fb0', '#efe4f9'], night: ['#d6b3ff', '#41305f'] },
  };
  const MEALS = ['breakfast', 'lunch', 'dinner'];
  const FOODS = ['chicken', 'meat', 'fish', 'egg'];
  const PLACEHOLDER = {
    people: [{ name: 'You', color: 'green' }],
    place: { city: '', latitude: 0, longitude: 0, timeZone: 'UTC', locale: 'en-GB' },
    food: { avoid: [], without: [] }, tiles: { water: true, supplement: true, walks: false }, theme: 'auto', demo: false, calendars: 0,
  };
  let now = PLACEHOLDER;
  let initials = {};

  function configure(settings) {
    const s = settings || {};
    now = { ...PLACEHOLDER, ...s, people: (s.people && s.people.length ? s.people : PLACEHOLDER.people).slice(0, 2), place: { ...PLACEHOLDER.place, ...s.place }, food: { ...PLACEHOLDER.food, ...s.food }, tiles: { ...PLACEHOLDER.tiles, ...s.tiles } };
    // One letter each. When both names start with the same one, also the first that differs.
    const names = now.people.map(p => [...String(p.name)]), upper = c => (c || '').toUpperCase();
    const same = names.length > 1 && upper(names[0][0]) === upper(names[1][0]);
    let n = 1; while (same && n < 24 && names[0][n] && names[1][n] && names[0][n].toLowerCase() === names[1][n].toLowerCase()) n++;
    initials = Object.fromEntries(names.map((name, i) => [IDS[i], upper(name[0]) + (same ? (name[n] || '').toLowerCase() : '')]));
    return api;
  }
  const index = id => IDS.indexOf(id);
  const api = {
    IDS, COLORS, MEALS, FOODS, configure,
    get people() { return IDS.slice(0, now.people.length); },
    get two() { return now.people.length > 1; },
    get owners() { return now.people.length > 1 ? ['a', 'b', 'either'] : ['a']; },
    get tz() { return now.place.timeZone; },
    get city() { return now.place.city; },
    get place() { return now.place; },
    get locale() { return now.place.locale; },
    // The app speaks English, so dates in words use an English locale whatever the home's is.
    get words() { return /^en\b/i.test(now.place.locale) ? now.place.locale : 'en-GB'; },
    get food() { return now.food; },
    get tiles() { return now.tiles; },
    get theme() { return now.theme; },
    get demo() { return !!now.demo; },
    // How many calendars are linked. None is not the same as a free day.
    get calendars() { return now.calendars; },
    has: id => index(id) >= 0 && index(id) < now.people.length,
    name: id => index(id) >= 0 ? (now.people[index(id)] || now.people[0]).name : id === 'together' ? 'Together' : id === 'either' ? 'Either' : '',
    initial: id => initials[id] || '',
    other: id => id === 'a' ? 'b' : 'a',
    color: id => (now.people[index(id)] || now.people[0]).color,
    num: n => Number(n).toLocaleString(now.place.locale),
    // Who something is for, in this home. With one adult everything is theirs.
    owner(value) {
      const v = String(value ?? '').trim().toLowerCase();
      if (!['a', 'b', 'together', 'either'].includes(v)) return '';
      return now.people.length > 1 ? v : 'a';
    },
    // A day key (2026-12-03) in words, in this home's order: "Thu 3 Dec" or "Thu, Dec 3".
    day: (key, options) => new Intl.DateTimeFormat(api.words, { timeZone: 'UTC', ...options }).format(new Date(`${key}T12:00:00Z`)).replace(/^(\p{L}+), (?=\d)/u, '$1 '),
    // The people's colours as CSS, put in the page by the server and by the settings page.
    css(people = now.people) {
      const set = night => people.map((p, i) => { const c = (COLORS[p.color] || COLORS.green)[night ? 'night' : 'day']; return `--person-${IDS[i]}:${c[0]};--person-${IDS[i]}-tint:${c[1]};`; }).join('');
      return `body.rooms{${set(false)}}body.dark.rooms{${set(true)}}`;
    },
  };
  return api;
});
