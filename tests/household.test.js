'use strict';
// Who lives here: one or two adults, their names and their colours.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { home, PLACES } = require('./home');
const H = require('../public/household'), Todo = require('../public/todoRules'), Month = require('../public/calendarMonth');
test.beforeEach(() => home());

test('two adults: neutral ids, names from settings', () => {
  assert.deepEqual(H.people, ['a', 'b']); assert.deepEqual(H.owners, ['a', 'b', 'either']);
  assert.deepEqual(['a', 'b', 'together', 'either'].map(H.name), ['Maya', 'Theo', 'Together', 'Either']);
  assert.equal(H.other('a'), 'b'); assert.equal(H.owner('Either'), 'either'); assert.equal(H.owner('someone'), '');
});
test('one adult: no second person, no "together", and everything is theirs', () => {
  home('dublin', { people: [{ name: 'Maya', color: 'teal' }] });
  assert.deepEqual(H.people, ['a']); assert.deepEqual(H.owners, ['a']); assert.equal(H.two, false);
  for (const v of ['a', 'b', 'together', 'either']) assert.equal(H.owner(v), 'a', v);
  const c = Todo.validateChoreInput({ name: 'Bins', due: '2026-12-30', repeat: { kind: 'none' } }); assert.equal(c.value.owner, 'a', 'nobody is asked who it is for');
  const old = [{ id: 1, name: 'x', owner: 'b', due: '2026-12-30', repeat: { kind: 'none' } }, { id: 2, name: 'y', owner: 'either', due: '2026-12-30', repeat: { kind: 'none' } }].map(x => Todo.normalizeChore(x));
  const { people } = Todo.buildTop3({ chores: old, today: '2026-12-30' }); assert.deepEqual(Object.keys(people), ['a']); assert.equal(people.a.open, 2, 'the to-dos of someone who left are not lost');
  assert.equal(Month.cellLabel('2026-12-30', { count: 2, people: ['a'] }), 'Wednesday 30 December, 2 events', 'no name when there is only one');
});
test('letters: one each, and the first that differs when both start the same', () => {
  const letters = (...names) => { home('dublin', { people: names.map((name, i) => ({ name, color: ['green', 'pink'][i] })) }); return H.people.map(H.initial); };
  assert.deepEqual(letters('Maya', 'Theo'), ['M', 'T']); assert.deepEqual(letters('Anneliese', 'Andrew'), ['An', 'Ad']);
  assert.deepEqual(letters('Sam', 'Samira'), ['S', 'Si']); assert.deepEqual(letters('élodie', 'Zoë'), ['É', 'Z']); assert.deepEqual(letters('Ola'), ['O']);
});
test('dates and numbers follow the locale, words stay English', () => {
  assert.equal(H.day('2026-12-03', { weekday: 'short', day: 'numeric', month: 'short' }), 'Thu 3 Dec');
  home('newYork'); assert.equal(H.day('2026-12-03', { weekday: 'short', day: 'numeric', month: 'short' }), 'Thu, Dec 3'); assert.equal(H.num(125000), '125,000');
  assert.equal(Month.timeLabel({ firstDay: '2026-12-11', lastDay: '2026-12-14', allDay: true }, '2026-12-12'), 'All day, day 2 of 4 (Fri, Dec 11 to Mon, Dec 14)');
  home('kolkata'); assert.equal(H.num(125000), '1,25,000');
  home('dublin', { place: { ...PLACES.dublin, locale: 'de-DE' } }); assert.equal(H.day('2026-12-03', { weekday: 'long' }), 'Thursday'); assert.equal(H.num(1250), '1.250');
});

/* ---------- colours that can be read ---------- */
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function tokens() {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'theme.css'), 'utf8'), read = start => Object.fromEntries([...css.slice(css.indexOf(start)).match(/\{([^}]*)\}/)[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m => [m[1], m[2]]));
  return { day: read('body.rooms {'), night: read('body.dark.rooms {') };
}
test('every colour someone can pick has a contrast of 4.5 to 1, by day and by night', () => {
  const t = tokens(); assert.ok(t.day.bg && t.night.bg && t.day.soft && t.night.surface);
  for (const [name, c] of Object.entries(H.COLORS)) for (const mode of ['day', 'night']) {
    const [ink, tint] = c[mode];
    for (const on of ['bg', 'surface', 'soft']) assert.ok(contrast(ink, t[mode][on]) >= 4.5, `${name} on ${on} by ${mode}: ${contrast(ink, t[mode][on]).toFixed(2)}`);
    assert.ok(contrast(ink, tint) >= 4.5, `${name} on its tint by ${mode}: ${contrast(ink, tint).toFixed(2)}`);
  }
});
test('text and accents have a contrast of 4.5 to 1, by day and by night', () => {
  const t = tokens();
  for (const mode of ['day', 'night']) for (const [ink, ...on] of [['ink', 'bg', 'surface', 'soft'], ['ink-muted', 'bg', 'surface', 'soft'], ['green', 'bg', 'surface', 'soft'], ['warn', 'bg', 'soft'], ['danger', 'bg', 'surface'], ['person-both', 'bg', 'soft']]) for (const o of on) if (t[mode][ink] && t[mode][o]) assert.ok(contrast(t[mode][ink], t[mode][o]) >= 4.5, `${ink} on ${o} by ${mode}: ${contrast(t[mode][ink], t[mode][o]).toFixed(2)}`);
});
test('the colours of the people reach the page as CSS', () => {
  const css = H.css(); assert.match(css, /^body\.rooms\{--person-a:#1c7350;/); assert.match(css, /--person-b:#a3387c/); assert.match(css, /body\.dark\.rooms\{--person-a:#7fdcab/);
  home('dublin', { people: [{ name: 'Maya', color: 'green' }] }); assert.doesNotMatch(H.css(), /person-b/);
});
