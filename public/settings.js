/* The setup page (the first time) and the settings page. Both are the same form: setup asks
   for the people, the city and food, settings has the rest as well.
   A calendar link goes to the server once and never comes back: this page only ever gets
   the names of the calendars and how they are doing. */
(() => {
'use strict';
const H = window.Household, setup = !!(window.HOME_SETTINGS && window.HOME_SETTINGS.setup), root = document.getElementById('settings');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FOOD = { chicken: 'Chicken', meat: 'Meat', fish: 'Fish', egg: 'Egg' }, THEMES = { auto: 'Like the device', light: 'Light', dark: 'Dark' };
const TILES = { water: 'Water', supplement: 'Supplements', walks: 'Walks after meals' };
const LOCALES = [['en-GB', '3 December, 1,000'], ['en-US', 'December 3, 1,000'], ['en-IN', '3 December, 1,00,000'], ['en-IE', 'Ireland'], ['en-AU', 'Australia'], ['en-CA', 'Canada'], ['en-NZ', 'New Zealand'], ['en-ZA', 'South Africa']];
let form = null, version = 0, calendars = [], status = {}, saved = '', busy = false;

async function api(method, path, body) {
  const r = await fetch(path, { method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) throw Object.assign(new Error((data && data.error) || 'Home OS isn’t answering. Try again.'), { errors: data && data.errors });
  return data;
}
const field = (label, input, note = '') => `<label class="st-field"><span>${label}</span>${input}${note ? `<small>${note}</small>` : ''}</label>`;
const box = (type, name, value, label, on, extra = '') => `<label class="st-choice"><input type="${type}" name="${name}" value="${esc(value)}"${on ? ' checked' : ''} ${extra}><span>${label}</span></label>`;

/* ---------- the parts ---------- */
function person(p, i) {
  const colors = Object.entries(H.COLORS).map(([id, c]) => `<label class="st-color"><input type="radio" name="color-${i}" value="${id}"${p.color === id ? ' checked' : ''}><span style="--day:${c.day[0]};--night:${c.night[0]}"><i aria-hidden="true"></i>${c.label}</span></label>`).join('');
  return `<fieldset class="st-person" data-person="${i}"><legend>${i ? 'Second adult' : 'First adult'}</legend>${field('Name', `<input class="home-input" name="name-${i}" type="text" maxlength="24" autocomplete="off" value="${esc(p.name)}">`)}
    <div class="st-colors" role="group" aria-label="Colour">${colors}</div>${i ? '<button type="button" class="soft-button" data-st="one">Remove the second adult</button>' : ''}</fieldset>`;
}
function peopleHtml() {
  return `<section class="st-card" id="people"><h2>Who lives here?</h2><p class="meta-copy">One or two adults. Each gets a letter in their own colour.</p>${form.people.map(person).join('')}${form.people.length < 2 ? '<button type="button" class="soft-button" data-st="two"><i class="fa-solid fa-plus" aria-hidden="true"></i> Add a second adult</button>' : ''}</section>`;
}
function placeHtml() {
  const p = form.place, known = p.city && p.latitude !== '' && p.timeZone;
  const locale = LOCALES.some(([id]) => id === p.locale) ? LOCALES : [[p.locale, 'as set'], ...LOCALES];
  return `<section class="st-card" id="place"><h2>Where is home?</h2><p class="meta-copy">For the weather, and so that a day begins and ends at your midnight.</p>
    <div class="st-row">${field('City', `<input class="home-input" name="city-search" type="text" maxlength="60" autocomplete="off" value="${esc(p.city)}">`)}<button type="button" class="soft-button" data-st="find">Find</button></div>
    <div id="st-places" role="status"></div>
    ${known ? `<p class="st-now"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> <b>${esc(p.city)}</b> <span>${esc(p.timeZone.replace(/_/g, ' '))}</span></p>` : ''}
    <details class="st-more"><summary>Type the position yourself</summary>
      ${field('Name of the city', `<input class="home-input" name="city" type="text" maxlength="60" autocomplete="off" value="${esc(p.city)}">`)}
      <div class="st-pair">${field('Latitude', `<input class="home-input" name="latitude" type="number" step="any" min="-90" max="90" inputmode="decimal" value="${esc(p.latitude)}">`)}${field('Longitude', `<input class="home-input" name="longitude" type="number" step="any" min="-180" max="180" inputmode="decimal" value="${esc(p.longitude)}">`)}</div>
      ${field('Time zone', `<input class="home-input" name="timeZone" type="text" list="st-zones" autocomplete="off" value="${esc(p.timeZone)}">`, 'A name like Europe/Lisbon.')}<datalist id="st-zones">${(Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []).map(z => `<option value="${z}">`).join('')}</datalist></details>
    ${field('Dates and numbers', `<select class="home-input" name="locale">${locale.map(([id, l]) => `<option value="${id}"${id === p.locale ? ' selected' : ''}>${id} (${l})</option>`).join('')}</select>`)}</section>`;
}
function foodHtml() {
  return `<section class="st-card" id="food"><h2>What do you eat?</h2><fieldset class="st-choices"><legend>Don’t suggest recipes with</legend>${H.FOODS.map(f => box('checkbox', 'avoid', f, FOOD[f], form.food.avoid.includes(f))).join('')}</fieldset>
    ${field('Other ingredients to leave out', `<input class="home-input" name="without" type="text" autocomplete="off" value="${esc(form.food.without.join(', '))}">`, 'With commas between, like mushrooms, olives. This only changes what is suggested. It is not an allergy check.')}</section>`;
}
function lookHtml() {
  return `<section class="st-card" id="look"><h2>What Today shows</h2><fieldset class="st-choices"><legend>Circles for each person</legend>${Object.entries(TILES).map(([id, l]) => box('checkbox', 'tile', id, l, form.tiles[id])).join('')}</fieldset>
    <p class="meta-copy">Goals, supplements and habits are on each person’s page. Tap their name on Today.</p>
    <fieldset class="st-choices"><legend>Light or dark</legend>${Object.entries(THEMES).map(([id, l]) => box('radio', 'theme', id, l, form.theme === id)).join('')}</fieldset><p class="meta-copy">Each phone can still choose its own, on a person’s page.</p></section>`;
}
function calendarState(c) {
  const s = status[c.id] || { state: 'waiting' };
  return s.state === 'ok' ? '<span class="st-ok"><i class="fa-solid fa-check" aria-hidden="true"></i> Working</span>' : s.state === 'failed' ? `<span class="st-bad">${esc(s.message)}</span>` : '<span>Not read yet</span>';
}
const whose = (name, value) => form.people.length > 1 ? field('Whose is it?', `<select class="home-input" name="${name}">${[['together', 'Both'], ['a', form.people[0].name], ['b', form.people[1].name]].map(([id, l]) => `<option value="${id}"${id === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`) : '';
function calendarsHtml() {
  return `<section class="st-card" id="calendars"><h2>Calendars</h2><p class="meta-copy">Home OS reads them and never changes them.</p>
    ${calendars.length ? `<ul class="st-list">${calendars.map(c => `<li><div><b>${esc(c.name)}</b><small>${esc(form.people.length > 1 ? (c.person === 'together' ? 'Both' : form.people[c.person === 'b' ? 1 : 0].name) + ', ' : '')}${calendarState(c)}</small></div><button type="button" class="soft-button" data-st="remove" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">Remove</button></li>`).join('')}</ul>` : ''}
    <div class="st-add"><h3>Add a calendar</h3>${field('Name', '<input class="home-input" name="cal-name" type="text" maxlength="40" autocomplete="off">')}${whose('cal-person', 'together')}
      ${field('Private link', '<input class="home-input st-secret" name="cal-url" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false">', 'It starts with https:// or webcal://. Whoever has it can read the calendar, so it stays on this computer and is never shown again.')}
      <button type="button" class="primary-button" data-st="add">Add calendar</button><p class="st-said" id="st-cal" role="status"></p></div>
    <details class="st-more"><summary>Where do I find the link?</summary><ul class="st-help"><li><b>Google Calendar</b>, on a computer: Settings, choose the calendar on the left, then copy "Secret address in iCal format". A work account may have it switched off.</li><li><b>Apple iCloud</b>: in Calendar, share the calendar as a public calendar and copy the link.</li><li><b>Outlook</b>, on the web: Settings, Calendar, Shared calendars, publish the calendar and copy the ICS link.</li></ul></details></section>`;
}
function reachHtml() {
  return `<section class="st-card" id="reach"><h2>Phones and notifications</h2>
    ${field('Contact address', `<input class="home-input" name="contact" type="text" inputmode="email" autocomplete="off" value="${esc(form.contact)}">`, 'An email or a web address of yours. Notification services and the backup weather service (MET Norway) want to know who is asking, so they get to see it. Without it, both stay off.')}
    ${field('Addresses that may open Home OS', `<textarea class="home-input" name="allowed" rows="2" autocapitalize="off" spellcheck="false" placeholder="https://home.example.ts.net">${esc(form.network.allowed.join('\n'))}</textarea>`, 'One on each line. This computer always works. There is no login, so never use an address that everyone on the internet can open.')}</section>`;
}

/* ---------- reading the form ---------- */
function read() {
  const q = n => root.querySelector(`[name="${n}"]`), all = n => [...root.querySelectorAll(`[name="${n}"]:checked`)].map(i => i.value), number = n => q(n).value.trim() === '' ? '' : Number(q(n).value);
  form.people = form.people.map((p, i) => ({ name: q(`name-${i}`).value.trim(), color: all(`color-${i}`)[0] || p.color }));
  form.place = { city: q('city').value.trim(), latitude: number('latitude'), longitude: number('longitude'), timeZone: q('timeZone').value.trim(), locale: q('locale').value };
  form.food = { avoid: all('avoid'), without: q('without').value.split(',').map(s => s.trim()).filter(Boolean) };
  if (!setup) { form.tiles = Object.fromEntries(Object.keys(TILES).map(t => [t, all('tile').includes(t)])); form.theme = all('theme')[0] || 'auto'; form.contact = q('contact').value.trim(); form.network = { allowed: q('allowed').value.split(/\s+/).filter(Boolean) }; }
  return form;
}
const dirty = () => JSON.stringify(read()) !== saved;
function draw(focus) {
  const typed = ['cal-name', 'cal-url', 'cal-person', 'city-search'].map(n => [n, root.querySelector(`[name="${n}"]`)?.value]);
  const open = [...root.querySelectorAll('details')].map(d => d.open);
  root.innerHTML = `<header class="st-head">${setup ? '<img src="/icons/icon.svg" alt="" width="56" height="56"><h1>Welcome home</h1><p>Three questions, and it’s yours. You can change every answer later.</p>' : '<a class="soft-button" href="/"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Today</a><h1>Home settings</h1>'}</header>
    <form id="st-form" novalidate>${peopleHtml()}${placeHtml()}${foodHtml()}${setup ? '' : lookHtml() + calendarsHtml() + reachHtml()}
    <div class="st-foot"><p class="st-said" id="st-said" role="alert"></p><button type="submit" class="primary-button">${setup ? 'Start' : 'Save settings'}</button></div></form>`;
  for (const [n, v] of typed) if (v !== undefined && root.querySelector(`[name="${n}"]`)) root.querySelector(`[name="${n}"]`).value = v;
  [...root.querySelectorAll('details')].forEach((d, i) => { if (open[i]) d.open = true; });
  lockColors();
  if (focus) root.querySelector(focus)?.focus();
}
// Two people can't have the same colour.
function lockColors() {
  for (const i of root.querySelectorAll('.st-color input')) { const n = Number(i.name.at(-1)), other = root.querySelector(`[name="color-${1 - n}"]:checked`); i.disabled = !!other && other.value === i.value; }
}
const say = (id, text, bad) => { const el = document.getElementById(id); el.textContent = text; el.classList.toggle('is-bad', !!bad); };

/* ---------- actions ---------- */
async function find() {
  const name = root.querySelector('[name="city-search"]').value.trim(), out = document.getElementById('st-places');
  if (name.length < 2) { out.textContent = 'Type the name of your city first.'; return; }
  out.textContent = 'Looking…';
  try {
    const { places } = await api('GET', `/api/places?q=${encodeURIComponent(name)}`);
    if (!places.length) { out.textContent = 'Nothing found. Try a bigger city nearby.'; return; }
    find.places = places;
    out.innerHTML = `<ul class="st-places">${places.map((p, i) => `<li><button type="button" data-st="place" data-n="${i}"><b>${esc(p.city)}</b> <span>${esc(p.region)}</span></button></li>`).join('')}</ul>`;
  } catch (e) { out.textContent = e.message; root.querySelector('#place details').open = true; }
}
async function addCalendar(button) {
  const q = n => root.querySelector(`[name="${n}"]`), name = q('cal-name').value.trim(), url = q('cal-url').value.trim();
  if (!name || !url) { say('st-cal', 'Fill in a name and the link.', true); return; }
  if (dirty()) { say('st-cal', 'Save your other changes first, then add the calendar.', true); return; }
  button.disabled = true; say('st-cal', 'Reading the calendar…');
  try {
    const d = await api('POST', '/api/calendars', { name, url, person: q('cal-person')?.value || 'a' });
    q('cal-url').value = ''; q('cal-name').value = '';
    take(d); draw('[name="cal-name"]');
    say('st-cal', `Added ${name}. ${d.found} event${d.found === 1 ? '' : 's'} found.`);
  } catch (e) { say('st-cal', e.message, true); button.disabled = false; }
}
async function removeCalendar(id) {
  const c = calendars.find(x => x.id === id);
  if (!c || !window.confirm(`Remove "${c.name}" from Home OS? The calendar itself is not changed.`)) return;
  try { read(); const kept = JSON.stringify(form), was = saved; take(await api('PUT', '/api/settings', { version, settings: { calendars: calendars.filter(x => x.id !== id) } })); if (kept !== was) form = JSON.parse(kept); draw('#calendars [name="cal-name"]'); say('st-cal', `Removed ${c.name}.`); } catch (e) { say('st-cal', e.message, true); }
}
function take(d) {
  const s = d.settings;
  version = s.version; calendars = s.calendars; status = d.status || {};
  form = { people: s.people.map(p => ({ name: p.name, color: p.color })), place: { city: s.place.city, latitude: s.place.latitude, longitude: s.place.longitude, timeZone: s.place.timeZone, locale: s.place.locale }, food: s.food, tiles: s.tiles, theme: s.theme, contact: s.contact, network: s.network };
  saved = JSON.stringify(form);
}
async function save(e) {
  e.preventDefault();
  if (busy) return;
  const f = read(), button = root.querySelector('.st-foot button');
  if (f.people.some(p => !p.name)) { say('st-said', 'Give everyone a name.', true); root.querySelector('[name^="name-"]').focus(); return; }
  if (!f.place.city || f.place.latitude === '' || f.place.longitude === '' || !f.place.timeZone) { say('st-said', 'Find your city first, then pick it from the list.', true); root.querySelector('[name="city-search"]').focus(); return; }
  if (!setup && JSON.parse(saved).people.length > f.people.length && !window.confirm(`Remove ${JSON.parse(saved).people[1].name}? Their to-dos and calendars go to ${f.people[0].name}. What they logged is kept.`)) return;
  busy = true; button.disabled = true; say('st-said', 'Saving…');
  try {
    const d = await api('PUT', '/api/settings', { version, settings: f });
    if (setup) { saved = JSON.stringify(f); location.replace('/'); return; }
    take(d); draw('.st-foot button'); say('st-said', 'Saved. Open pages will offer to update.');
  } catch (err) { say('st-said', err.message, true); } finally { busy = false; if (button.isConnected) button.disabled = false; }
}
root.addEventListener('submit', save);
root.addEventListener('change', e => { if (/^color-/.test(e.target.name)) lockColors(); });
root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name === 'city-search') { e.preventDefault(); find(); } if (e.key === 'Enter' && /^cal-(name|url)$/.test(e.target.name)) { e.preventDefault(); addCalendar(root.querySelector('[data-st=add]')); } });
root.addEventListener('click', e => {
  const b = e.target.closest('[data-st]'); if (!b) return;
  const a = b.dataset.st;
  if (a === 'find') find();
  else if (a === 'two') { read(); form.people.push({ name: '', color: Object.keys(H.COLORS).find(c => c !== form.people[0].color) }); draw('[name="name-1"]'); }
  else if (a === 'one') { read(); form.people.length = 1; draw('[name="name-0"]'); }
  else if (a === 'place') { read(); const p = find.places[Number(b.dataset.n)]; form.place = { ...form.place, city: p.city, latitude: p.latitude, longitude: p.longitude, timeZone: p.timeZone }; root.querySelector('[name="city-search"]').value = p.city; draw('[name="locale"]'); }
  else if (a === 'add') addCalendar(b);
  else if (a === 'remove') removeCalendar(b.dataset.id);
});
window.addEventListener('beforeunload', e => { if (form && dirty() && !busy) e.preventDefault(); });

(async () => {
  if (setup) {
    const mine = navigator.language || 'en-GB';
    form = { people: [{ name: '', color: 'green' }], place: { city: '', latitude: '', longitude: '', timeZone: '', locale: /^en-/i.test(mine) ? mine : 'en-GB' }, food: { avoid: [], without: [] } };
    draw('[name="name-0"]'); saved = JSON.stringify(read());
    return;
  }
  try { take(await api('GET', '/api/settings')); draw(); if (location.hash) document.querySelector(location.hash)?.scrollIntoView(); } catch (e) { root.innerHTML = `<p role="alert">${esc(e.message)}</p><a class="soft-button" href="/settings">Try again</a>`; }
})();
})();
