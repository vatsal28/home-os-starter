'use strict';
// One recipe: what is at home, what to buy, step by step. Run with: node qa/run.js recipe
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Detail = require('../server/recipeDetail');
const lib = require('./lib'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const json = { 'Content-Type': 'application/json' };
const get = async () => (await fetch(O + '/api/state')).json();
const put = s => fetch(O + '/api/state', { method: 'POST', headers: json, body: JSON.stringify(s) });
const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const key = n => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: lib.TZ }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const day = n => W[new Date(key(n) + 'T12:00:00Z').getUTCDay()];
const DEV = { phone: [390, 844, true], small: [320, 640, true], wall: [1024, 748, true, true], wallup: [768, 1004, true, true], ipad: [1024, 748, true], web: [1440, 900, false] };
(async () => {
  await lib.start();
  const browser = await chromium.launch(lib.CHROME);
  const base = await get(); let pass = 0, fail = 0;
  const all = (await (await fetch(O + '/api/recipes?limit=60')).json()).recipes;
  const dish = all.find(r => r.isVegetarian), pantry = [{ id: 'a', name: 'Milk' }, { id: 'b', name: 'Paneer' }, { id: 'c', name: 'Cumin seeds' }];
  const raw = [{ item: 'Paneer', quantity: '200 g', notes: 'cubed' }, { item: 'Coconut milk', quantity: '1 tin' }, { item: 'Salt', quantity: 'not specified' }, { item: 'Pomegranate seeds', quantity: '1 handful' }, { item: 'Tamarind paste' }, { item: '<img src=x onerror=alert(1)>' }];
  const how = ['1. Fry the paneer until the edges catch, then take it out and keep it warm while you make everything else in the same pan.', 'Pour in the coconut milk.', 'Averylongwordwithnospaces'.repeat(6), '<b>Serve</b>'];
  const made = (list = raw, steps = how, more = {}) => ({ recipe: { ...dish, servings: '2', sourceUrl: 'https://example.com/r', ...more, list: Detail.ingredients(list, pantry), steps: Detail.steps(steps), yields: Detail.servings(more.servings ?? '2'), edit: { ingredients: '', steps: '' } } });
  const slot = n => ({ mode: 'recipe', recipeId: dish.id, title: dish.title, totalTimeMinutes: 30, sourceUrl: 'https://example.com/r', date: key(n) });
  const meals = Object.fromEntries(W.map(d => [d, { breakfast: '', lunch: '', dinner: '' }])); meals[day(0)].dinner = slot(0); meals[day(2)].lunch = slot(2);
  const seed = { ...base, meals, shopping: [{ id: 1, name: 'Bin bags', checked: false }] };
  const open = async (dev, { scheme = 'light', tab = 'food', answer = made() } = {}) => {
    const [width, height, touch, kiosk] = DEV[dev];
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: dev === 'phone' || dev === 'small', colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: lib.TZ, locale: 'en-GB' });
    if (kiosk) await c.addInitScript(() => localStorage.setItem('home-kiosk', '1'));
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.errs.push('native ' + d.message()); d.dismiss(); }); p.setDefaultTimeout(6000);
    p.answer = answer; await p.route(/\/api\/recipes\/\d+$/, r => typeof p.answer === 'function' ? p.answer(r) : r.fulfill({ json: p.answer }));
    await p.goto(`${O}/?tab=${tab}`); await p.waitForFunction(() => document.querySelector('.wk-day, .md-day, .wk-note') && document.querySelector('#recipe-db-results [data-recipe-id]') && !recipeDb.ideasLoading); await p.waitForTimeout(500);
    return p;
  };
  const says = (p, re) => p.waitForFunction(s => { const t = document.getElementById('home-toast'); return t?.classList.contains('is-visible') && new RegExp(s).test(t.innerText.replace(/\n/g, ' ')); }, re.source);
  const page = p => p.locator('#recipe-page[open]'), ready = p => p.locator('#recipe-page[open] :is(.rp-two, .rp-seg, .rp-none)').first().waitFor();
  const top = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(x => x.getClientRects().length), r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && (x === e || e.contains(x)); }, sel);
  const method = p => p.locator('[data-rp-pane=how]').tap(); // phones: the other half (v45)
  const list = async () => (await get()).shopping.map(i => i.name);
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const check = async (name, dev, fn, opt = {}) => {
    if (only && !only.test(name)) return;
    await put(seed); const p = await open(dev, opt);
    try { await fn(p); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 6).join(' | ')); if (out) await p.screenshot({ path: path.join(out, 'fail-' + name.replace(/\W+/g, '-').slice(0, 40) + '.png') }); }
    await p.context().close();
  };
  // The page's whole clock, minutes ahead of now.
  const ahead = (p, m) => p.evaluate(x => { const Real = window.__Date = window.__Date || Date; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + x * 60000); } static now() { return Real.now() + x * 60000; } }; }, m);
  const showAll = p => p.evaluate(() => HomeMeals.show('all'));
  for (const [dev, scheme] of [['phone', 'light'], ['phone', 'dark'], ['small', 'light'], ['wall', 'light'], ['wall', 'dark'], ['wallup', 'light'], ['ipad', 'light'], ['web', 'light'], ['web', 'dark']]) await check(`${dev} ${scheme}: contrast, targets, nothing wider than the page`, dev, async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p);
    const bad = await p.evaluate(() => {
      const rgb = c => { const x = rgb.x ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; }; const lum = c => { const v = rgb(c).slice(0, 3).map(n => { n /= 255; return n <= .03928 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return v[0] * .2126 + v[1] * .7152 + v[2] * .0722; };
      const bg = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } };
      const root = document.querySelector('#recipe-page'), body = root.querySelector('.routine-sheet-body'), res = [];
      for (const e of root.querySelectorAll('p,b,small,h2,h3,h4,.rp-said,.rp-amount,.rp-steps span,.soft-button,.primary-button')) { if (!e.getClientRects().length || !e.textContent.trim()) continue; const a = lum(getComputedStyle(e).color), b = lum(bg(e)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (r < 4.5) res.push(`${e.className || e.tagName} ${r.toFixed(2)}`); }
      for (const e of root.querySelectorAll('button,a')) { const r = e.getBoundingClientRect(); if (r.width && (r.height < 43.5 || r.width < 43.5)) res.push(`target ${e.className} ${r.width}x${r.height}`); }
      if (body.scrollWidth > body.clientWidth + 1) res.push('wider than the page'); const r = root.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) res.push('off screen'); return res;
    });
    assert.deepEqual(bad, []); if (out) await p.screenshot({ path: path.join(out, `page-${dev}-${scheme}.png`) });
  }, { scheme });
  await check('it says what is at home and why, and never runs what a caption contains', 'phone', async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); const t = await page(p).innerText();
    for (const s of ['cubed', 'in the pantry', 'you have: Milk', 'Usually at home', 'to buy', '200 g', 'serves 2', 'Planned for tonight and']) assert.ok(t.includes(s), `${s} in ${t}`);
    assert.match(await p.locator('.is-usual').innerText(), /Salt/, 'an assumption is kept apart from what the pantry really has'); assert.doesNotMatch(await p.locator('.rp-list').first().innerText(), /Salt/);
    await method(p); assert.ok((await page(p).innerText()).includes('<b>Serve</b>'));
    assert.doesNotMatch(t, /not specified|you have: Cumin/); assert.equal(await p.locator('#recipe-page img, .rp-cards p b').count(), 0); assert.equal(await p.locator('.rp-cards li').count(), 4);
  });
  const ways = [['a recipe card, anywhere on it', 'phone', 'food', async p => { await showAll(p); const b = await p.locator('#recipe-db-results .rt-sub').first().boundingBox(); await p.touchscreen.tap(b.x + 40, b.y + b.height / 2); }, '.recipe-open'], ['an idea card', 'phone', 'food', p => p.locator('#today-recipe-ideas .recipe-open').first().tap(), '.recipe-open'],
    ['tonight on the phone', 'phone', 'today', p => p.locator('.pt-dinner').tap(), '.pt-dinner'], ['tonight on the kitchen screen', 'wall', 'today', p => p.locator('.pt-dinner').tap(), '.pt-dinner'], ['tonight on the upright kitchen screen', 'wallup', 'today', p => p.locator('.pt-dinner').tap(), '.pt-dinner'], ['tonight on web', 'web', 'today', p => p.locator('.pt-dinner').click(), '.pt-dinner'], ['a day in the week on web', 'web', 'food', p => p.locator('.md-main').first().click(), '.md-main']];
  for (const [name, dev, tab, go, back] of ways) await check(`opens from ${name}, and focus goes back there`, dev, async p => { await go(p); await ready(p); await p.keyboard.press('Escape'); assert.equal(await page(p).count(), 0); assert.ok(await p.evaluate(s => document.activeElement.matches(s), back), await p.evaluate(() => document.activeElement.className)); }, { tab });
  await check('opens from the meal sheet, on top of it, and closes back to it', 'phone', async p => { await p.locator('.md-day:not([inert]) .md-change').tap(); await p.locator('.ms-planned [data-open-recipe]').tap(); await ready(p); assert.ok(await top(p, '[data-rp=close]')); await p.locator('[data-rp=close]').tap(); assert.equal(await p.locator('#meal-sheet[open]').count(), 1); assert.ok(await p.evaluate(() => document.activeElement.matches('.ms-planned [data-open-recipe]'))); });
  for (const dev of ['phone', 'web']) await check(`${dev}: Plan and Delete live on the recipe; Delete asks first and Cancel is safe`, dev, async p => {
    await showAll(p); assert.equal(await p.locator('#recipe-db-results :is(.recipe-plan-button, .recipe-overflow-trigger)').count(), 0); const tile = p.locator('#recipe-db-results .recipe-open').first(), id = await tile.getAttribute('data-open-recipe'), title = await tile.getAttribute('data-title'); p.answer = made(raw, how, { id: Number(id), title }); await tile.click(); await ready(p); await p.locator('[data-rp=delete]').click();
    assert.equal(await page(p).count(), 0); await p.locator('#recipe-delete-modal.is-open').waitFor(); assert.match(await p.locator('#recipe-delete-modal-copy').innerText(), new RegExp(title, 'i')); assert.ok(await p.evaluate(() => document.activeElement.matches('.recipe-delete-cancel'))); await p.locator('.recipe-delete-cancel').click(); assert.equal((await fetch(`${O}/api/recipes/${id}`)).status, 200);
  });
  await check('add one, then the rest; Undo is reachable on the page', 'phone', async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); await p.locator('[data-rp-buy="Pomegranate seeds"]').tap(); await says(p, /Added 1 to shopping/); assert.ok((await list()).includes('Pomegranate seeds')); await p.locator('.rp-ing.is-listed', { hasText: 'Pomegranate' }).getByText('on the list').waitFor(); assert.ok(await top(p, '.home-toast-undo'));
    await p.locator('.home-toast-undo').tap(); await says(p, /Undone/); assert.deepEqual(await list(), ['Bin bags']); await p.locator('[data-rp=all]').tap(); await says(p, /Added 3 to shopping/); assert.equal((await list()).length, 4); assert.equal(await p.locator('[data-rp-buy], [data-rp=all]').count(), 0); assert.ok(await p.evaluate(() => !!document.activeElement.closest('#recipe-page')));
  });
  await check('Plan from a dish that is only in the plan, not in any list', 'phone', async p => { await p.evaluate(() => { recipeDb.recipes = []; recipeDb.daily = []; }); await p.evaluate(({ id, t }) => HomeRecipe.open(id, { title: t }), { id: dish.id, t: dish.title }); await ready(p); await p.locator('[data-rp=plan]').tap(); await p.locator('#plan-sheet').waitFor(); assert.equal(await page(p).count(), 0); await p.locator('#plan-sheet-days .plan-chip').nth(3).tap(); await p.locator('#plan-sheet-confirm').tap(); await says(p, /Planned for/); const m = (await get()).meals[day(3)]; assert.ok([m.dinner, m.lunch, m.breakfast].some(x => x && x.recipeId === dish.id)); });
  await check('nothing saved: says so once, with the original', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); const t = await page(p).innerText(); assert.match(t, /Only the name is saved so far/); assert.equal(await p.locator('#recipe-page a:visible').count(), 1); assert.equal(await p.locator('#recipe-page a').getAttribute('href'), 'https://example.com/r'); }, { answer: made([], []) });
  await check('ingredients but no method, and an unsafe link is not a link', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.equal(await p.locator('.rp-ing').count(), 6); await method(p); const t = await page(p).innerText(); assert.match(t, /The method wasn’t saved\./); assert.equal(await p.locator('#recipe-page a').count(), 0); assert.equal(await p.locator('.rp-ing').count(), 6); }, { answer: made(raw, [], { sourceUrl: 'javascript:alert(1)' }) });
  await check('nothing saved and no link: fill it in, not a dead end', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.match(await page(p).innerText(), /Only the name is saved so far/); await p.locator('[data-rp=edit]').first().tap(); await p.locator('#recipe-edit[open]').waitFor(); assert.equal(await p.inputValue('#recipe-edit [name=title]'), dish.title); }, { answer: made([], [], { sourceUrl: '' }) });
  await check('unknown servings: no serving count and no nutrition claimed', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.doesNotMatch(await page(p).innerText(), /not specified|serving|serves|protein|kcal/i); }, { answer: made(raw, how, { servings: 'not specified', proteinGPerServing: 141, caloriesPerServing: 1603 }) });
  await check('the same item twice is counted and added once', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.equal(await p.locator('[data-rp-buy]').count(), 2); await p.getByRole('button', { name: 'Add all 2 to shopping' }).tap(); await says(p, /Added 2 to shopping/); assert.equal((await list()).length, 3); assert.equal(await p.locator('[data-rp-buy]').count(), 0); }, { answer: made([{ item: 'Tahini', quantity: '1 tsp' }, { item: 'Capers' }, { item: 'tahini', quantity: '2 tsp' }]) });
  const long = { answer: made([...raw, ...Array.from({ length: 14 }, (_, i) => ({ item: `Thing ${i}` }))]) };
  await check('phone: Method is one tap away however long the list is; Next, Previous and quick taps keep count', 'phone', async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); const at = () => p.locator('.rp-count').innerText(), near = () => p.evaluate(() => { const c = document.querySelector('.rp-cards'); return [...c.children].findIndex(li => Math.abs(li.getBoundingClientRect().left - c.getBoundingClientRect().left - 20) < 3); });
    await method(p); assert.equal(await at(), '1 of 4'); assert.ok(await p.evaluate(() => document.activeElement.matches('[data-rp-pane=how]'))); await p.locator('[data-rp=prev]').tap({ force: true }); assert.equal(await at(), '1 of 4');
    await p.evaluate(() => { for (let i = 0; i < 2; i++) document.querySelector('[data-rp=next]').click(); }); await p.waitForTimeout(700); assert.equal(await at(), '3 of 4'); assert.equal(await near(), 2);
    await p.evaluate(() => { HomeState.get().shopping.push({ id: 9, name: 'Coconut milk' }); window.dispatchEvent(new Event('home-state:changed')); }); await p.waitForTimeout(200); assert.equal(await at(), '3 of 4', 'a refresh keeps the step'); await p.locator('[data-rp-pane=ing]').tap(); assert.ok(await p.locator('[data-rp=plan]').isVisible());
  }, long);
  await check('phone: a method without ingredients opens on the method', 'phone', async p => { await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.ok(await p.locator('.rp-cards').isVisible()); }, { answer: made([], how) });
  for (const dev of ['web', 'ipad', 'wallup']) await check(`${dev}: ingredients and every step together; each side scrolls by itself, and a refresh leaves both where they were`, dev, async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); assert.equal(await p.locator('.rp-steps li:visible').count(), 4); assert.equal(await p.locator('[data-rp=next], .rp-seg').count(), 0); const y = () => p.evaluate(() => [...document.querySelectorAll('.rp-two > *')].map(e => Math.round(e.scrollTop)));
    await p.evaluate(() => { document.querySelector('.rp-two > *').scrollTop = 300; }); assert.deepEqual(await y(), [300, 0]); await p.evaluate(() => { HomeState.get().shopping.push({ id: 9, name: 'Tamarind paste' }); window.dispatchEvent(new Event('home-state:changed')); }); await p.locator('.rp-ing.is-listed').waitFor(); assert.deepEqual(await y(), [300, 0]);
  }, long);
  await check('a deleted recipe that is still planned', 'phone', async p => { await p.locator('.pt-dinner').tap(); await p.getByText('This recipe was deleted').waitFor(); assert.match(await p.locator('#recipe-page-title').innerText(), new RegExp(dish.title, 'i')); assert.equal(await p.locator('#recipe-page a').count(), 1); assert.equal(await p.locator('[data-rp=plan]').count(), 0); }, { tab: 'today', answer: r => r.fulfill({ status: 404, json: { error: 'gone' } }) });
  await check('no connection: says so, tries again, and a recipe seen before still opens', 'phone', async p => {
    const b = all.find(r => r.id !== dish.id); // tonight's is fetched ahead for its plate
    p.answer = r => r.abort(); await p.evaluate(id => HomeRecipe.open(id), b.id); await p.getByText('Couldn’t load this recipe').waitFor(); p.answer = made(); await p.locator('[data-rp=again]').tap(); await ready(p); await p.keyboard.press('Escape');
    p.answer = r => r.abort(); await p.evaluate(id => HomeRecipe.open(id), b.id); await p.waitForTimeout(400); assert.equal(await p.locator('.rp-cards li').count(), 4);
  });
  await check('a slow answer for one recipe never fills another', 'phone', async p => { const b = all.find(r => r.id !== dish.id); p.answer = async r => { const slow = r.request().url().endsWith('/' + dish.id); if (slow) await new Promise(x => setTimeout(x, 900)); await r.fulfill({ json: made(raw, how, slow ? {} : { id: b.id, title: 'Second dish' }) }); }; await p.evaluate(id => HomeRecipe.open(id), dish.id); await p.keyboard.press('Escape'); await p.evaluate(id => HomeRecipe.open(id), b.id); await p.getByRole('heading', { name: 'Second Dish' }).waitFor(); await p.waitForTimeout(1200); assert.match(await p.locator('#recipe-page-title').innerText(), /Second dish/i); });
  await check('kitchen screen: stays open for 30 minutes of cooking, then goes quiet; other sheets keep 5', 'wall', async p => {
    await p.evaluate(id => HomeRecipe.open(id), dish.id); await ready(p); const later = m => ahead(p, m);
    await later(20); await p.waitForTimeout(5600); assert.equal(await page(p).count(), 1, 'still open at 20 minutes'); await later(31); await p.waitForFunction(() => HomeIdle.isIdle(), null, { timeout: 8000 }); assert.equal(await page(p).count(), 0);
  });
  await check('kitchen screen: the meal sheet still goes quiet after 5 minutes', 'wall', async p => { await p.locator(`.md-day[data-md="${key(1)}"] .md-main`).tap(); await p.evaluate(() => HomeRecipe.close()); await p.evaluate(d => HomeMeals.open(d), day(1)); await p.locator('#meal-sheet[open]').waitFor(); await ahead(p, 6); await p.waitForFunction(() => HomeIdle.isIdle(), null, { timeout: 8000 }); });
  const real = await fetch(`${O}/api/recipes/${dish.id}`), body = await real.json();
  if (!only) for (const [name, ok] of [['API: a real recipe has a list and steps', real.status === 200 && Array.isArray(body.recipe.list) && Array.isArray(body.recipe.steps)], ['API: an unknown id is 404', (await fetch(`${O}/api/recipes/999999999`)).status === 404], ['API: no other way to write', (await fetch(`${O}/api/recipes/${dish.id}`, { method: 'POST', body: '{}' })).status === 405], ['API: the other recipe routes still answer', (await fetch(`${O}/api/recipes/coverage?ids=1`)).status === 200 && (await fetch(`${O}/api/recipes?q=rice`)).status === 200]]) { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', name); }
  await put(base); await browser.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
