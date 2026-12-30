'use strict';
/* Would it work for a stranger? Clones this repository into an empty folder, gives it an
   empty HOME, installs what package-lock.json names, sets up a home from a JSON file, and
   then uses every tab in a browser, stops, starts again and looks for what was entered.
   Run with: node qa/clean-machine.js (needs git, npm and the network for `npm ci`). */
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const lib = require('./lib');
const PORT = String(Number(process.env.QA_PORT || 5311) + 1), O = `http://127.0.0.1:${PORT}`, REPO = path.join(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'home-os-clean-')), HOME = path.join(root, 'home'), APP = path.join(root, 'app'); fs.mkdirSync(HOME);
const npm = path.join(path.dirname(process.execPath), process.platform === 'win32' ? 'npm.cmd' : 'npm');
// What the network of the machine needs (a proxy, a certificate), and nothing of the person.
const net = Object.fromEntries(Object.entries(process.env).filter(([k]) => /proxy|_CA_|CERT|CAINFO/i.test(k))), bare = { PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, SystemRoot: process.env.SystemRoot, HOME_OS_PORT: PORT };
const run = (cmd, args, env = bare) => { const r = spawnSync(cmd, args, { cwd: fs.existsSync(APP) ? APP : root, env, encoding: 'utf8', shell: process.platform === 'win32' }); if (r.status) throw new Error(`${path.basename(cmd)} ${args.join(' ')}\n${r.stdout}${r.stderr}`); return r.stdout; };
const start = () => new Promise((done, no) => { const child = spawn(npm, ['start'], { cwd: APP, env: bare, detached: process.platform !== 'win32' }); let out = ''; const more = d => { out += d; if (/running at/.test(out)) done(child); }; child.stdout.on('data', more); child.stderr.on('data', more); child.on('exit', () => no(new Error(out))); });
const stop = child => new Promise(done => { child.removeAllListeners('exit'); child.on('exit', done); try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); } });
let steps = 0; const step = name => { steps++; console.log('ok  ', name); };
let running = null, browser = null;
(async () => {
  run('git', ['clone', '-q', '--no-hardlinks', REPO, APP]); step('cloned into an empty folder');
  run(npm, ['ci', '--no-audit', '--no-fund'], { ...bare, ...net }); assert.deepEqual(fs.readdirSync(path.join(APP, 'node_modules')).filter(f => !f.startsWith('.')), ['ical.js']); step('installed, one library');
  fs.writeFileSync(path.join(HOME, 'home.json'), JSON.stringify({ people: [{ name: 'Kim', color: 'teal' }, { name: 'Lee', color: 'orange' }], place: { city: 'Pune', latitude: 18.52, longitude: 73.86, timeZone: 'Asia/Kolkata', locale: 'en-IN' }, tiles: { water: true, supplement: true, walks: true } }));
  assert.match(run(npm, ['run', 'setup', '--', path.join(HOME, 'home.json')]), /Saved for Kim and Lee in Pune/); step('set up from a JSON file');
  running = await start(); step('started');
  browser = await chromium.launch(lib.CHROME); const errors = [];
  const open = async tab => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }), p = await c.newPage(); p.on('pageerror', e => errors.push(`${tab}: ${e.message}`)); p.setDefaultTimeout(8000); await p.goto(`${O}/?tab=${tab}`); return p; };
  let p = await open('today'); await p.locator('.pt-name', { hasText: 'Kim' }).waitFor(); assert.match(await p.locator('.up-next').innerText(), /Add a calendar/); await p.locator('.pt-ring.is-off, button.pt-ring').first().waitFor();
  await p.locator('button.pt-ring').first().tap(); await p.locator('#hb-undo', { hasText: 'saved' }).waitFor(); await p.locator('.pt-walks').first().tap({ delay: 900 }).catch(() => {}); await p.locator('#add-fab').tap(); await p.locator('[data-add=chore]').tap(); await p.fill('#add-chore-name', 'Call the plumber'); await p.locator('#add-chore-submit').tap(); await p.locator('.pt-row', { hasText: 'Call the plumber' }).waitFor(); step('Today: water and a to-do');
  p = await open('food'); await p.locator('.md-main').first().tap(); await p.locator('[data-ms-recipe]').first().tap(); await p.locator('.home-toast', { hasText: 'dinner' }).waitFor(); const dinner = await p.locator('.md-title').first().innerText(); await p.locator('[data-view=all]').tap(); await p.locator('#recipe-db-results .rt').first().waitFor(); assert.match(await p.locator('.recipe-count-label').innerText(), /8 of 8/); await p.locator('#recipe-add').tap(); await p.fill('#recipe-edit [name=title]', 'Beans on toast'); await p.fill('#recipe-edit [name=ingredients]', '1 can beans\n2 slices bread, toasted'); await p.fill('#recipe-edit [name=steps]', 'Warm the beans.\nEat.'); await p.locator('#recipe-edit [type=submit]').tap(); await p.locator('.home-toast', { hasText: 'Added' }).waitFor(); step('Meals: tonight planned, a recipe added');
  p = await open('pantry'); await p.fill('#pantry-search-input', 'Rice'); await p.keyboard.press('Enter'); await p.locator('.pantry-row', { hasText: 'Rice' }).waitFor(); step('Pantry: an item added');
  p = await open('shopping'); await p.fill('#shop-input-name', 'Milk'); await p.keyboard.press('Enter'); await p.locator('.shopping-row', { hasText: 'Milk' }).waitFor(); await p.fill('#shop-input-name', 'Eggs'); await p.keyboard.press('Enter'); await p.locator('.shopping-row', { hasText: 'Eggs' }).tap(); await p.waitForTimeout(900); step('Shopping: two added, one ticked');
  p = await open('today'); await p.goto(`${O}/settings`); await p.locator('.st-foot button').waitFor(); assert.equal(await p.inputValue('[name=name-0]'), 'Kim'); step('Settings open');
  await stop(running); running = await start(); step('stopped and started again');
  p = await open('today'); await p.locator('.pt-row', { hasText: 'Call the plumber' }).waitFor(); await p.waitForFunction(() => /250|0\.25/.test(document.querySelector('button.pt-ring')?.getAttribute('aria-label') || '')); assert.equal((await p.locator('.pt-dish').innerText()).replace(/\s+/g, ' '), dinner.replace(/\s+/g, ' '));
  p = await open('shopping'); await p.locator('.shopping-row', { hasText: 'Milk' }).waitFor(); assert.equal(await p.locator('.shopping-row').count(), 1); p = await open('pantry'); await p.fill('#pantry-search-input', 'rice'); await p.locator('.pantry-row', { hasText: 'Rice' }).waitFor(); p = await open('food'); await p.locator('[data-view=all]').tap(); await p.fill('#recipe-db-search', 'beans on'); await p.locator('.rt', { hasText: 'Beans On Toast' }).waitFor(); step('everything is still there');
  const data = path.join(HOME, '.home-os'); assert.deepEqual(fs.readdirSync(HOME).sort().filter(f => !['.npm', '.config', '.cache'].includes(f)), ['.home-os', 'home.json'], 'nothing else was written in HOME'); assert.equal(fs.readdirSync(path.join(data, 'backups')).length, 1); assert.equal(spawnSync('git', ['-C', APP, 'status', '--porcelain'], { encoding: 'utf8' }).stdout, '', 'and nothing in the app’s own folder'); step('one backup, and nothing written anywhere else');
  assert.deepEqual(errors, []); console.log(`the clean machine check passes: ${steps} pass, 0 fail`);
})().catch(e => { console.error('FAIL', e.message); process.exitCode = 1; }).finally(async () => { await browser?.close(); if (running) await stop(running); fs.rmSync(root, { recursive: true, force: true }); process.exit(); });
