'use strict';
/* The engines of Safari and Firefox: every tab, on a phone and a tablet, by day and by night.
   Run with: NODE_PATH=<folder with playwright> node qa/other-browsers.js webkit firefox
   It needs `playwright` with those browsers installed, outside this folder. */
const playwright = require('playwright'), assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawn } = require('node:child_process');
const PORT = '5316', O = `http://127.0.0.1:${PORT}`, home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-os-look-')), out = process.env.QA_OUT; if (out) fs.mkdirSync(out, { recursive: true });
const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/demo.js'], { cwd: path.join(__dirname, '..'), stdio: 'inherit', env: { ...process.env, HOME: home, USERPROFILE: home, HOME_OS_DEMO_PORT: PORT } });
let pass = 0, fail = 0;
(async () => {
  for (let i = 0; ; i++) { if (await fetch(`${O}/api/health`).then(r => r.ok, () => false)) break; if (i > 60) throw new Error('the demo did not start'); await new Promise(r => setTimeout(r, 500)); }
  for (const name of process.argv.slice(2)) {
    const browser = await playwright[name].launch();
    for (const [size, width, height, colorScheme] of [['phone', 390, 844, 'light'], ['phone at night', 390, 844, 'dark'], ['tablet', 1024, 748, 'light'], ['tablet at night', 1024, 748, 'dark']]) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme, hasTouch: name !== 'firefox', ...(name === 'webkit' && width < 600 ? { isMobile: true, deviceScaleFactor: 2 } : {}) }), page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
      try {
        for (const tab of ['today', 'food', 'recipes', 'pantry', 'shopping']) {
          await page.goto(`${O}/?tab=${tab}`); await page.waitForTimeout(1500);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tab} scrolls sideways`); assert.ok((await page.evaluate(() => document.body.innerText)).length > 80, `${tab} is empty`);
          if (out) await page.screenshot({ path: path.join(out, `${name}-${size}-${tab}.png`.replaceAll(' ', '-')) });
        }
        await page.goto(`${O}/?tab=today`); const ring = page.locator('.pt-ring[aria-label^="Water"]').first(), before = await ring.getAttribute('aria-label'); await ring.click(); await page.waitForFunction(b => document.querySelector('.pt-ring[aria-label^="Water"]')?.getAttribute('aria-label') !== b, before);
        await page.goto(`${O}/settings`); await page.locator('.st-foot button').waitFor(); assert.deepEqual(errors, []); pass++; console.log('ok  ', name, size);
      } catch (e) { fail++; console.log('FAIL', name, size, String(e.message).split('\n')[0], errors.join(' | ').slice(0, 300)); }
      await context.close();
    }
    await browser.close();
  }
  console.log(`${pass} pass, ${fail} fail`); process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { app.kill(); setTimeout(() => fs.rmSync(home, { recursive: true, force: true }), 500); });
