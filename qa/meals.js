'use strict';
// The week: planning, conflicts, what is missing. Run with: node qa/run.js meals
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lib = require('./lib'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const json = { 'Content-Type': 'application/json' };
const get = async () => (await fetch(O + '/api/state')).json();
const put = s => fetch(O + '/api/state', { method: 'POST', headers: json, body: JSON.stringify(s) });
const other = ops => fetch(O + '/api/household', { method: 'POST', headers: json, body: JSON.stringify({ ops }) }).then(r => assert.equal(r.status, 200));
const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const key = n => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: lib.TZ }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const day = n => W[new Date(key(n) + 'T12:00:00Z').getUTCDay()];
const DEV = { phone: [390, 844, true], small: [320, 640, true], wall: [1024, 748, true, true], wallup: [768, 1004, true, true], ipad: [1024, 748, true], web: [1440, 900, false] };
(async () => {
  await lib.start({ settings: { ...lib.SETTINGS, food: { avoid: ['chicken', 'meat', 'fish'], without: [] } } });
  const browser = await chromium.launch(lib.CHROME);
  const base = await get(); let pass = 0, fail = 0;
  const all = (await (await fetch(O + '/api/recipes?limit=60')).json()).recipes;
  const short = all.filter(r => r.pantry.missing.length), full = all.filter(r => r.pantry.needed && !r.pantry.missing.length);
  const slot = (r, n) => ({ mode: 'recipe', recipeId: r.id, title: r.title, totalTimeMinutes: r.totalTimeMinutes, sourceUrl: r.sourceUrl, date: key(n) });
  const meals = Object.fromEntries(W.map(d => [d, { breakfast: '', lunch: '', dinner: '' }]));
  meals[day(0)].dinner = slot(full[0], 0); meals[day(1)].dinner = slot(short[0], 1); meals[day(3)].dinner = slot(short[1], 3); meals[day(3)].lunch = { mode: 'manual', title: 'Leftovers', manual: 'Leftovers', date: key(3) };
  const need = [...new Set([...short[0].pantry.missing, ...short[1].pantry.missing].map(n => n.toLowerCase()))];
  const seed = { ...base, meals, shopping: [{ id: 1, name: 'Bin bags', checked: false }] };
  const isPhone = d => d === 'phone' || d === 'small';
  const open = async (dev, { scheme = 'light', tab = 'food', now } = {}) => {
    const [width, height, touch, kiosk] = DEV[dev];
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: dev === 'phone' || dev === 'small', colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: lib.TZ, locale: 'en-GB' });
    if (kiosk) await c.addInitScript(() => localStorage.setItem('home-kiosk', '1'));
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.errs.push('native ' + d.message()); d.dismiss(); }); p.setDefaultTimeout(6000);
    await p.goto(`${O}/?tab=${tab}${now ? `&now=${now}` : ''}`); await p.waitForFunction(() => document.querySelectorAll('.wk-day, .md-day').length === 7 && document.querySelector('#recipe-db-results [data-recipe-id]')); await p.waitForTimeout(500);
    p.phone = isPhone(dev); return p;
  };
  const says = (p, re) => p.waitForFunction(s => { const t = document.getElementById('home-toast'); return t?.classList.contains('is-visible') && new RegExp(s).test(t.innerText.replace(/\n/g, ' ')); }, re.source);
  // A card a day everywhere: one at a time on phones, the whole week on wider screens (v48).
  const row = (p, n) => p.locator(`.md-day[data-md="${key(n)}"]`);
  const change = async (p, n) => { if (p.phone) await p.locator(`.md-go[data-md-go="${key(n)}"]`).tap(); const c = row(p, n), b = c.locator('.md-change'); await (await b.count() ? b : c.locator('.md-main')).click(); };
  const focused = l => l.evaluate(e => e.contains(document.activeElement));
  const undo = p => p.locator('.home-toast-undo').click();
  const dinner = async n => (await get()).meals[day(n)].dinner;
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const check = async (name, dev, fn, opt = {}) => {
    if (only && !only.test(name)) return;
    await put(opt.state || seed); const p = await open(dev, opt);
    try { await fn(p); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 6).join(' | ')); if (out) await p.screenshot({ path: path.join(out, 'fail-' + name.replace(/\W+/g, '-').slice(0, 40) + '.png') }); }
    await p.context().close();
  };
  for (const [dev, scheme] of [['phone', 'light'], ['phone', 'dark'], ['small', 'light'], ['wall', 'light'], ['wall', 'dark'], ['wallup', 'light'], ['ipad', 'light'], ['web', 'light'], ['web', 'dark']]) await check(`${dev} ${scheme}: seven days, targets, contrast, no sideways scroll, list and sheet`, dev, async p => {
    const look = () => p.evaluate(() => {
      const rgb = c => { const x = rgb.x ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; }; const lum = c => { const v = rgb(c).slice(0, 3).map(n => { n /= 255; return n <= .03928 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return v[0] * .2126 + v[1] * .7152 + v[2] * .0722; };
      const bg = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
      const root = document.querySelector('dialog[open]') || document.querySelector('#tab-food'), bad = [], shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      for (const e of root.querySelectorAll('.md-title,.md-sub,.md-other *,.md-change,.md-pill,.md-go span,.wk-note,.wk-title,.wk-sub,.wk-other,.wk-cue,.wk-date *,.wk-missing *,.ms-row *,.ms-planned *,.plan-chip,.meals-view button,h2,h3')) { if (!shown(e) || !e.textContent.trim() || e.classList.contains('hb-sr')) continue; const a = lum(getComputedStyle(e).color), b = lum(bg(e)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (r < 4.5) bad.push(`${e.className || e.tagName} ${r.toFixed(2)}`); if (parseFloat(getComputedStyle(e).fontSize) < 13) bad.push(`small text ${e.className}`); }
      for (const e of root.querySelectorAll('.md-day:not([inert]) button,.md-go,.md-pill,.wk-open,.wk-missing button,.ms-row,.plan-chip,.meals-view button,.routine-sheet-close,.ms-planned :is(a,button)')) { const r = e.getBoundingClientRect(); if (r.width && (r.height < 43.5 || r.width < 43.5)) bad.push(`target ${e.className} ${r.width}x${r.height}`); }
      if (document.documentElement.scrollWidth > innerWidth) bad.push('scrolls sideways'); if (root.scrollWidth > root.clientWidth + (document.querySelector('.md-pager') && !root.matches('dialog') ? 17 : 1)) bad.push('content wider than its box');
      return bad;
    });
    assert.deepEqual(await look(), []); assert.equal(await p.locator('.wk-day, .md-day').count(), 7); assert.match((await row(p, 3).innerText()).replace(/\n/g, ' '), /Lunch Leftovers/);
    if (out) await p.screenshot({ path: path.join(out, `week-${dev}-${scheme}.png`) });
    await change(p, 1); await p.locator('.ms-row').first().waitFor(); await p.waitForTimeout(300); assert.deepEqual(await look(), []); if (out) await p.screenshot({ path: path.join(out, `sheet-${dev}-${scheme}.png`) });
  }, { scheme });
  await check('pick a recipe for an empty day, dated, then Undo', 'phone', async p => {
    await change(p, 2); const pick = p.locator('[data-ms-recipe]').first(); await pick.waitFor(); const title = await pick.locator('b').innerText(); await pick.tap(); await says(p, new RegExp(`${day(2)} dinner: ${title}`));
    const d = await dinner(2); assert.equal(d.date, key(2)); assert.ok(d.recipeId); assert.match(await row(p, 2).innerText(), new RegExp(title)); assert.ok(await focused(row(p, 2)), 'focus is back on the day');
    await undo(p); await says(p, /Undone/); assert.equal(await dinner(2), ''); assert.match(await row(p, 2).innerText(), /Nothing planned/);
  });
  await check('Eating out in two taps; swap it for typed words with Enter; Remove; Undo', 'phone', async p => {
    await change(p, 2); await p.getByRole('button', { name: 'Eating out' }).tap(); await says(p, /dinner: Eating out/); assert.equal((await dinner(2)).title, 'Eating out');
    await change(p, 2); assert.match(await p.locator('.ms-planned').innerText(), /Eating Out/i); await p.fill('#ms-input', "Dosa at Amma's"); await p.keyboard.press('Enter'); await says(p, /Dosa at Amma/); assert.equal((await dinner(2)).title, "Dosa at Amma's");
    await change(p, 2); await p.locator('[data-ms=remove]').tap(); await says(p, /Removed/); assert.equal(await dinner(2), ''); await undo(p); await says(p, /Undone/); assert.equal((await dinner(2)).title, "Dosa at Amma's");
  });
  await check('search in the sheet; an exact name and Enter picks the recipe, not the words', 'web', async p => {
    await change(p, 2); assert.equal(await p.evaluate(() => document.activeElement.id), 'ms-input'); await p.keyboard.type(full[1].title); await p.waitForFunction(t => [...document.querySelectorAll('[data-ms-recipe] b')].some(b => b.textContent.toLowerCase() === t.toLowerCase()), full[1].title); await p.keyboard.press('Enter'); await says(p, /dinner:/); assert.equal((await dinner(2)).recipeId, full[1].id);
    await change(p, 4); await p.keyboard.type('<b>zzz</b>'); await p.getByText('No recipe matches').waitFor(); assert.equal(await p.locator('.ms-row b b').count(), 0, 'typed text is never HTML');
  });
  await check('lunch from the same sheet leaves dinner alone', 'phone', async p => {
    await change(p, 1); await p.locator('[data-ms-type=lunch]').tap(); assert.match(await p.locator('#meal-sheet-title').innerText(), /lunch/); assert.equal(await p.locator('.ms-planned').count(), 0); await p.getByRole('button', { name: 'Leftovers', exact: true }).tap(); await says(p, /lunch: Leftovers/);
    const m = (await get()).meals[day(1)]; assert.equal(m.lunch.title, 'Leftovers'); assert.equal(m.dinner.recipeId, short[0].id);
  });
  await check('missing for the week: the number, then the names, then one tap; Undo', 'phone', async p => {
    const pill = p.locator('[data-md-buy]'), box = p.locator('#md-buy'); await pill.waitFor(); assert.match(await pill.innerText(), new RegExp(`^\\s*${need.length} to buy`)); assert.ok(!await box.isVisible(), 'the names come before anything is added'); await pill.tap(); const text = (await box.innerText()).toLowerCase(); for (const n of need) assert.ok(text.includes(n), `${n} in ${text}`);
    await box.locator('button').tap(); await says(p, new RegExp(`Added ${need.length} to shopping`)); assert.deepEqual((await get()).shopping.map(i => i.name.toLowerCase()).sort(), [...need, 'bin bags'].sort()); await pill.waitFor({ state: 'detached' }); // silence means fine
    await undo(p); await says(p, /Undone/); assert.equal((await get()).shopping.length, 1); await pill.waitFor();
  });
  // The 15 second refresh is left running here: it must never make someone else's plan look like the one you saw.
  const pasta = () => other([{ op: 'meal.set', day: day(2), mealType: 'dinner', slot: { title: 'Theo pasta' } }]);
  await check('someone else plans it while the sheet is open: said, nothing can be tapped by accident, then a fresh choice', 'phone', async p => {
    await change(p, 2); await p.locator('[data-ms-recipe]').first().waitFor(); await pasta(); await p.evaluate(() => fetchState({ background: true })); await p.locator('.ms-changed').waitFor(); assert.match(await p.locator('.ms-changed').innerText(), /Theo Pasta was just planned/i);
    assert.equal(await p.locator('#meal-sheet :is([data-ms-text],[data-ms-recipe],[data-ms=remove]):not([disabled])').count(), 0); if (out) await p.screenshot({ path: path.join(out, 'changed.png') });
    await p.fill('#ms-input', 'Pizza'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); assert.equal((await dinner(2)).title, 'Theo pasta'); await p.fill('#ms-input', ''); await p.locator('[data-ms=again]').tap(); await p.getByRole('button', { name: 'Takeaway', exact: true }).tap(); await says(p, /dinner: Takeaway/);
    await undo(p); await says(p, /Undone/); assert.equal((await dinner(2)).title, 'Theo pasta');
  });
  await check('someone else plans it just before the tap: refused, then the same notice; Keep it closes', 'phone', async p => {
    await change(p, 2); await p.locator('[data-ms-recipe]').first().waitFor(); await pasta(); await p.getByRole('button', { name: 'Takeaway', exact: true }).tap(); await p.locator('.ms-changed').waitFor(); assert.equal((await dinner(2)).title, 'Theo pasta');
    await p.locator('[data-ms=keep]').tap(); assert.equal(await p.locator('#meal-sheet[open]').count(), 0); assert.match(await row(p, 2).innerText(), /Theo Pasta/i);
  });
  const lose = async r => { await r.fetch(); await r.abort(); };
  await check('saved but the reply was lost, sheet closed: not confirmed, and Retry settles it', 'phone', async p => {
    await change(p, 2); await p.locator('.ms-row').first().waitFor(); await p.route('**/api/household', async r => { await r.fetch(); await new Promise(x => setTimeout(x, 500)); await r.abort(); }); await p.getByRole('button', { name: 'Takeaway', exact: true }).tap(); await p.locator('[data-ms=close]').tap(); await says(p, /Not confirmed: .* Retry/); assert.equal((await dinner(2)).title, 'Takeaway');
    await p.unrouteAll({ behavior: 'ignoreErrors' }); await undo(p); await says(p, /dinner: Takeaway/); await undo(p); await says(p, /Undone/); assert.equal(await dinner(2), '');
  });
  await check('saved but the reply was lost, sheet open: another choice is not blamed on another device', 'phone', async p => {
    await change(p, 2); await p.locator('.ms-row').first().waitFor(); await p.route('**/api/household', lose); await p.getByRole('button', { name: 'Takeaway', exact: true }).tap(); await p.waitForFunction(() => /may have saved/.test(document.getElementById('ms-error').textContent)); await p.unroute('**/api/household', lose);
    await p.getByRole('button', { name: 'Eating out', exact: true }).tap(); await says(p, /dinner: Eating out/); assert.equal((await dinner(2)).title, 'Eating out');
  });
  await check('left open past midnight: nothing is saved to next week', 'phone', async p => {
    await change(p, 0); await p.locator('.ms-row').first().waitFor(); await p.evaluate(() => { const now = HomeClock.now; HomeClock.now = () => new Date(now().getTime() + 864e5); }); await p.getByRole('button', { name: 'Takeaway', exact: true }).tap(); await says(p, /day has passed/); assert.equal((await dinner(0)).recipeId, full[0].id); assert.equal(await p.locator('#meal-sheet[open]').count(), 0);
  });
  const bare = r => r.fulfill({ json: { recipes: { [full[0].id]: { needed: 6, covered: 6, missing: [] }, [short[0].id]: { needed: 5, covered: 4, missing: ['Bin bags'] }, [short[1].id]: { needed: 0, covered: 0, missing: [] } } } });
  await check('a recipe with no saved ingredients is never counted as covered', 'phone', async p => {
    await p.route('**/api/recipes/coverage*', bare); await p.reload(); await p.getByText('Not checked').waitFor(); assert.match(await row(p, 3).innerText(), /no ingredients saved/); const t = await p.locator('#meals-week-list').innerText(); assert.doesNotMatch(t, /Everything missing/); assert.ok(await p.getByText('Not checked').isVisible()); assert.match(t, new RegExp(`Not checked: ${short[1].title}`, 'i')); if (out) await p.screenshot({ path: path.join(out, 'unchecked.png') });
  });
  const MEAT = ['chicken', 'fish', 'meat'];
  await check('what the home would rather not eat is not suggested; searching still finds it, after the rest', 'phone', async p => {
    const labels = () => p.locator('[data-ms-recipe]').evaluateAll(l => l.map(e => (e.querySelector('small')?.textContent.split(',')[0] || '').toLowerCase()));
    await change(p, 2); await p.locator('[data-ms-recipe]').first().waitFor(); const offered = await labels(); assert.ok(offered.length >= 3 && offered.includes('veg'), offered.join()); assert.ok(!offered.some(t => MEAT.includes(t)), offered.join());
    await p.fill('#ms-input', 'chicken'); await p.waitForFunction(() => document.querySelector('#ms-results h3')?.textContent === 'Recipes' && document.querySelector('[data-ms-recipe]')); assert.ok((await labels()).includes('chicken'));
    await p.fill('#ms-input', 'rice'); await p.waitForFunction(() => [...document.querySelectorAll('[data-ms-recipe]')].some(e => /Vegetable Fried Rice/i.test(e.textContent))); const found = await labels(), meat = found.findIndex(t => MEAT.includes(t)); assert.ok(meat < 0 || meat > found.lastIndexOf('veg'), found.join());
  });
  await check('the ideas never offer what the home would rather not eat; All recipes keeps it', 'web', async p => {
    const ideas = () => p.evaluate(() => recipeDb.daily.map(r => r.kind));
    for (let i = 0; i < 12; i++) { await p.evaluate(() => refreshDailyRecipeIdeas(true)); const l = await ideas(); assert.equal(l.length, 3); assert.ok(!l.some(x => MEAT.includes(x)), l.join()); }
    await p.evaluate(() => HomeMeals.show('all')); await p.fill('#recipe-db-search', 'chicken'); await p.waitForFunction(() => /chicken/i.test(document.querySelector('#recipe-db-results .recipe-card-title')?.textContent || ''));
  });
  await check('recipes and ideas fail on their own, and load again by themselves', 'phone', async p => {
    const until = Date.now() + 4000; await p.route('**/api/recipes?*', r => /limit=12\b/.test(r.request().url()) && Date.now() < until ? r.fulfill({ status: 500, json: { error: 'locked' } }) : r.continue()); await p.reload(); await p.evaluate(() => HomeMeals.show('all')); await p.getByText('Could not load recipes').waitFor(); assert.equal(await p.locator('#today-recipe-ideas .text-danger').count(), 0, 'the ideas are not dragged down'); await p.locator('#recipe-db-results [data-recipe-id]').first().waitFor({ timeout: 12000 });
  });
  await check('no connection: the sheet stays open, says so, and works on the next try', 'phone', async p => {
    await change(p, 2); await p.locator('[data-ms-recipe]').first().waitFor(); const cut = r => r.abort(); await p.route('**/api/household', cut); await p.getByRole('button', { name: 'Takeaway' }).tap(); await p.waitForFunction(() => /Not confirmed/.test(document.getElementById('ms-error').textContent)); assert.equal(await dinner(2), ''); assert.match(await row(p, 2).innerText(), /Nothing planned/);
    await p.unroute('**/api/household', cut); await p.getByRole('button', { name: 'Takeaway' }).tap(); await says(p, /Takeaway/);
  });
  await check('recipes can’t load: a meal can still be typed', 'phone', async p => { await p.route('**/api/recipes?*', r => r.abort()); await change(p, 2); await p.getByText('Recipes couldn’t load').waitFor(); await p.fill('#ms-input', 'Maggi'); await p.getByRole('button', { name: /Just write/ }).tap(); await says(p, /Maggi/); });
  const thu = { ...seed, meals: { ...meals, [day(0)]: { breakfast: '', lunch: '', dinner: { title: 'Next week pasta', mode: 'manual', manual: 'Next week pasta', date: key(7) } } } };
  await check('a meal planned a week early says which day it is for', 'phone', async p => { assert.match(await row(p, 0).innerText(), new RegExp(`for ${day(0).slice(0, 3)} ${Number(key(7).slice(8))} `)); }, { state: thu });
  await check('web: a lunch under its day opens lunch, and focus comes back to that day', 'web', async p => {
    const b = row(p, 3).locator('.md-other'); await b.click(); assert.match(await p.locator('#meal-sheet-title').innerText(), new RegExp(`${day(3)} lunch`)); await p.keyboard.press('Escape'); assert.ok(await focused(row(p, 3)));
    await change(p, 2); await p.locator('[data-ms-type=breakfast]').click(); await p.locator('#meal-sheet').getByRole('button', { name: 'Leftovers' }).click(); await says(p, /breakfast: Leftovers/); assert.match((await row(p, 2).innerText()).replace(/\n/g, ' '), /Breakfast Leftovers/);
  });
  await check('kitchen screen: the week can be changed; the sheet closes when the screen goes quiet', 'wall', async p => { await p.evaluate(() => { switchTab('food'); HomeMeals.show('week'); }); assert.ok(await p.locator('#meals-week').isVisible()); assert.ok(await p.locator('.hb-top-date').isVisible(), 'the date stays beside the clock'); await change(p, 1); await p.locator('#meal-sheet[open]').waitFor(); await p.evaluate(() => HomeIdle.enter()); await p.waitForFunction(() => !document.getElementById('meal-sheet').open); }, { tab: 'today' });
  await check('review leftover: adding back an item whose tick is still waiting keeps it', 'phone', async p => {
    const cut = r => r.abort(); await p.route('**/api/household', cut); await p.evaluate(() => switchTab('shopping')); await p.locator('.shopping-row').first().tap(); await p.locator('#shopping-offline').waitFor(); await p.unroute('**/api/household', cut);
    await p.fill('#shop-input-name', 'bin bags'); await p.locator('#tab-shopping .find-or-add-submit').tap(); await p.locator('.shopping-row', { hasText: 'Bin Bags' }).waitFor(); await p.waitForFunction(() => localStorage.getItem('home-shopping-ticks') === '[]'); await p.waitForTimeout(500);
    assert.deepEqual((await get()).shopping.map(i => i.name), ['Bin bags']); assert.equal(await p.locator('.shopping-row').count(), 1);
  });
  await check('review leftover: a background redraw leaves the keyboard where it was', 'web', async p => {
    await p.evaluate(() => HomeMeals.show('all')); const b = p.locator('#recipe-db-results .recipe-open').nth(2); await b.focus(); const id = await p.evaluate(() => document.activeElement.closest('.recipe-card').dataset.recipeId);
    for (const go of [() => renderAll(), () => { recipeDb.recipes = recipeDb.recipes.map(r => ({ ...r, totalTimeMinutes: (r.totalTimeMinutes || 0) + 1 })); renderRecipeDbResults(); }]) { await p.evaluate(go); assert.equal(await p.evaluate(() => document.activeElement.classList.contains('recipe-open') && document.activeElement.closest('.recipe-card').dataset.recipeId), id); }
    await row(p, 0).evaluate(() => HomeMeals.show('week')); await row(p, 2).locator('.md-main').focus(); await other([{ op: 'meal.set', day: day(4), mealType: 'dinner', slot: { title: 'Pizza' } }]); await p.evaluate(() => fetchState({ background: true })); await p.locator('.md-title', { hasText: 'Pizza' }).waitFor(); assert.ok(await focused(row(p, 2)));
  });
  await put(base); await browser.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
