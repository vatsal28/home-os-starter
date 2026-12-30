'use strict';
// The files the browser gets: complete, under one release, and with nothing left to fill in.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { app } = require('./home');
const PUBLIC = path.join(__dirname, '..', 'public'), ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => ['node_modules', '.git'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

test('every file the pages ask for exists, and every script and style is asked for', async t => {
  const a = await app(t), used = new Set();
  for (const page of ['index.html', 'settings.html']) for (const [, f] of read(page).matchAll(/(?:src|href)="(\/[^"?#]+)/g)) if (!['/settings'].includes(f)) used.add(f);
  for (const css of fs.readdirSync(path.join(PUBLIC, 'css'))) for (const [, f] of read(`css/${css}`).matchAll(/url\("?(\/[^")]+)/g)) used.add(f);
  for (const f of ['/icons/badge-96.png', ...JSON.parse(read('manifest.webmanifest').replaceAll('__RELEASE__', 'x')).icons.map(i => i.src.split('?')[0]), ...[1, 2, 3, 4].map(n => `/assets/idle/idle-${n}.jpg`)]) used.add(f);
  for (const f of used) assert.equal((await a.api('GET', f)).status, 200, f);
  for (const f of fs.readdirSync(PUBLIC).filter(f => /\.js$/.test(f) && f !== 'sw.js')) assert.ok(used.has(`/${f}`), `${f} is in no page`); for (const f of fs.readdirSync(path.join(PUBLIC, 'css'))) assert.ok(used.has(`/css/${f}`), `${f} is in no page`);
});
test('one release for everything, and it changes when the settings do', async t => {
  const a = await app(t), page = (await a.api('GET', '/')).text, release = page.match(/data-home-release="([^"]+)"/)[1]; assert.match(release, /^home-os-[0-9a-f]{12}$/); assert.equal(a.release(), release);
  assert.deepEqual([...new Set([...page.matchAll(/\?v=([^"]+)"/g)].map(m => m[1]))], [release]); const sw = (await a.api('GET', '/sw.js')).text; assert.ok(sw.includes(`const CACHE = '${release}'`)); assert.doesNotMatch(page + sw + (await a.api('GET', '/manifest.webmanifest')).text, /__[A-Z]+__/);
  a.settings.save({ people: [{ name: 'Mia', color: 'teal' }] }, 1); assert.notEqual(a.release(), release, 'open pages are offered the update'); assert.ok((await a.api('GET', '/')).text.includes('"name":"Mia"'));
});
test('the worker keeps the page, scripts, styles and fonts, and nothing private or big', async t => {
  const a = await app(t), sw = (await a.api('GET', '/sw.js')).text, shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1]);
  for (const f of ['/', '/app.js', '/household.js', '/css/theme.css', '/icons/icon-192.png']) assert.ok(shell.includes(f), f); assert.ok(shell.some(f => f.endsWith('.woff2'))); assert.ok(!shell.some(f => /\/api\/|idle-|settings|sw\.js|\.md$|\.txt$/.test(f) && f !== '/css/settings.css'), shell.join());
  for (const f of shell) assert.equal((await a.api('GET', f)).status, 200, f); assert.match(sw, /isApi\(url\)[^\n]*return/); assert.match(sw, /showNotification\(m\.title \|\| 'Home OS'/, 'something is always shown');
});
test('settings reach the page, secrets do not', async t => {
  const a = await app(t); a.settings.save({ contact: 'owner@example.test', network: { allowed: ['https://home.example.ts.net'] }, calendars: [{ name: 'Family', url: 'https://cal.example.test/secret.ics' }] }, 1);
  const page = (await a.api('GET', '/')).text; assert.ok(page.includes('"calendars":1')); assert.doesNotMatch(page, /example\.test|example\.ts\.net/);
});
test('it runs without a shell, a database program or one system’s paths', () => {
  for (const f of walk(ROOT).filter(f => /(server|scripts)[\\/].*\.js$/.test(f))) { const t = fs.readFileSync(f, 'utf8'); assert.doesNotMatch(t, /child_process|sqlite3['"\s]|\/home\/|\/Users\/|\/tmp\b|\/usr\//, path.relative(ROOT, f)); }
});
test('plain words: no long dashes in any file', () => {
  const dashes = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
  for (const f of walk(ROOT).filter(f => /\.(js|cjs|css|html|json|md|txt|webmanifest|svg)$|LICENSE|gitignore/.test(f))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), dashes, path.relative(ROOT, f));
});
