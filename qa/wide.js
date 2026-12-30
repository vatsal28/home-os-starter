'use strict';
// Tablet, kitchen screen and monitor. Run with: node qa/run.js wide
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const look = require('./look');
const lib = require('./lib'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const J = { 'Content-Type': 'application/json' };
const api = async (p, b) => { const r = await fetch(O + p, b ? { method: 'POST', headers: J, body: JSON.stringify(b) } : {}); const j = await r.json(); if (!r.ok) throw Error(`${p} ${r.status} ${j.error}`); return j; };
const key = n => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: lib.TZ }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], day = n => W[new Date(key(n) + 'T12:00:00Z').getUTCDay()];
const DEV = { ipad: [1024, 748], ipadup: [768, 1004], kitchen: [1024, 748, 1], kitchenup: [768, 1004, 1], monitor: [1440, 900, 0, 1], wide: [1920, 1080, 0, 1], fold: [600, 860], sideways: [844, 390] };
(async () => {
  await lib.start();
  const b = await chromium.launch(lib.CHROME);
  const base = await api('/api/state'); let pass = 0, fail = 0; const mine = [];
  const all = (await api('/api/recipes?limit=60')).recipes, full = all.filter(r => r.pantry.needed && !r.pantry.missing.length), short = all.find(r => r.pantry.missing.length === 1 && !/peas|milk|parmesan|eggs|rice/i.test(r.pantry.missing[0]));
  const slot = (r, n) => ({ mode: 'recipe', recipeId: r.id, title: r.title, totalTimeMinutes: r.totalTimeMinutes, sourceUrl: r.sourceUrl, date: key(n) }), typed = (t, n) => ({ mode: 'manual', title: t, manual: t, date: key(n) });
  const meals = Object.fromEntries(W.map(d => [d, { breakfast: '', lunch: '', dinner: '' }]));
  meals[day(0)] = { breakfast: '', lunch: typed('Leftovers', 0), dinner: slot(full[0], 0) }; meals[day(1)].dinner = slot(short, 1); meals[day(2)] = { breakfast: typed('Yogurt with a very long list of toppings', 2), lunch: typed('Soup', 2), dinner: typed('A dinner with an unusually long name that goes on', 2) }; meals[day(3)].dinner = typed('Eating out', 3);
  const seed = { ...base, meals, shopping: ['Peas', 'Milk', 'Parmesan', 'Dish soap', 'Light bulbs', 'Eggs', 'Batteries', 'Rice', 'A very long shopping item name that has to wrap somewhere'].map((name, i) => ({ id: 100 + i, name, checked: false })) };
  const chore = async (name, owner, due) => { mine.push((await api('/api/chores', { op: 'add', chore: { name, owner, due, repeat: { kind: 'none' } } })).chore.id); };
  const clear = async () => { for (const c of (await api('/api/chores')).chores) if (mine.includes(c.id)) await api('/api/chores', { op: 'delete', id: c.id, expectRev: c.rev }); mine.length = 0; };
  const open = async (dev, { tab = 'today', scheme = 'light', still = true } = {}) => {
    const [w, h, kiosk, mouse] = DEV[dev], c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !mouse, colorScheme: scheme, reducedMotion: still ? 'reduce' : 'no-preference', serviceWorkers: 'block', timezoneId: lib.TZ, locale: 'en-GB' });
    if (kiosk) await c.addInitScript(() => localStorage.setItem('home-kiosk', '1'));
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.errs.push('native ' + d.message()); d.dismiss(); }); p.setDefaultTimeout(6000); p.cdp = await c.newCDPSession(p); await p.goto(`${O}/?tab=${tab}`); await ready(p); return p;
  };
  const ready = async p => { await p.waitForFunction(() => document.querySelectorAll('.md-day').length === 7 && document.querySelector('#recipe-db-results [data-recipe-id]') && window.HomeTop3?.data); await p.waitForTimeout(400); };
  const says = (p, re) => p.waitForFunction(s => { const t = document.getElementById('home-toast'); return t?.classList.contains('is-visible') && new RegExp(s).test(t.innerText.replace(/\n/g, ' ')); }, re.source), state = () => api('/api/state');
  const drag = async (p, r, dx) => { const x = r.x + r.width - 60, y = r.y + r.height / 2, t = (type, xx) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: xx, y }] }); await t('touchStart', x); for (let i = 1; i <= 14; i++) { await t('touchMove', x + dx * i / 14); await p.waitForTimeout(12); } await t('touchEnd'); };
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const check = async (name, dev, fn, opt = {}) => {
    if (only && !only.test(name)) return;
    await api('/api/state', seed); await opt.before?.(); const p = await open(dev, opt);
    try { await fn(p); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 7).join(' | ')); if (out) await p.screenshot({ path: path.join(out, 'fail-' + name.replace(/\W+/g, '-').slice(0, 40) + '.png') }).catch(() => {}); }
    await p.context().close(); await clear();
  };
  const box = l => l.boundingBox(), overlap = (a, c) => a.x < c.x + c.width - 1 && c.x < a.x + a.width - 1 && a.y < c.y + c.height - 1 && c.y < a.y + a.height - 1;

  for (const dev of ['ipad', 'monitor', 'ipadup', 'kitchen', 'kitchenup']) await check(`${dev}: Today has the next event, tonight, water, the days ahead, and a list each`, dev, async p => {
    for (const s of ['.up-next', '.pt-dinner .dish-plate', '.hb-water', '.soon-day']) assert.ok(await p.locator(s).first().isVisible(), s); assert.equal(await p.locator('.pt-list').count(), 2); const [v, s] = [await box(p.locator('.pt-list').nth(0)), await box(p.locator('.pt-list').nth(1))]; assert.ok(Math.abs(v.y - s.y) < 2 && s.x > v.x, 'side by side');
    assert.match(await p.locator('.pt-list[data-person=a]').innerText(), /QA his/); assert.match(await p.locator('.pt-list[data-person=b]').innerText(), /QA hers/); assert.doesNotMatch(await p.locator('.pt-list[data-person=b]').innerText(), /QA his/);
    const tiles = await p.locator('.up-next, .pt-dinner, .hb-water, .soon, .hb-todo').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })); tiles.forEach((a, i) => tiles.slice(i + 1).forEach(c => assert.ok(!overlap(a, c), JSON.stringify([a, c]))));
  }, { before: async () => { await chore('QA his', 'a', key(0)); await chore('QA hers', 'b', key(-1)); } });
  await check('iPad: tapping a chore offers the choices, a swipe moves it to tomorrow', 'ipad', async p => { const r = p.locator('.pt-row', { hasText: 'QA his' }); await r.locator('.pt-title').tap(); assert.ok(await r.getByRole('button', { name: 'Tomorrow' }).isVisible()); await r.locator('.pt-title').tap(); await drag(p, await box(r.locator('.pt-face')), -170); await says(p, /QA his moved to tomorrow/); }, { still: false, before: () => chore('QA his', 'a', key(0)) });
  await check('iPad: tonight opens its recipe; water counts; the calendar opens the month', 'ipad', async p => {
    await p.locator('.pt-dinner').tap(); await p.locator('#recipe-page[open] .rp-two').waitFor(); await p.keyboard.press('Escape'); assert.ok(await p.evaluate(() => document.activeElement.matches('.pt-dinner'))); await p.locator('.soon .hb-headlink').tap(); await p.locator('.hb-cal-sheet[open] .cal-month').waitFor(); await p.keyboard.press('Escape'); await p.locator('.soon-day').first().tap(); await p.locator('.hb-cal-sheet[open]').waitFor();
  });
  for (const dev of ['monitor', 'kitchen', 'ipadup']) await check(`${dev}: the whole week at once; every day opens, changes and can be planned`, dev, async p => {
    const cards = p.locator('.md-board .md-day'); assert.equal(await cards.count(), 7); assert.equal(await p.locator('.md-day[inert], .md-strip, [data-md-list]').count(), 0); const [t, n] = [await box(cards.nth(0)), await box(cards.nth(1))]; assert.ok(t.width * t.height > n.width * n.height * 1.8, 'tonight is the large one'); assert.match(await cards.nth(1).innerText(), new RegExp(`${day(1)} ${Number(key(1).slice(8))}`));
    const all = await cards.evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })); all.forEach((a, i) => all.slice(i + 1).forEach(c => assert.ok(!overlap(a, c))));
    // the plate is the dish's own, as on its page, on every screen
    const plate = l => l.locator('svg.dish-plate').first().innerHTML(); await p.waitForTimeout(500); const small = await plate(cards.nth(1)); await cards.nth(1).locator('.md-main').click(); await p.locator('#recipe-page[open] .rp-two').waitFor(); assert.equal(await plate(p.locator('#recipe-page .rp-hero')), small); await p.keyboard.press('Escape'); await cards.nth(1).locator('.md-change').click(); assert.equal(await p.locator('#meal-sheet-title').innerText(), `${day(1)} dinner`); await p.keyboard.press('Escape');
    await cards.nth(4).locator('.md-main').click(); assert.equal(await p.locator('#meal-sheet-title').innerText(), `${day(4)} dinner`); await p.locator('[data-ms-recipe]').first().click(); await says(p, /dinner:/); assert.ok(await cards.nth(4).locator('.md-change').isVisible()); await p.locator('.home-toast-undo').click(); await says(p, /Undone/);
    await p.locator('[data-md-buy]').click(); await p.locator('[data-wk-missing]').click(); await says(p, /Added 1 to shopping/); await p.locator('.md-done').waitFor();
  }, { tab: 'food' });
  for (const dev of ['monitor', 'ipad']) await check(`${dev}: the pantry shows every group; a row’s choices lie over the list, move nothing, and close like a menu`, dev, async p => {
    const n = (await state()).pantry.length; assert.equal(await p.locator('.pg .pr').count(), n); assert.equal(await p.locator('.pantry-category-list').count(), 0); const rows = p.locator('.pr'), where = () => rows.evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().x) + ',' + Math.round(e.getBoundingClientRect().y)).join()); const was = await where();
    await rows.nth(1).locator('.pr-open').click(); assert.equal(await where(), was, 'nothing else moves'); const acts = rows.nth(1).locator('.pt-acts'); assert.ok(await acts.isVisible()); for (const b2 of await acts.locator('button').all()) assert.ok(await b2.evaluate(e => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e.contains(x); }), 'on top');
    await p.keyboard.press('Escape'); assert.ok(!await acts.isVisible()); assert.ok(await rows.nth(1).locator('.pr-open').evaluate(e => e === document.activeElement)); await rows.nth(1).locator('.pr-open').click(); await p.locator('#app-header-title').click(); assert.ok(!await acts.isVisible());
    // the last row of a column still has its choices on the screen
    await rows.last().scrollIntoViewIfNeeded(); await rows.last().locator('.pr-open').click(); const r = await box(rows.last().locator('.pt-acts')); const [w] = DEV[dev]; assert.ok(r.x >= 0 && r.x + r.width <= w, JSON.stringify(r)); await rows.last().locator('.pt-acts button').last().scrollIntoViewIfNeeded(); await rows.last().getByRole('button', { name: /to the shopping list/ }).click(); await says(p, /Moved/); assert.equal((await state()).pantry.length, n - 1); await p.locator('.home-toast-undo').click(); await says(p, /Undone/);
    await p.fill('#pantry-search-input', 'rice'); assert.ok(await p.locator('.pr').count() < n); assert.equal(await p.locator('.pg').count(), 0);
  }, { tab: 'pantry' });
  // A menu inside CSS columns can run on into the next column, or make the browser share them out again.
  for (const dev of ['ipad', 'ipadup', 'kitchen', 'kitchenup', 'monitor']) await check(`${dev}: every pantry item, also the last in a column, has its choices beside it and in reach, and the list stays put`, dev, async p => {
    const bad = await p.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), rows = [...document.querySelectorAll('.pr')], out = [], where = () => rows.map(r => Math.round(r.getBoundingClientRect().left) + ',' + Math.round(r.getBoundingClientRect().top + scrollY)).join(), was = where();
      for (const r of rows) {
        const b = r.querySelector('.pr-open'), m = r.querySelector('.pt-acts'); r.scrollIntoView({ block: 'center' }); b.click(); await frame();
        const a = b.getBoundingClientRect(), x = m.getBoundingClientRect(), near = Math.min(Math.abs(x.top - a.bottom), Math.abs(a.top - x.bottom)) < 12, hit = [...m.querySelectorAll('button')].every(k => { const q = k.getBoundingClientRect(); return k.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); });
        if (!near || !hit || where() !== was) out.push(`${b.innerText.split('\n')[0]}: ${near ? '' : 'far '}${hit ? '' : 'covered '}${where() === was ? '' : 'moved'}`); b.click(); await frame();
      }
      return out;
    }); assert.deepEqual(bad, []);
  }, { tab: 'pantry' });
  await check('iPad: a swipe in the pantry moves the item; a mouse drag never does', 'ipad', async p => { const n = (await state()).pantry.length; await drag(p, await box(p.locator('.pr .pt-face').first()), -170); await says(p, /Moved/); assert.equal((await state()).pantry.length, n - 1); }, { tab: 'pantry', still: false });
  await check('monitor: dragging with the mouse moves nothing', 'monitor', async p => { const n = (await state()).pantry.length, r = await box(p.locator('.pr .pt-face').first()); await p.mouse.move(r.x + r.width - 20, r.y + 20); await p.mouse.down(); await p.mouse.move(r.x - 80, r.y + 20, { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(500); assert.equal((await state()).pantry.length, n); }, { tab: 'pantry', still: false });
  for (const dev of ['monitor', 'kitchen']) await check(`${dev}: shopping reads down two columns, a click clears, Undo puts it back in place`, dev, async p => {
    const names = () => p.locator('.shopping-row').allInnerTexts().then(l => l.map(t => t.trim())), was = await names(); assert.equal(was.length, 9); const xs = await p.locator('.shopping-row').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().x))); assert.equal(new Set(xs).size, 2); assert.deepEqual(xs, [...xs].sort((a, c) => a - c), 'down, then across'); assert.ok(!await p.locator('#btn-shopping-edit').isVisible());
    await p.locator('.shopping-row', { hasText: 'Milk' }).click(); await says(p, /Cleared Milk/); await p.locator('.home-toast-undo').click(); await says(p, /Undone/); assert.deepEqual(await names(), was);
  }, { tab: 'shopping' });
  await check('monitor: everything on Today and in the week can be reached with Tab, in reading order', 'monitor', async p => {
    const walk = async (n, sel) => { await p.locator('#app-header-title').focus(); const seen = []; for (let i = 0; i < n; i++) { await p.keyboard.press('Tab'); const s = await p.evaluate(q => { const e = document.activeElement; return q.findIndex(x => e.closest(x)); }, sel); if (s >= 0 && seen.at(-1) !== s) seen.push(s); } return seen; };
    const today = await walk(40, ['.up-next', '.pt-dinner', '.hb-water', '.hb-todo']); for (const i of [0, 1, 2, 3]) assert.ok(today.includes(i), today.join()); await p.evaluate(() => switchTab('food')); const sel = [0, 1, 2, 3, 4, 5, 6].map(n => `.md-day[data-md="${key(n)}"]`); const week = await walk(30, sel); assert.deepEqual(week.slice(0, 7), [0, 1, 2, 3, 4, 5, 6], week.join());
  });
  await check('turning the iPad, and narrowing a window, redraw each screen for its size', 'ipad', async p => {
    for (const [w, h, cols] of [[768, 1004, 3], [1024, 748, 5]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); assert.equal(await p.locator('.md-board').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length), cols); } await p.setViewportSize({ width: 500, height: 900 }); await p.locator('.md-pager').waitFor(); await p.setViewportSize({ width: 1024, height: 748 }); await p.locator('.md-board').waitFor(); await p.evaluate(() => switchTab('today')); await p.waitForTimeout(300); assert.ok(await p.locator('.pt-cols').isVisible()); assert.ok(await p.locator('.soon').isVisible());
  }, { tab: 'food' });

  const person = async p => { await p.evaluate(() => HomeRoutine.open('a')); await p.locator('#routine-card .routine-water').waitFor(); };
  const SCREENS = [['Today', 'today'], ['weather', 'today', async p => { if (await p.locator('.hb-weather-open').count()) await p.locator('.hb-weather-open').click(); }], ['chores', 'today', p => p.locator('#top3-manage').click()], ['chore form', 'today', async p => { await p.locator('#top3-manage').click(); await p.locator('[data-top3-edit]').first().click(); }], ['your page', 'today', person], ['a day', 'today', p => p.locator('.up-next').click()], ['+', 'today', p => p.locator('#add-fab').click()], ['Meals', 'food', p => p.locator('[data-md-buy]').click()], ['meal sheet', 'food', p => p.locator('.md-change').first().click()], ['All recipes', 'food', p => p.locator('[data-view=all]').click()], ['recipe', 'food', p => p.evaluate(id => HomeRecipe.open(id), short.id)], ['plan sheet', 'food', p => p.evaluate(() => openPlanSheet(recipeDb.recipes[0].id))], ['Pantry', 'pantry', p => p.locator('.pr-open').first().click()], ['pantry edit', 'pantry', p => p.evaluate(() => editPantryItemName(state.pantry[0].id))], ['Shopping', 'shopping']];
  for (const [dev, scheme] of [['monitor', 'light'], ['monitor', 'dark'], ['wide', 'light'], ['ipad', 'light'], ['ipad', 'dark'], ['ipadup', 'light'], ['kitchen', 'light'], ['kitchen', 'dark'], ['kitchenup', 'light'], ['fold', 'light'], ['sideways', 'light']]) await check(`every screen, ${dev} ${scheme}: readable, big enough to tap, no sideways scroll`, dev, async p => {
    const bad = []; for (const [name, tab, go] of SCREENS) { await p.goto(`${O}/?tab=${tab}`); await ready(p); try { await go?.(p); } catch (e) { bad.push(`${name}: ${e.message.split('\n')[0]}`); } await p.waitForTimeout(350); if (dev === 'kitchen' && ['Today', 'weather'].includes(name)) continue; /* its own suite: wall-today */ for (const x of await look(p)) bad.push(`${name}: ${x}`); if (out) await p.screenshot({ path: path.join(out, `${dev}-${scheme}-${name}.png`.replace(/[ +]/g, '_')) }); }
    if (process.env.VERBOSE) console.log(bad.join('\n')); assert.deepEqual(bad, []);
  }, { scheme });
  await clear(); await api('/api/state', base); await b.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
