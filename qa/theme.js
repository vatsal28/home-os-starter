'use strict';
// Light and dark on every screen. Run with: node qa/run.js theme
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const look = require('./look');
const lib = require('./lib'), O = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const only = process.env.ONLY && new RegExp(process.env.ONLY);
const PAPER = 'rgb(251, 250, 247)', NIGHT = 'rgb(18, 20, 43)';
const DEV = { phone: { w: 390, h: 844 }, iPad: { w: 1024, h: 748 }, 'iPad upright': { w: 768, h: 1004 }, monitor: { w: 1440, h: 900 }, kitchen: { w: 1024, h: 748, kiosk: true } };
const first = 'window.__first = null; new MutationObserver((l, o) => { const h = document.getElementById("app-header"); if (h) { window.__first = getComputedStyle(document.body).backgroundColor; o.disconnect(); } }).observe(document, { childList: true, subtree: true });';
const SCREENS = {
  today: ['today'], meals: ['food'], 'a meal': ['food', p => p.evaluate(() => HomeMeals.open('Thursday'))], recipes: ['food', p => p.evaluate(() => HomeMeals.show('all'))],
  'a recipe': ['food', p => p.evaluate(() => HomeRecipe.open(recipeDb.recipes[0].id))], 'plan a recipe': ['food', p => p.evaluate(() => openPlanSheet(recipeDb.recipes[0].id))],
  pantry: ['pantry'], 'pantry item': ['pantry', p => p.evaluate(() => editPantryItemName(state.pantry[0].id))], shopping: ['shopping'],
  chores: ['today', p => p.evaluate(() => document.getElementById('top3-manage').click())], 'his page': ['today', p => p.evaluate(() => HomeRoutine.open('a'))], 'her page': ['today', p => p.evaluate(() => HomeRoutine.open('b'))],
  settings: ['today', async p => { await p.evaluate(() => HomeRoutine.open('a')); await p.locator('[data-action=settings]').first().click({ timeout: 3000 }); }, 'kitchen'],
  'a day': ['today', p => p.evaluate(() => document.querySelector('.cal-day.is-today')?.click())], 'add menu': ['today', p => p.evaluate(() => document.getElementById('add-fab').click())],
  weather: ['today', p => p.evaluate(() => (document.querySelector('.hb-weather-open') || document.querySelector('.weather-card button')).click())], menu: ['today', p => p.evaluate(() => document.getElementById('hb-apps').click()), 'phone'],
};
(async () => {
  await lib.start();
  const b = await chromium.launch(lib.CHROME); let pass = 0, fail = 0;
  const context = ({ w = 390, h = 844, scheme = 'light', kiosk, theme } = {}) => b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 600, colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: lib.TZ, locale: 'en-GB' }).then(async c => { await c.addInitScript(([k, t]) => { if (k) localStorage.setItem('home-kiosk', '1'); if (t && !sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('home-theme', t); } }, [!!kiosk, theme]); await c.addInitScript(first); return c; });
  const page = async (c, tab = 'today') => { const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(7000); await p.goto(`${O}/?tab=${tab}`); await p.waitForSelector('#top3-people .top3-person', { state: 'attached' }); await p.waitForTimeout(500); return p; };
  const shows = (p, c) => p.waitForFunction(x => getComputedStyle(document.body).backgroundColor === x, c, { timeout: 2000 }).catch(() => { throw Error(`the page never turned ${c}`); }), meta = p => p.evaluate(() => document.querySelector('meta[name=theme-color]').content), saved = p => p.evaluate(() => localStorage.getItem('home-theme'));
  const picks = p => p.evaluate(() => [...document.querySelectorAll('[data-theme-pick]')].filter(e => e.getClientRects().length).map(e => `${e.textContent}:${e.getAttribute('aria-checked') || e.getAttribute('aria-pressed')}`).join(' '));
  const openPicker = async p => { if (await p.evaluate(() => innerWidth < 561 && !document.body.classList.contains('is-kiosk'))) { await p.locator('.pt-name').first().tap(); await p.locator('#routine-sheet[open] .theme-pick').waitFor(); } else await p.locator('#hb-apps').click(); }, pick = (p, t) => p.locator(`[data-theme-pick=${t}]:visible`).click();
  const check = async (name, opt, fn) => { if (only && !only.test(name)) return; const c = await context(opt); let p; try { p = await page(c, opt.tab); await fn(p, c); assert.deepEqual(p.errs, []); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 14).join(' | ')); if (out && p) await p.screenshot({ path: path.join(out, 'fail-' + name.replace(/\W+/g, '-').slice(0, 50) + '.png') }).catch(() => {}); } await c.close(); };

  for (const [where, d] of Object.entries(DEV)) {
    await check(`switch, ${where}: Dark and Light hold through a reload, from the first paint, and Auto follows the device again`, d, async p => {
      await shows(p, PAPER); assert.equal(await saved(p), null); await openPicker(p); assert.equal(await picks(p), 'Auto:true Light:false Dark:false');
      await pick(p, 'dark'); await shows(p, NIGHT); assert.equal(await meta(p), '#12142b'); assert.equal(await picks(p), 'Auto:false Light:false Dark:true'); assert.equal(await p.evaluate(() => getComputedStyle(document.body).colorScheme), 'dark');
      await p.reload(); await p.waitForSelector('#top3-people .top3-person', { state: 'attached' }); assert.equal(await p.evaluate(() => window.__first), NIGHT, 'never a white flash'); await shows(p, NIGHT);
      await p.emulateMedia({ colorScheme: 'dark' }); await openPicker(p); await pick(p, 'light'); await shows(p, PAPER); await p.reload(); await p.waitForSelector('#top3-people .top3-person', { state: 'attached' }); assert.equal(await p.evaluate(() => window.__first), PAPER, 'never a dark flash'); await shows(p, PAPER); assert.equal(await meta(p), '#fbfaf7');
      await openPicker(p); await pick(p, 'auto'); await shows(p, NIGHT); assert.equal(await saved(p), 'auto'); await p.emulateMedia({ colorScheme: 'light' }); await p.waitForFunction(x => getComputedStyle(document.body).backgroundColor === x, PAPER);
    });
  }
  await check('switch: a device change moves nothing once Light or Dark is picked', { theme: 'light' }, async p => { await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(200); await shows(p, PAPER); });
  await check('switch: one device never changes another, and a second tab of the same browser follows', {}, async (p, c) => { const q = await page(c), other = await context(), r = await page(other); await openPicker(p); await pick(p, 'dark'); await q.waitForFunction(x => getComputedStyle(document.body).backgroundColor === x, NIGHT); await r.reload(); await shows(r, PAPER); await other.close(); });
  await check('switch: an unknown saved value is Auto', { theme: 'sepia', scheme: 'dark' }, async p => { await shows(p, NIGHT); await openPicker(p); assert.equal(await picks(p), 'Auto:true Light:false Dark:false'); });
  await check('switch: with storage blocked it still works until the page closes', { scheme: 'light' }, async p => { await p.evaluate(() => { Storage.prototype.setItem = () => { throw Error('full'); }; }); await openPicker(p); await pick(p, 'dark'); await shows(p, NIGHT); });
  await check('switch: by keyboard in the menu', { w: 1440, h: 900 }, async p => { await p.locator('#hb-apps').focus(); await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => document.activeElement.dataset.themePick), 'auto'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await shows(p, NIGHT); assert.equal(await p.evaluate(() => document.activeElement.dataset.themePick), 'dark', 'focus stays put'); await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => document.activeElement.id), 'hb-apps'); });
  await check('kitchen: Light still wakes dark at night', { ...DEV.kitchen, theme: 'light' }, async p => { await p.evaluate(() => { window.HomeIdle = { ...window.HomeIdle, nightWake: () => true }; HomeBoard.applyTheme(); }); await shows(p, NIGHT); await p.evaluate(() => { window.HomeIdle.nightWake = () => false; HomeBoard.applyTheme(); }); await shows(p, PAPER); });
  // The device is set the other way each time, so a colour that ignores the switch shows up here.
  for (const [where, d] of Object.entries(DEV)) for (const theme of ['light', 'dark']) for (const [name, [tab, go, not]] of Object.entries(SCREENS)) {
    if (not === where) continue;
    await check(`${where}, ${theme}, ${name}: every word readable`, { ...d, tab, theme, scheme: theme === 'dark' ? 'light' : 'dark' }, async p => { await go?.(p); await p.waitForTimeout(450); const bad = (await look(p)).filter(x => /^contrast/.test(x)); if (out) await p.screenshot({ path: path.join(out, `${where}-${theme}-${name}.png`.replace(/ /g, '_')) }); assert.deepEqual(bad, []); });
  }
  await b.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
