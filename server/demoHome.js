'use strict';
/* A made-up family with a believable week around today. Used by `npm run demo` and by the
   browser tests. The calendars are real iCal text, so they take the same way through the
   app as someone's own. */
const { randomUUID } = require('node:crypto');
const Board = require('../public/boardRules');
const Household = require('../public/household');

const SETTINGS = {
  people: [{ name: 'Maya', color: 'green' }, { name: 'Theo', color: 'pink' }],
  place: { city: 'Lisbon', latitude: 38.72, longitude: -9.14, timeZone: 'Europe/Lisbon', locale: 'en-GB' },
  food: { avoid: [], without: [] }, tiles: { water: true, supplement: true, walks: false }, theme: 'auto', contact: '',
  calendars: [{ name: 'Maya', person: 'a', url: 'https://calendar.demo.invalid/maya.ics' }, { name: 'Theo', person: 'b', url: 'https://calendar.demo.invalid/theo.ics' }, { name: 'Family', person: 'together', url: 'https://calendar.demo.invalid/family.ics' }],
};

/* ---------- calendars ---------- */
const compact = day => day.replace(/-/g, '');
function ics(events) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Home OS//Demo//EN'];
  events.forEach((e, i) => {
    const time = (day, t) => e.allDay ? `;VALUE=DATE:${compact(day)}` : `;TZID=${Household.tz}:${compact(day)}T${t.replace(':', '')}00`;
    lines.push('BEGIN:VEVENT', `UID:demo-${i}@home`, `DTSTAMP:${compact(e.day)}T000000Z`, `DTSTART${time(e.day, e.from)}`, `DTEND${time(e.until || e.day, e.to)}`, `SUMMARY:${e.title}`, ...(e.place ? [`LOCATION:${e.place}`] : []), ...(e.rule ? [`RRULE:${e.rule}`] : []), 'END:VEVENT');
  });
  return [...lines, 'END:VCALENDAR', ''].join('\r\n');
}
function calendarText(url, now = new Date()) {
  const today = Board.homeDay(now), on = n => Board.addDays(today, n), long = on(-60);
  // The first day on or after `from` that is this weekday (0 is Sunday).
  const next = (from, weekday) => { let d = from; while (new Date(`${d}T12:00:00Z`).getUTCDay() !== weekday) d = Board.addDays(d, 1); return d; };
  if (url.includes('maya')) return ics([
    { title: 'Yoga', day: next(long, 2), from: '18:30', to: '19:30', place: 'Studio Norte', rule: 'FREQ=WEEKLY' },
    { title: 'Dentist', day: on(2), from: '09:15', to: '10:00', place: 'Rua das Flores 12' },
    { title: 'Lunch with Ines', day: on(4), from: '12:30', to: '14:00' },
  ]);
  if (url.includes('theo')) return ics([
    { title: 'Five-a-side', day: next(long, 4), from: '19:00', to: '20:30', place: 'Sports hall', rule: 'FREQ=WEEKLY' },
    { title: 'Haircut', day: on(1), from: '17:00', to: '17:45' },
    { title: 'Late train from Porto', day: on(9), until: on(10), from: '22:40', to: '01:20' },
  ]);
  return ics([
    { title: 'Dinner with Grandma', day: today, from: '19:30', to: '21:30', place: 'Her place' },
    { title: 'Bin day', day: next(long, 3), until: Board.addDays(next(long, 3), 1), allDay: true, rule: 'FREQ=WEEKLY' },
    { title: 'Farmers market', day: next(long, 6), from: '10:00', to: '11:30', rule: 'FREQ=WEEKLY' },
    { title: 'Weekend by the sea', day: next(on(8), 5), until: Board.addDays(next(on(8), 5), 3), allDay: true },
    { title: 'Rent', day: `${today.slice(0, 7)}-01`, until: `${today.slice(0, 7)}-02`, allDay: true, rule: 'FREQ=MONTHLY' },
  ]);
}

/* ---------- everything else ---------- */
async function fill(app, now = new Date()) {
  const today = Board.homeDay(now), on = n => Board.addDays(today, n), weekday = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const chore = (name, owner, due, repeat = { kind: 'none' }) => app.chores.change({ op: 'add', chore: { name, owner, due, repeat } });
  await chore('Take the bins out', 'either', today, { kind: 'weekly', weekday: new Date(`${today}T12:00:00Z`).getUTCDay() });
  await chore('Return the library books', 'a', on(-1));
  await chore('Water the plants', 'b', today, { kind: 'every', days: 3 });
  await chore('Book the car service', 'b', today);
  await chore('Pay the window cleaner', 'a', today);
  await chore('Change the bed sheets', 'either', on(2), { kind: 'every', days: 14 });
  await chore('Buy a birthday card', 'a', on(3));

  const names = app.recipes.find({ limit: '20' }, app.lists.view()).recipes, recipe = title => names.find(r => r.title === title);
  const planned = (n, mealType, title) => { const r = recipe(title), slot = r ? { mode: 'recipe', recipeId: r.id, title: r.title, mealType, sourceUrl: '', totalTimeMinutes: r.totalTimeMinutes, status: 'planned' } : { mode: 'manual', title, manual: title, status: 'planned' }; return { op: 'meal.set', day: weekday(on(n)), mealType, slot: { ...slot, date: on(n) } }; };
  const id = (() => { let n = 1; return () => `demo-${n++}`; })();
  const pantry = [['Onions', '1 kg'], ['Garlic', ''], ['Carrots', '500 g'], ['Spinach', '1 bag'], ['Cherry tomatoes', '1 pack'], ['Potatoes', '2 kg'], ['Bananas', '6'], ['Lemons', '3'], ['Apples', '5'], ['Eggs', '10'], ['Chickpeas', '3 cans'], ['Red lentils', '500 g'], ['Black beans', '2 cans'], ['Milk', '2 l'], ['Parmesan', ''], ['Butter', ''], ['Yogurt', '500 g'], ['Rice', '2 kg'], ['Pasta', '1 kg'], ['Oats', '1 kg'], ['Bread', '1 loaf'], ['Basil', ''], ['Garam masala', ''], ['Smoked paprika', ''], ['Dried oregano', ''], ['Soy sauce', ''], ['Olive oil', ''], ['Chopped tomatoes', '4 cans']];
  app.lists.apply([
    planned(0, 'dinner', 'Red Lentil Dal'), planned(0, 'breakfast', 'Banana Oat Pancakes'), planned(1, 'dinner', 'Tomato Basil Pasta'), planned(1, 'lunch', 'Leftovers'), planned(2, 'dinner', 'Smoky Chicken and Bean Bowl'), planned(3, 'dinner', 'Chickpea and Spinach Curry'), planned(4, 'dinner', 'Eating out'), planned(5, 'dinner', 'Lemon Garlic Chicken'),
    ...['Milk', 'Sourdough bread', 'Avocado', 'Chicken thighs', 'Coffee beans', 'Washing-up liquid', 'Sweetcorn'].reverse().map(name => ({ op: 'shopping.add', item: { id: id(), name } })),
  ]);
  app.lists.apply(pantry.reverse().map(([name, quantity]) => ({ op: 'pantry.add', id: id(), name, quantity })));

  const r = app.routine, c = r.getConfig();
  Object.assign(c.people.a, { waterTargetMl: 2000, supplements: [{ id: 'demo-vitamin-d', name: 'Vitamin D', dose: '1 tablet', time: '08:00', withFood: true, notes: '' }], remindAt: '11:00', habits: [{ id: 'h-stretch', name: 'Stretch', kind: 'check', target: 1, schedule: { kind: 'daily' }, private: false }, { id: 'h-read', name: 'Read', kind: 'amount', target: 20, unit: 'pages', step: 5, schedule: { kind: 'daily' }, private: false }] });
  if (c.people.b) Object.assign(c.people.b, { waterTargetMl: 2500, habits: [{ id: 'h-guitar', name: 'Practise guitar', kind: 'check', target: 1, schedule: { kind: 'weekdays', days: [1, 3, 5] }, private: false }] });
  r.putConfig({ ifVersion: c.version, people: c.people });
  // The days before today, so that "This week" has something to show.
  const real = r.now, log = (person, fields) => r.write({ id: randomUUID(), person, source: 'agent', ...fields });
  for (let n = -6; n <= 0; n++) {
    const at = new Date(Board.homeMidnight(on(n)).getTime() + 9 * 3600e3); r.now = () => (n === 0 && at > now ? now : at);
    for (let g = 0; g < (n === 0 ? 2 : 5 + (n % 3)); g++) log('a', { type: 'water', amountMl: 500 });
    if (c.people.b) for (let g = 0; g < (n === 0 ? 1 : 4 - (n % 2)); g++) log('b', { type: 'water', amountMl: 500 });
    if (n !== 0 && n !== -3) log('a', { type: 'supplement', supplementId: 'demo-vitamin-d', status: 'taken', expectedRevision: null, expectedDay: on(n) });
  }
  r.now = real;
}
module.exports = { SETTINGS, calendarText, fill };
