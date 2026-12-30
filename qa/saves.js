'use strict';
// Two devices that change things at once, lost answers, and Undo. Run with: node qa/run.js saves
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lib = require('./lib'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const json = { 'Content-Type': 'application/json' };
const get = async () => (await fetch(O + '/api/state')).json();
const put = s => fetch(O + '/api/state', { method: 'POST', headers: json, body: JSON.stringify(s) });
const other = async (...ops) => { const r = await fetch(O + '/api/household', { method: 'POST', headers: json, body: JSON.stringify({ ops }) }); assert.equal(r.status, 200); return r.json(); };
const names = l => l.map(i => i.name);
const SIZE = { phone: { width: 390, height: 844 }, web: { width: 1440, height: 900 }, ipad: { width: 1024, height: 748 } };
(async () => {
  await lib.start();
  const browser = await chromium.launch(lib.CHROME);
  const base = await get(); let pass = 0, fail = 0;
  const week = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const seed = { ...base, meals: {}, shopping: ['Peas', 'Lettuce', 'Milk', 'Cream', 'Parmesan'].map((name, i) => ({ id: 100 + i, name, checked: false })) };
  const open = async (dev, tab, { scheme = 'light', kiosk } = {}) => {
    const c = await browser.newContext({ viewport: SIZE[dev], hasTouch: dev !== 'web', isMobile: dev === 'phone', colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: lib.TZ, locale: 'en-GB' });
    if (kiosk) await c.addInitScript(() => localStorage.setItem('home-kiosk', '1'));
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.errs.push('native ' + d.message()); d.dismiss(); });
    await p.goto(`${O}/?tab=${tab}`); await p.waitForFunction(() => fetchState.lastApplied && document.querySelector('.recipe-card, .top3-person')); await p.waitForTimeout(500);
    if (tab === 'food') await p.evaluate(() => window.HomeMeals?.show('all')); // v42: the week comes first
    p.cut = async () => { p.off = r => r.request().method() === 'POST' ? r.abort() : r.continue(); await p.route('**/api/**', p.off); };
    // The server saves, but the answer never arrives: the nastiest weak signal.
    p.lose = async () => { p.off = async r => { if (r.request().method() !== 'POST') return r.continue(); await r.fetch(); await r.abort(); }; await p.route('**/api/**', p.off); };
    p.back = () => p.unroute('**/api/**', p.off);
    p.online = async () => { await p.back(); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.locator('#shopping-offline').waitFor({ state: 'hidden' }); };
    return p;
  };
  const toast = p => p.evaluate(() => { const t = document.getElementById('home-toast'); return t && t.classList.contains('is-visible') ? t.innerText.replace(/\s*\n\s*/g, ' | ') : ''; });
  const says = (p, re) => p.waitForFunction(s => { const t = document.getElementById('home-toast'); return t && t.classList.contains('is-visible') && new RegExp(s).test(t.innerText.replace(/\n/g, ' ')); }, re.source, { timeout: 5000 }).catch(async () => assert.fail(`toast "${await toast(p)}" is not ${re}`));
  const reachable = (p, sel) => p.evaluate(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && (x === e || e.contains(x)); }, sel);
  const row = (p, n) => p.locator('.shopping-row', { hasText: n });
  // v45 phones: a pantry row opens its actions, and Plan is on the recipe's own page.
  const pantryDo = async (p, name) => { await p.locator('.pr-open').first().tap(); await p.locator('.pr .pt-acts:visible').getByRole('button', { name }).tap(); };
  const planFirst = async p => { await p.evaluate(() => HomeMeals.show('all')); await p.locator('#recipe-db-results .recipe-open').first().tap(); await p.locator('[data-rp=plan]').tap(); };
  const shot = (p, n) => out && p.screenshot({ path: path.join(out, n + '.png') });
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const check = async (name, dev, tab, fn, opt) => {
    if (only && !only.test(name)) return;
    await put(seed); const p = await open(dev, tab, opt); p.setDefaultTimeout(6000);
    try { await fn(p); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 6).join(' | ')); await shot(p, 'fail-' + name.replace(/\W+/g, '-').slice(0, 40)); }
    await p.context().close();
  };
  const undo = p => p.locator('.home-toast-undo').click();
  for (const dev of ['phone', 'ipad', 'web']) await check(`${dev}: an older screen's tick keeps what another device added`, dev, 'shopping', async p => {
    await p.evaluate(() => { fetchState.loading = true; }); // never refreshes by itself
    await other({ op: 'shopping.add', item: { id: 900, name: 'Birthday candles' } });
    await row(p, 'Peas').click(); await says(p, /Cleared Peas/); await row(p, 'Birthday').waitFor();
    assert.deepEqual(names((await get()).shopping), ['Birthday candles', 'Lettuce', 'Milk', 'Cream', 'Parmesan']);
  });
  await check('Undo keeps what another phone added, and puts the row back', 'phone', 'shopping', async p => {
    await row(p, 'Milk').tap(); await says(p, /Cleared Milk/); await p.waitForTimeout(400);
    await other({ op: 'shopping.add', item: { id: 901, name: 'Tofu' }, at: 99 });
    await undo(p); await says(p, /Undone/); assert.deepEqual(names((await get()).shopping), ['Peas', 'Lettuce', 'Milk', 'Cream', 'Parmesan', 'Tofu']);
  });
  await check('three quick ticks, one Undo brings back all three in order', 'phone', 'shopping', async p => {
    for (const n of ['Lettuce', 'Milk', 'Cream']) await row(p, n).tap();
    await says(p, /Cleared 3 from shopping/); await undo(p); await says(p, /Undone/);
    assert.deepEqual(names((await get()).shopping), names(seed.shopping)); assert.equal(await p.locator('.shopping-row').count(), 5);
  });
  await check('no connection: ticks stay on the phone, survive a reload, and send later', 'phone', 'shopping', async p => {
    await p.cut(); await row(p, 'Peas').tap(); await row(p, 'Milk').tap();
    await p.waitForFunction(() => /2 ticks saved on this device, not confirmed yet/.test(document.getElementById('shopping-offline').innerText));
    assert.equal((await get()).shopping.length, 5, 'the server has not heard'); await shot(p, 'offline');
    await p.waitForTimeout(6500); await p.reload(); await p.locator('#shopping-offline').waitFor();
    assert.equal(await p.locator('.shopping-row').count(), 3, 'still hidden after a reload');
    await other({ op: 'shopping.add', item: { id: 902, name: 'Eggs' } });
    await p.back(); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.locator('#shopping-offline').waitFor({ state: 'hidden' });
    assert.deepEqual(names((await get()).shopping), ['Eggs', 'Lettuce', 'Cream', 'Parmesan']);
  });
  await check('no connection: Undo brings the row back, says it is not confirmed, and settles later', 'phone', 'shopping', async p => {
    await p.cut(); await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); await undo(p); await row(p, 'Milk').waitFor(); await says(p, /not confirmed/i);
    await p.online(); assert.equal(await p.evaluate(() => localStorage.getItem('home-shopping-ticks')), '[]'); assert.deepEqual(names((await get()).shopping), names(seed.shopping)); assert.equal(await p.locator('.shopping-row').count(), 5);
  });
  await check('lost reply: the server saved the tick, and Undo really puts it back', 'phone', 'shopping', async p => {
    await p.lose(); await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); assert.ok(!names((await get()).shopping).includes('Milk'), 'the server did save it');
    await p.back(); await undo(p); await says(p, /Undone/); assert.deepEqual(names((await get()).shopping), names(seed.shopping));
    await p.evaluate(() => fetchState({ background: true })); await p.waitForTimeout(400); assert.equal(await p.locator('.shopping-row').count(), 5, 'still there after a refresh');
  });
  await check('lost reply, still no signal at Undo: never "Undone", survives a reload, then really undone', 'phone', 'shopping', async p => {
    await p.lose(); await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); await p.back(); await p.cut(); await undo(p); await says(p, /not confirmed/i); await row(p, 'Milk').waitFor();
    assert.match(await p.locator('#shopping-offline').innerText(), /1 change/); await shot(p, 'undo-waiting'); await p.reload(); await row(p, 'Milk').waitFor(); assert.equal(await p.locator('.shopping-row').count(), 5);
    await p.online(); assert.deepEqual(names((await get()).shopping), names(seed.shopping));
  });
  await check('Undo while the ticks are still on their way', 'phone', 'shopping', async p => {
    p.off = async r => { if (r.request().method() === 'POST') await new Promise(x => setTimeout(x, 700)); await r.continue(); }; await p.route('**/api/household', p.off);
    await row(p, 'Peas').tap(); await row(p, 'Milk').tap(); await undo(p); await says(p, /Undone/); assert.deepEqual(names((await get()).shopping), names(seed.shopping)); assert.equal(await p.locator('.shopping-row').count(), 5);
  });
  await check('ticking again after an unsent Undo means ticked', 'phone', 'shopping', async p => {
    await p.cut(); await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); await undo(p); await row(p, 'Milk').waitFor(); await row(p, 'Milk').tap(); await row(p, 'Milk').waitFor({ state: 'detached' });
    await p.online(); assert.deepEqual(names((await get()).shopping), ['Peas', 'Lettuce', 'Cream', 'Parmesan']);
  });
  await check('one refused tick comes back; the others waiting with it are saved', 'phone', 'shopping', async p => {
    await p.cut(); for (const n of ['Peas', 'Milk', 'Cream']) await row(p, n).tap(); await p.waitForFunction(() => /^\s*3 /.test(document.getElementById('shopping-offline').innerText)); await p.back();
    await p.route('**/api/household', r => r.request().postData().includes('"id":102,') ? r.fulfill({ status: 400, json: { error: 'That item has no valid id.' } }) : r.continue());
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await row(p, 'Milk').waitFor(); await says(p, /Milk/); await p.locator('#shopping-offline').waitFor({ state: 'hidden' });
    assert.deepEqual(names((await get()).shopping), ['Lettuce', 'Milk', 'Parmesan']); assert.equal(await p.evaluate(() => localStorage.getItem('home-shopping-ticks')), '[]');
  });
  for (const [label, act, said] of [['move to shopping', p => pantryDo(p, /to the shopping list/), /Moved .* to shopping/], ['remove', p => pantryDo(p, /^Remove/), /Removed/]]) await check(`lost reply, pantry ${label}: Retry says what happened and offers Undo`, 'phone', 'pantry', async p => {
    await p.lose(); await act(p); await says(p, /Not confirmed: .* Retry/); await p.back(); await undo(p); await says(p, said); await undo(p); await says(p, /Undone/);
    const s = await get(); assert.deepEqual(names(s.pantry), names(seed.pantry)); assert.deepEqual(names(s.shopping), names(seed.shopping));
  });
  await check('no connection: pantry says not confirmed, changes nothing, and Retry finishes it', 'phone', 'pantry', async p => {
    await p.cut(); const n = await p.locator('.pantry-row').count(); await pantryDo(p, /to the shopping list/);
    await says(p, /Not confirmed: moving .* Retry/); assert.equal(await p.locator('.pantry-row').count(), n); await shot(p, 'pantry-retry');
    await p.back(); await undo(p); await says(p, /Moved .* to shopping/); assert.equal((await get()).pantry.length, seed.pantry.length - 1);
    await undo(p); await says(p, /Undone/); const s = await get(); assert.deepEqual(names(s.pantry), names(seed.pantry)); assert.equal(s.shopping.length, 5);
  });
  await check('no connection: a plan is not called planned; the sheet stays for another try', 'phone', 'food', async p => {
    await planFirst(p); await p.cut(); await p.locator('#plan-sheet-confirm').tap();
    await p.waitForFunction(() => /Not confirmed/.test(document.getElementById('plan-sheet-error').textContent)); assert.equal(await toast(p), ''); await shot(p, 'plan-error');
    await p.back(); await p.locator('#plan-sheet-confirm').tap(); await says(p, /Planned for tomorrow/);
    const tomorrow = week[(new Date().getDay() + 1) % 7]; assert.ok((await get()).meals[tomorrow].dinner.date);
    await undo(p); await says(p, /Undone/); assert.equal((await get()).meals[tomorrow].dinner, '');
  });
  await check('a meal someone else just planned is not overwritten', 'phone', 'food', async p => {
    await planFirst(p); const day = week[(new Date().getDay() + 1) % 7];
    await p.evaluate(() => { fetchState.loading = true; }); await other({ op: 'meal.set', day, mealType: 'dinner', slot: { title: 'Theo’s pasta' } }); await p.evaluate(() => { fetchState.loading = false; });
    await p.locator('#plan-sheet-confirm').tap(); await p.waitForFunction(() => /changed on another device/.test(document.getElementById('plan-sheet-error').textContent));
    assert.match(await p.locator('#plan-sheet-replaces').innerText(), /pasta/i); assert.match((await get()).meals[day].dinner.title, /pasta/);
  });
  await check('Chores window: Undo is on top, works, and survives a redraw', 'phone', 'today', async p => {
    await p.locator('#top3-manage').tap(); await p.locator('.top3-dialog [data-top3-tick]').first().waitFor(); const first = await p.locator('.top3-dialog .pt-title .top3-title').first().innerText();
    await p.locator('.top3-dialog [data-top3-tick]').first().tap(); await says(p, /Done/); assert.ok(await reachable(p, '.home-toast-undo')); await shot(p, 'chores-undo');
    await undo(p); await says(p, /Undone/); assert.equal(await p.locator('.top3-dialog .pt-title .top3-title').first().innerText(), first);
    await p.locator('.top3-dialog [data-top3-close]').tap(); await p.waitForFunction(() => document.getElementById('home-toast')?.parentElement === document.body);
  });
  await check('pantry search shows every match with its category', 'phone', 'pantry', async p => { await p.fill('#pantry-search-input', 'rice'); const t = await p.locator('#pantry-list-container').innerText(), n = await p.locator('.pantry-row').count(); assert.ok(n > 0 && t.includes(`${n} match`), t); assert.match(t, /Grains/); assert.doesNotMatch(t, /Nothing in/); await shot(p, 'pantry-search'); await p.getByRole('button', { name: 'Clear' }).tap(); assert.equal(await p.locator('.pantry-category-tab').count(), 8); });
  await check('pantry edit: a duplicate name is explained in the sheet', 'phone', 'pantry', async p => { await pantryDo(p, /^Edit/); await p.fill('#pantry-edit-name', 'Garlic'); await p.locator('#pantry-edit-sheet [type=submit]').tap(); await p.waitForFunction(() => /already in the pantry/.test(document.getElementById('pantry-edit-error').textContent)); await p.fill('#pantry-edit-name', 'Red onion'); await p.locator('#pantry-edit-sheet [type=submit]').tap(); await p.locator('.pantry-item-name', { hasText: 'Red Onion' }).waitFor(); });
  await check('"Let the fridge suggest" shows recipes', 'phone', 'food', async p => { await p.fill('#recipe-db-search', 'zzzz'); await p.locator('.recipe-empty-state .is-active').tap(); await p.locator('#recipe-db-results .recipe-card[data-recipe-id]').first().waitFor(); assert.equal(await p.locator('#meal-filter-cookable.is-active').count(), 1); assert.equal(await p.inputValue('#recipe-db-search'), ''); });
  await check('keyboard: sheets hold focus and give it back', 'web', 'food', async p => {
    const inside = s => p.evaluate(x => !!document.activeElement.closest(x), s), b = p.locator('#recipe-db-results .recipe-open').first(), page = async () => { await b.focus(); await p.keyboard.press('Enter'); await p.locator('#recipe-page[open] [data-rp=plan]').waitFor(); };
    await page(); for (let i = 0; i < 20; i++) { await p.keyboard.press('Tab'); assert.ok(await p.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#recipe-page'))); } await p.keyboard.press('Escape'); assert.ok(await b.evaluate(e => e === document.activeElement));
    await page(); await p.locator('[data-rp=plan]').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200); for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); assert.ok(await inside('#plan-sheet')); }
    await p.keyboard.press('Escape'); assert.ok(await inside('.recipe-card'));
    await page(); await p.locator('[data-rp=delete]').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => document.activeElement.className), 'recipe-delete-cancel'); await p.keyboard.press('Tab'); assert.ok(await inside('#recipe-delete-modal')); await p.keyboard.press('Tab'); assert.ok(await inside('#recipe-delete-modal'));
    await p.keyboard.press('Escape'); assert.ok(await inside('.recipe-card'));
  });
  await check('adding: shopping, the + menu, missing ingredients, pantry', 'phone', 'shopping', async p => {
    await p.fill('#shop-input-name', 'Oat milk'); await p.locator('#tab-shopping .find-or-add-submit').tap(); await row(p, 'Oat Milk').waitFor(); await p.fill('#shop-input-name', 'oat MILK'); await p.locator('#tab-shopping .find-or-add-submit').tap(); await says(p, /Already on the list/);
    await p.locator('#add-fab').tap(); await p.locator('#add-shop-input').waitFor(); /* v45: + on the Shopping tab goes straight there */ await p.fill('#add-shop-input', 'Bagels'); await p.locator('#add-shop-submit').tap(); await p.waitForFunction(() => /Added Bagels/.test(document.getElementById('add-shop-status').textContent));
    await p.keyboard.press('Escape'); await p.evaluate(() => switchTab('food')); await p.evaluate(() => addPantryMissingToShopping(encodeURIComponent(JSON.stringify(['Saffron', 'Milk'])))); await says(p, /Added 1 to shopping/); await undo(p); await says(p, /Undone/);
    await p.evaluate(() => switchTab('pantry')); await p.fill('#pantry-search-input', 'Zaatar'); await p.keyboard.press('Enter'); await says(p, /Added Zaatar to pantry/);
    const s = await get(); assert.deepEqual(names(s.shopping).slice(0, 2), ['Bagels', 'Oat milk']); assert.equal(s.shopping.length, 7); assert.equal(s.pantry[0].name, 'Zaatar');
  });
  for (const scheme of ['light', 'dark']) await check(`${scheme}: the waiting note is readable`, 'phone', 'shopping', async p => { await p.cut(); await row(p, 'Peas').tap(); await p.locator('#shopping-offline').waitFor(); await shot(p, `note-${scheme}`); const c = await p.evaluate(() => { const s = getComputedStyle(document.getElementById('shopping-offline')), l = x => { const v = x.match(/[\d.]+/g).slice(0, 3).map(n => { n /= 255; return n <= .03928 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return v[0] * .2126 + v[1] * .7152 + v[2] * .0722; }, a = l(s.color), b = l(s.backgroundColor); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }); assert.ok(c >= 4.5, `contrast ${c}`); }, { scheme });
  await put(base); await browser.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
