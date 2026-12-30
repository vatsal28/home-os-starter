'use strict';
// The first open, and the settings page. Run with: node qa/run.js setup
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const lib = require('./lib'), look = require('./look'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const LINK = 'https://calendar.demo.invalid/family-0123456789secret.ics';
(async () => {
  const browser = await chromium.launch(lib.CHROME); let pass = 0, fail = 0;
  const open = async (where, { w = 390, h = 844, scheme = 'light' } = {}) => { const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: scheme, reducedMotion: 'reduce', locale: 'en-GB' }), p = await c.newPage(); p.errs = []; p.said = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.said.push(d.message()); d.accept(); }); p.setDefaultTimeout(6000); await p.goto(O + where); return p; };
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  // Each check has a home of its own: `settings: null` is a home before the first open.
  const check = async (name, options, fn) => {
    if (only && !only.test(name)) return;
    const app = await lib.start(options); let p;
    try { p = await open(options.where || '/settings', options); await fn(p, app); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 12).join(' | ')); if (out && p) await p.screenshot({ path: path.join(out, `fail-${name.replace(/\W+/g, '-').slice(0, 40)}.png`) }).catch(() => {}); }
    await p?.context().close(); await lib.stop();
  };
  const NEW = { settings: null, fill: false, where: '/' }, said = (p, id, re) => p.waitForFunction(([i, s]) => new RegExp(s).test(document.getElementById(i)?.textContent || ''), [id, re.source]);
  const person = async (p, i, name, color) => { await p.fill(`[name=name-${i}]`, name); await p.locator(`[name=color-${i}][value=${color}]`).check({ force: true }); };

  await check('two adults: names, colours, city, food, and Today is there', NEW, async (p, app) => {
    await p.waitForURL('**/setup'); await p.locator('h1', { hasText: 'Welcome home' }).waitFor(); assert.equal(await p.locator('#calendars, #reach, #look').count(), 0, 'only what is needed to start');
    await person(p, 0, 'Kim', 'teal'); await p.locator('[data-st=two]').tap(); assert.equal(await p.evaluate(() => document.activeElement.name), 'name-1'); await person(p, 1, 'Lee', 'orange'); assert.ok(await p.locator('[name=color-1][value=teal]').isDisabled(), 'the other one’s colour is taken');
    await p.fill('[name=city-search]', 'Lisbon'); await p.locator('[data-st=find]').tap(); await p.locator('[data-st=place]').first().tap(); assert.match(await p.locator('.st-now').innerText(), /Lisbon\s+Europe\/Lisbon/);
    await p.locator('[name=avoid][value=fish]').check({ force: true }); await p.fill('[name=without]', 'olives, mushrooms'); await p.locator('.st-foot button').tap(); await p.waitForURL(u => u.pathname === '/'); await p.locator('.pt-dinner').waitFor();
    const s = app.settings.value; assert.deepEqual(s.people, [{ name: 'Kim', color: 'teal' }, { name: 'Lee', color: 'orange' }]); assert.equal(s.place.timeZone, 'Europe/Lisbon'); assert.deepEqual(s.food, { avoid: ['fish'], without: ['olives', 'mushrooms'] });
    assert.deepEqual(await p.locator('.pt-name > span:first-child').allInnerTexts(), ['Kim', 'Lee']); assert.match(await p.locator('.up-next').innerText(), /Add a calendar/); await p.locator('.up-next').tap(); await p.waitForURL('**/settings#calendars'); await p.locator('#calendars').waitFor();
  });
  await check('one adult: no owner anywhere, no "together"', NEW, async p => {
    await person(p, 0, 'Kim', 'purple'); await p.fill('[name=city-search]', 'Lisbon'); await p.keyboard.press('Enter'); await p.locator('[data-st=place]').first().tap(); await p.locator('.st-foot button').tap(); await p.locator('.pt-dinner').waitFor();
    assert.equal(await p.locator('.pt-name').count(), 1); await p.locator('#add-fab').tap(); await p.locator('[data-add=chore]').tap(); assert.equal(await p.locator('.add-who').count(), 0); await p.fill('#add-chore-name', 'Bins'); await p.locator('#add-chore-submit').tap(); await p.locator('.pt-row', { hasText: 'Bins' }).waitFor(); assert.equal(await p.locator('.pt-who').count(), 0);
    await p.locator('.pt-row .pt-title').tap(); assert.deepEqual((await p.locator('.pt-acts:visible button').allInnerTexts()).map(t => t.trim()).filter(Boolean), ['Tomorrow'], 'nobody to give it to'); await p.locator('#top3-manage').tap(); await p.locator('[data-top3-add]').tap(); assert.equal(await p.locator('.top3-owner').count(), 0); assert.doesNotMatch(await p.locator('body').innerText(), /Together|Either/);
  });
  await check('without the city search, the position can be typed', { ...NEW, places: async () => { throw new Error('off'); } }, async (p, app) => {
    await person(p, 0, 'Kim', 'green'); await p.locator('.st-foot button').tap(); await said(p, 'st-said', /Find your city/); await p.fill('[name=city-search]', 'Pune'); await p.locator('[data-st=find]').tap(); await p.waitForFunction(() => /not available/.test(document.getElementById('st-places').textContent));
    await p.fill('[name=city]', 'Pune'); await p.fill('[name=latitude]', '18.52'); await p.fill('[name=longitude]', '73.86'); await p.fill('[name=timeZone]', 'Asia/Nowhere'); await p.locator('.st-foot button').tap(); await said(p, 'st-said', /time zone/); assert.equal(await p.inputValue('[name=name-0]'), 'Kim', 'nothing typed is lost'); await p.fill('[name=timeZone]', 'Asia/Kolkata'); await p.locator('.st-foot button').tap(); await p.locator('.pt-dinner').waitFor(); assert.equal(app.settings.value.place.city, 'Pune');
  });
  await check('settings: another name and colour reach Today; an open page offers the update', {}, async (p, app) => {
    const other = await p.context().newPage(); await other.goto(`${O}/?tab=today`); await other.locator('.pt-name').first().waitFor();
    await person(p, 0, 'Mia', 'blue'); await p.locator('[name=tile][value=walks]').check({ force: true }); await p.locator('.st-foot button').tap(); await said(p, 'st-said', /Saved/); assert.equal(app.settings.value.people[0].name, 'Mia');
    await other.evaluate(() => window.dispatchEvent(new Event('focus'))); await other.locator('#home-update-notice').waitFor(); other.on('dialog', d => d.accept()); await other.locator('#home-update-notice button').click(); await other.locator('.pt-name', { hasText: 'Mia' }).waitFor(); assert.equal(await other.locator('.pt-walks').count(), 2); assert.equal(await other.locator('.pt-name.is-a').evaluate(e => getComputedStyle(e).color), 'rgb(29, 95, 174)');
  });
  await check('a calendar: added, working, renamed owner, removed, and its link never shown again', { settings: { people: [{ name: 'Kim', color: 'green' }, { name: 'Lee', color: 'pink' }], place: { city: 'Lisbon', latitude: 38.72, longitude: -9.14, timeZone: 'Europe/Lisbon', locale: 'en-GB' } }, fill: false }, async (p, app) => {
    const seen = []; p.on('response', async r => { if (r.url().startsWith(O)) seen.push(await r.text().catch(() => '')); }); assert.equal(await p.locator('[name=cal-url]').evaluate(e => getComputedStyle(e).webkitTextSecurity), 'disc', 'nobody reads it over a shoulder');
    await p.fill('[name=cal-name]', 'Family'); await p.fill('[name=cal-url]', 'http://calendar.demo.invalid/x.ics'); await p.locator('[data-st=add]').tap(); await said(p, 'st-cal', /https/); await p.fill('[name=cal-url]', LINK.replace('https', 'webcal')); await p.locator('[data-st=add]').tap(); await said(p, 'st-cal', /Added Family\. \d+ events found/);
    assert.match(await p.locator('#calendars .st-list li').innerText(), /Family[\s\S]*Both,\s+Working/); assert.equal(await p.inputValue('[name=cal-url]'), ''); assert.equal(app.settings.value.calendars[0].url, LINK); await p.reload(); await p.locator('#calendars .st-list li').waitFor(); assert.ok(!seen.concat(await p.content()).some(t => t.includes('0123456789secret')), 'not in the page and not in any answer');
    await p.locator('[data-st=remove]').tap(); await said(p, 'st-cal', /Removed Family/); assert.match(p.said.join(), /Remove "Family"/); assert.deepEqual(app.settings.value.calendars, []);
  });
  await check('a calendar that can not be read is said, and not saved', { fetchCalendar: async () => { throw Object.assign(new Error('The calendar service refused the link. Make a new link and paste it again.'), { code: 'gone' }); } }, async (p, app) => { const n = app.settings.value.calendars.length; await p.fill('[name=cal-name]', 'Work'); await p.fill('[name=cal-url]', LINK); await p.locator('[data-st=add]').tap(); await said(p, 'st-cal', /refused the link/); assert.equal(app.settings.value.calendars.length, n); });
  await check('two people change settings at once: the second is told', {}, async (p, app) => { await p.fill('[name=name-0]', 'Mia'); assert.ok(app.settings.save({ theme: 'dark' }, app.settings.value.version).ok); await p.locator('.st-foot button').tap(); await said(p, 'st-said', /another device/); assert.equal(app.settings.value.people[0].name, 'Maya'); });
  await check('leaving with something unsaved asks first', {}, async p => { await p.fill('[name=name-0]', 'Mia'); await p.locator('a.soft-button').first().tap(); await p.waitForURL(u => u.pathname === '/'); assert.equal(p.said.length, 1); });
  await check('the second adult moves out: asked, and nothing is lost', {}, async (p, app) => { const n = app.chores.readChores().length; await p.locator('[data-st=one]').tap(); await p.locator('.st-foot button').tap(); await said(p, 'st-said', /Saved/); assert.match(p.said[0], /Remove Theo\?.*go to Maya/); await p.goto(`${O}/?tab=today`); await p.locator('.pt-name').waitFor(); assert.equal(await p.locator('.pt-name').count(), 1); assert.equal(app.chores.readChores().length, n); });
  for (const [w, h] of [[390, 844], [320, 640], [1024, 748], [1440, 900]]) for (const scheme of ['light', 'dark']) for (const [name, options] of [['setup', NEW], ['settings', {}]]) await check(`${name} at ${w}x${h}, ${scheme}: readable, big enough to tap, no sideways scroll`, { ...options, w, h, scheme }, async p => {
    await p.locator('.st-foot button').waitFor(); if (name === 'setup') await p.locator('[data-st=two]').tap(); for (const d of await p.locator('summary').all()) await d.click(); await p.waitForTimeout(200); const bad = await look(p); if (out) await p.screenshot({ path: path.join(out, `${name}-${w}-${scheme}.png`), fullPage: true }); assert.deepEqual(bad, []);
  });
  await browser.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
