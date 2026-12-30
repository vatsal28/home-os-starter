'use strict';
// No signal, a weak signal, a server that is down, and a sign-in page in the way. Run with: node qa/run.js offline
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), http = require('http'), net = require('net');
const lib = require('./lib'), API = lib.O;
const out = process.argv[2] && path.resolve(process.argv[2]); if (out) fs.mkdirSync(out, { recursive: true });
const J = { 'Content-Type': 'application/json' };
const get = async () => (await fetch(API + '/api/state')).json(), put = s => fetch(API + '/api/state', { method: 'POST', headers: J, body: JSON.stringify(s) });
const other = async (...ops) => { const r = await fetch(API + '/api/household', { method: 'POST', headers: J, body: JSON.stringify({ ops }) }); assert.equal(r.status, 200); return r.json(); };
const key = n => { const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: lib.TZ }).format(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], day = n => W[new Date(key(n) + 'T12:00:00Z').getUTCDay()];
const DAY = 864e5, names = l => l.map(i => i.name);

/* ---------- the connection ---------- */
const direct = new http.Agent({ keepAlive: true });
let mode = 'ok', posts = [], held = new Set();
const login = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<title>Sign in</title><h1>Sign in here</h1>'); });
const proxy = http.createServer((q, r) => {
  const m = typeof mode === 'function' ? mode(q) : mode;
  if (q.method === 'POST') posts.push(q.url);
  if (m === 'hang') { held.add(r); return; }
  if (m === 'down') { q.socket.destroy(); return; }
  if (m === '502') { r.writeHead(502, { 'Content-Type': 'text/html' }); r.end('<h1>Bad gateway</h1>'); return; }
  if (m === 'signin') { r.writeHead(302, { Location: `http://127.0.0.1:${login.address().port}/login` }); r.end(); return; }
  const up = http.request(API + q.url, { method: q.method, headers: { ...q.headers, host: new URL(API).host, ...(q.headers.origin ? { origin: API } : {}) }, agent: direct }, a => {
    r.writeHead(a.statusCode, a.headers);
    if (m === 'cut') a.once('data', c => { r.write(c.subarray(0, 20)); held.add(r); }); else a.pipe(r);
  }); up.on('error', () => q.socket.destroy()); q.pipe(up);
});
const letGo = () => { for (const r of held) r.destroy(); held.clear(); };
(async () => {
  await lib.start();
  await new Promise(r => login.listen(0, '127.0.0.1', r)); await new Promise(r => proxy.listen(0, '127.0.0.1', r)); const O = `http://127.0.0.1:${proxy.address().port}`;
  const hole = net.createServer(() => {}); await new Promise(r => hole.listen(0, '127.0.0.1', r)); // accepts, never says anything
  const launch = args => chromium.launch(lib.CHROME), browser = await launch(['--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1:9, MAP fonts.gstatic.com 127.0.0.1:9']);
  const base = await get(); let pass = 0, fail = 0;
  const slot = (title, n) => ({ mode: 'manual', title, manual: title, date: key(n) });
  const seed = { ...base, shopping: ['Peas', 'Milk', 'Eggs'].map((name, i) => ({ id: 100 + i, name, checked: false })), pantry: [{ id: 'q1', name: 'Rice' }, { id: 'q2', name: 'Onion' }], meals: { ...Object.fromEntries(W.map(d => [d, { breakfast: '', lunch: '', dinner: '' }])), [day(0)]: { breakfast: '', lunch: '', dinner: slot('Dal tonight', 0) }, [day(1)]: { breakfast: '', lunch: '', dinner: slot('Pasta', 1) } } };
  // Opened once with a good connection, so the service worker and the copy are there.
  const open = async ({ b = browser, w = 390, h = 844, kiosk = false, tab = 'shopping' } = {}) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 600, reducedMotion: 'reduce', timezoneId: lib.TZ, locale: 'en-GB' });
    if (kiosk) await c.addInitScript(() => localStorage.setItem('home-kiosk', '1'));
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => { p.errs.push('native ' + d.message()); d.dismiss(); }); p.setDefaultTimeout(7000);
    await p.goto(`${O}/?tab=${tab}`); await p.waitForFunction(() => fetchState.lastApplied); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller); await p.waitForTimeout(300); return p;
  };
  const lose = async (p, how, reload = true) => { mode = how; await p.context().setOffline(how === 'down'); if (reload) await p.reload({ waitUntil: 'commit', timeout: 9000 }).catch(() => {}); };
  const back = async p => { mode = 'ok'; letGo(); await p.context().setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); };
  const says = (p, re, timeout = 7000) => p.waitForFunction(s => { const b = document.getElementById('planner-status'); return b && !b.hidden && new RegExp(s).test(b.innerText.replace(/\s+/g, ' ')); }, re.source, { timeout }).catch(async () => assert.fail(`"${await p.locator('#planner-status').innerText().catch(() => 'no page')}" is not ${re}`));
  const toast = (p, re) => p.waitForFunction(s => { const t = document.getElementById('home-toast'); return t?.classList.contains('is-visible') && new RegExp(s).test(t.innerText.replace(/\n/g, ' ')); }, re.source);
  const quiet = p => p.locator('#planner-status').waitFor({ state: 'hidden' }), rows = p => p.locator('.shopping-row').allInnerTexts().then(l => l.map(t => t.trim())), row = (p, n) => p.locator('.shopping-row', { hasText: n }), shot = (p, n) => out && p.screenshot({ path: path.join(out, n + '.png') });
  const age = (p, ms) => p.evaluate(x => localStorage.setItem('home-last-lists-at', String(Date.now() - x)), ms), kept = p => p.evaluate(() => [localStorage.getItem('home-last-lists'), Number(localStorage.getItem('home-last-lists-at'))]);
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const check = async (name, fn, opt = {}) => {
    if (only && !only.test(name)) return;
    mode = 'ok'; letGo(); posts = []; await put(seed); const p = await open(opt);
    try { await fn(p); assert.deepEqual(p.errs, []); assert.ok(!posts.some(u => u.startsWith('/api/state')), 'the page never sends its lists'); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n').slice(0, 6).join(' | ')); await shot(p, 'fail-' + name.replace(/\W+/g, '-').slice(0, 40)); }
    mode = 'ok'; letGo(); await p.context().close();
  };
  const NOW = /\d\d:\d\d/;

  await check('no signal: the last lists at once, one message with their time, on every tab', async p => {
    await lose(p, 'down'); await row(p, 'Milk').waitFor({ timeout: 3000 }); assert.deepEqual(await rows(p), ['Peas', 'Milk', 'Eggs']); await says(p, /^No signal\. Lists from \d\d:\d\d\. Try again$/); await shot(p, 'no-signal-shopping');
    for (const [tab, re] of [['pantry', /Onion/], ['food', /Dal Tonight/], ['today', /Dal Tonight/]]) { await p.evaluate(t => switchTab(t), tab); await p.waitForTimeout(250); assert.match(await p.locator(`#tab-${tab}`).innerText(), re, tab); await says(p, /^No signal\. Lists from/); await shot(p, `no-signal-${tab}`); }
    assert.equal(await p.locator('#shopping-offline:visible').count(), 0); await back(p); await quiet(p);
  });
  await check('no signal and nothing kept: it says so, and never that a list is empty', async p => {
    await p.evaluate(() => localStorage.clear()); await lose(p, 'down'); await says(p, /^No signal\. Your lists couldn’t load\. Try again$/); await shot(p, 'nothing-kept');
    for (const t of ['shopping', 'pantry', 'food', 'today']) { await p.evaluate(x => switchTab(x), t); await p.waitForTimeout(200); assert.doesNotMatch(await p.locator(`#tab-${t}`).innerText(), /Nothing to pick up|has not learned|Nothing planned|Dinner\?|Loading the week/, t); assert.doesNotMatch(await p.locator('#app-header').innerText(), /\d+ items?/); }
    await back(p); await quiet(p); await p.evaluate(() => switchTab('shopping')); assert.equal((await rows(p)).length, 3);
  });
  await check('a weak signal that never answers: open within 5 seconds, then it says so and Try again works', async p => {
    await p.context().storageState(); mode = 'hang'; const t = Date.now(); p.reload({ waitUntil: 'commit', timeout: 30000 }).catch(() => {}); await p.waitForTimeout(1500); await row(p, 'Milk').waitFor({ timeout: 9000 }); const took = Date.now() - t; assert.ok(took < 5000, `${took} ms`);
    await says(p, /^Lists from \d\d:\d\d\. Checking for changes…/); await shot(p, 'weak-signal'); await says(p, /^Home OS isn’t answering\. Lists from/, 11000); const b = p.locator('#planner-status button'); assert.equal(await b.innerText(), 'Try again');
    await b.tap(); await p.waitForFunction(() => /Trying/.test(document.querySelector('#planner-status button').textContent)); await p.waitForFunction(() => /Try again/.test(document.querySelector('#planner-status button').textContent), null, { timeout: 11000 }); mode = 'ok'; letGo(); await b.tap(); await quiet(p);
  });
  await check('an answer cut off half way is no answer, and is not kept', async p => { const [text] = await kept(p); mode = q => q.url === '/api/state' ? 'cut' : 'ok'; await p.evaluate(() => { fetchState({ background: true }); }); await says(p, /isn’t answering/, 11000); assert.equal((await kept(p))[0], text); assert.equal((await rows(p)).length, 3); });
  await check('Home OS is down behind a working connection: the app opens and says which', async p => { await lose(p, '502'); await row(p, 'Milk').waitFor(); await says(p, /^Home OS isn’t answering\. Lists from/); });
  await check('signed out: it says so, and Sign in leads to the sign-in page', async p => {
    mode = q => q.url.startsWith('/api/') ? 'signin' : 'ok'; await p.reload(); await row(p, 'Milk').waitFor(); await says(p, /^Signed out\. Lists from \d\d:\d\d\. Sign in$/); await shot(p, 'signed-out'); await row(p, 'Milk').tap(); await says(p, /1 tick waiting to be sent/);
    mode = 'signin'; await p.locator('#planner-status button').tap(); await p.waitForURL(/\/login$/); assert.match(await p.innerText('h1'), /Sign in here/); p.errs.length = 0;
  });
  await check('a slow sign-in page is waited for, not replaced by the stored one', async p => { mode = q => q.url.startsWith('/api/') ? 'signin' : 'ok'; await p.reload(); await says(p, /Signed out/); mode = 'hang'; await p.locator('#planner-status button').tap({ noWaitAfter: true }); await p.waitForTimeout(4500); assert.ok(!/signin/.test(p.url()), 'still waiting'); mode = 'ok'; letGo(); });
  await check('after signing in the address is clean, so a reload with a weak signal still opens', async p => {
    await p.goto(`${O}/?signin=1`); await p.waitForFunction(() => fetchState.lastApplied); assert.ok(!/signin/.test(p.url()), p.url()); await p.evaluate(() => { switchTab('shopping'); window.before = true; });
    await lose(p, 'hang'); await p.waitForFunction(() => !window.before, null, { timeout: 5000 }); await row(p, 'Milk').waitFor();
  });
  await check('only ticks until the server has answered: nothing else is sent, and it says why', async p => {
    await lose(p, 'down'); await row(p, 'Milk').waitFor(); posts = []; await p.fill('#shop-input-name', 'Bagels'); await p.locator('#tab-shopping .find-or-add-submit').tap(); await toast(p, /No signal, so only ticking works for now/); assert.equal(await p.inputValue('#shop-input-name'), 'Bagels', 'what was typed stays'); await shot(p, 'only-ticks');
    await p.evaluate(() => switchTab('pantry')); await p.locator('.pr-open').first().tap(); await p.getByRole('button', { name: /to the shopping list/ }).tap(); await p.waitForTimeout(300); assert.equal(await p.locator('.pr').count(), await p.evaluate(() => state.pantry.filter(i => pantryCategoryId(i) === selectedPantryCategory).length));
    await p.evaluate(() => switchTab('food')); await p.locator('.md-day:not([inert]) .md-main').tap(); await p.locator('#meal-sheet [data-ms-text="Takeaway"]').tap(); await p.waitForFunction(() => /only ticking works/.test(document.getElementById('ms-error').textContent)); await p.locator('[data-ms=close]').tap(); assert.ok(!posts.length); mode = 'ok'; const now = await get(); assert.equal(now.shopping.length, 3); assert.equal(now.pantry.length, 2); assert.equal(now.meals[day(0)].dinner.title, 'Dal tonight');
    await back(p); await quiet(p); await p.evaluate(() => switchTab('shopping')); await p.locator('#tab-shopping .find-or-add-submit').tap(); await row(p, 'Bagels').waitFor();
  });
  await check('ticks on the kept list wait, survive another reload, and are sent; what others did meanwhile stays', async p => {
    await lose(p, 'down'); await row(p, 'Milk').tap(); await row(p, 'Eggs').tap(); await says(p, /^No signal\. Lists from \d\d:\d\d\. 2 ticks waiting to be sent\./); await shot(p, 'ticks-waiting'); assert.equal(await p.locator('#shopping-offline:visible').count(), 0, 'one message, not two'); await p.reload({ waitUntil: 'commit' }).catch(() => {}); await row(p, 'Peas').waitFor(); assert.deepEqual(await rows(p), ['Peas']);
    await other({ op: 'shopping.add', item: { id: 500, name: 'Candles' } }, { op: 'pantry.remove', id: 'q1' }); await back(p); await quiet(p); await p.waitForFunction(() => localStorage.getItem('home-shopping-ticks') === '[]'); const s = await get(); assert.deepEqual(names(s.shopping), ['Candles', 'Peas']); assert.deepEqual(names(s.pantry), ['Onion']); await p.waitForTimeout(300); assert.deepEqual(await rows(p), ['Candles', 'Peas']);
  });
  await check('ticked and undone with no signal: what someone else bought meanwhile stays bought', async p => {
    await lose(p, 'down', false); await row(p, 'Milk').tap(); await p.waitForTimeout(500); await p.locator('.home-toast-undo').tap(); await row(p, 'Milk').waitFor(); await other({ op: 'shopping.remove', id: 101 }); await back(p); await toast(p, /Milk was already off the list/); assert.deepEqual(names((await get()).shopping), ['Peas', 'Eggs']); assert.deepEqual(await rows(p), ['Peas', 'Eggs']);
  });
  await check('ticked and undone with no signal, and nobody else touched it: it is still there', async p => { await lose(p, 'down', false); await row(p, 'Milk').tap(); await p.waitForTimeout(500); await p.locator('.home-toast-undo').tap(); await back(p); await p.waitForFunction(() => localStorage.getItem('home-shopping-ticks') === '[]'); assert.deepEqual(names((await get()).shopping), ['Peas', 'Milk', 'Eggs']); });
  await check('added again by name while its tick waits, and someone else bought it: asked for, so it is there', async p => {
    mode = q => q.method === 'POST' ? 'down' : 'ok'; await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); await other({ op: 'shopping.remove', id: 101 }); await p.fill('#shop-input-name', 'milk'); await p.locator('#tab-shopping .find-or-add-submit').tap(); await p.waitForTimeout(400); await back(p); await p.waitForFunction(() => localStorage.getItem('home-shopping-ticks') === '[]'); assert.ok(names((await get()).shopping).includes('Milk'));
  });
  await check('what is kept is the server’s answer as it came, even with ticks waiting; its time moves on when nothing changed', async p => {
    mode = q => q.method === 'POST' ? 'down' : 'ok'; await row(p, 'Milk').tap(); await p.locator('#shopping-offline').waitFor(); await other({ op: 'shopping.add', item: { id: 501, name: 'Tofu' } }); await p.evaluate(() => fetchState({ background: true })); await row(p, 'Tofu').waitFor(); const [text, at] = await kept(p); assert.equal(text, 'v1\n' + await (await fetch(API + '/api/state')).text()); assert.match(text, /"Milk"/); assert.equal((await rows(p)).includes('Milk'), false);
    await p.waitForTimeout(30); await p.evaluate(() => fetchState({ background: true })); await p.waitForFunction(a => Number(localStorage.getItem('home-last-lists-at')) > a, at); assert.equal((await kept(p))[0], text);
  });
  await check('an answer overtaken by a save is not kept', async p => {
    let free; mode = q => q.url === '/api/state' && q.method === 'GET' ? (free = true, 'hang') : 'ok'; await p.evaluate(() => { window.__f = fetchState({ background: true }); }); for (let i = 0; i < 50 && !free; i++) await p.waitForTimeout(20); const stale = [...held][0], old = JSON.stringify(await get()); mode = 'ok';
    await row(p, 'Milk').tap(); await p.waitForFunction(() => localStorage.getItem('home-shopping-ticks') === '[]'); stale.writeHead(200, J); stale.end(old); held.delete(stale); await p.evaluate(() => window.__f); assert.doesNotMatch((await kept(p))[0], /"Milk"/); assert.ok(!(await rows(p)).includes('Milk'));
  });
  await check('an older copy says its day, and yesterday’s dinner is not tonight’s', async p => {
    await p.evaluate(({ d, date }) => { const s = JSON.parse(localStorage.getItem('home-last-lists').slice(3)); s.meals[d].dinner = { mode: 'manual', title: 'Old dal', manual: 'Old dal', date }; localStorage.setItem('home-last-lists', 'v1\n' + JSON.stringify(s)); }, { d: day(0), date: key(-7) }); await age(p, 2 * DAY); await lose(p, 'down'); await row(p, 'Milk').waitFor(); await says(p, new RegExp(`Lists from ${day(-2)} \\d\\d:\\d\\d\\.`)); await shot(p, 'older-copy');
    for (const t of ['today', 'food']) { await p.evaluate(x => switchTab(x), t); await p.waitForTimeout(200); assert.doesNotMatch(await p.locator(`#tab-${t}`).innerText(), /Old Dal/i, t); } assert.match(await p.locator('#tab-food').innerText(), /Nothing planned/);
  });
  for (const [why, spoil] of [['a week old', p => age(p, 7 * DAY + 1000)], ['from another version', p => p.evaluate(() => localStorage.setItem('home-last-lists', localStorage.getItem('home-last-lists').replace(/^v1/, 'v0')))], ['damaged', p => p.evaluate(() => localStorage.setItem('home-last-lists', 'v1\n{"shopping":'))], ['from the future', p => age(p, -2 * DAY)]]) await check(`a copy that is ${why} is dropped, not shown`, async p => { await spoil(p); await lose(p, 'down'); await says(p, /Your lists couldn’t load/); assert.equal(await p.locator('.shopping-row').count(), 0); assert.deepEqual(await kept(p), [null, 0]); });
  await check('left open past midnight with no signal: the dinner that is over goes', async p => { await p.evaluate(() => switchTab('food')); assert.match(await p.locator('#meals-week-list').innerText(), /Dal Tonight/); await lose(p, 'down', false); await p.evaluate(() => { const real = Date.now; Date.now = () => real() + 864e5; keepListsHonest(); }); await p.waitForTimeout(300); assert.doesNotMatch(await p.locator('#meals-week-list').innerText(), /Dal Tonight/); });
  await check('a good connection: the copy never flashes a message', async p => { await p.addInitScript(() => { window.__said = []; document.addEventListener('DOMContentLoaded', () => { const b = document.getElementById('planner-status'); new MutationObserver(() => { if (!b.hidden && b.innerText.trim()) window.__said.push(b.innerText); }).observe(b, { attributes: true, childList: true, subtree: true, characterData: true }); }); }); await p.reload(); await p.waitForFunction(() => fetchState.lastApplied); await p.waitForTimeout(2200); assert.deepEqual(await p.evaluate(() => window.__said), []); });
  await check('the kitchen screen keeps its lists too', async p => { await lose(p, 'down'); await says(p, /^No signal\. Lists from/); assert.match(await p.locator('#tab-today').innerText(), /Dal Tonight/i); await shot(p, 'kitchen'); }, { w: 1024, h: 748, kiosk: true, tab: 'today' });
  await check('200% zoom and small phones: the message fits', async p => { await lose(p, 'down'); await row(p, 'Milk').tap(); await says(p, /1 tick waiting/); for (const [w, h] of [[320, 640], [195, 422]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150); await shot(p, `message-${w}`); assert.ok(await p.evaluate(() => { const b = document.getElementById('planner-status'), r = b.querySelector('button').getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && r.right <= innerWidth && r.height >= 44 && b.scrollWidth <= b.clientWidth + 1; }), String(w)); } });
  if (!only || only.test('fonts')) { // the font styles hang too: they used to hold the whole page back
    const b = await launch([`--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1:${hole.address().port}, MAP fonts.gstatic.com 127.0.0.1:${hole.address().port}`]); mode = 'ok'; await put(seed);
    try { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: lib.TZ }), p = await c.newPage(); await p.goto(`${O}/manifest.webmanifest`); await p.evaluate(() => navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)); await p.waitForTimeout(500); const t = Date.now(); await p.goto(`${O}/?tab=shopping`, { waitUntil: 'commit' }); await row(p, 'Milk').waitFor({ timeout: 9000 }); assert.ok(Date.now() - t < 6000, `${Date.now() - t} ms`); pass++; console.log('ok   fonts that never answer don’t hold the page back'); } catch (e) { fail++; console.log('FAIL fonts that never answer\n     ', e.message.split('\n')[0]); }
    await b.close();
  }
  await put(base); await browser.close(); for (const s of [login, proxy, hole]) { s.closeAllConnections?.(); s.close(); } console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
