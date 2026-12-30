'use strict';
// There is no login, so these rules are what keeps strangers out.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { app, folder, SETTINGS } = require('./home');
const { isPublic, kind } = require('../server/addresses'), { checkListen } = require('../server/security'), { createApp } = require('../server/app'), { dataFolder, PUBLIC } = require('../server/dataFolder');

test('addresses: only real public ones count as public, in every spelling', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::808:808', '[2606:4700::1111]']) assert.equal(isPublic(ip), true, ip);
  for (const ip of ['127.0.0.1', '127.9.9.9', '10.0.0.1', '172.16.0.1', '172.31.255.255', '10.0.0.7', '169.254.169.254', '100.64.0.1', '100.127.255.255', '0.0.0.0', '192.0.2.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', 'fe80::1', 'fe80::1%eth0', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001::1', 'localhost', '', null]) assert.equal(isPublic(ip), false, String(ip));
});
test('it starts on this computer and on the home network, and nowhere else', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', '10.0.0.20', '10.0.0.5', '100.101.102.103', 'fd7a:115c:a1e0::1']) assert.doesNotThrow(() => checkListen(host), host);
  for (const host of ['0.0.0.0', '::', '8.8.8.8', '2606:4700::1', '::ffff:8.8.8.8', 'my-computer', 'fe80::1', '']) assert.throws(() => checkListen(host), { code: 'PUBLIC_ADDRESS' }, host);
  assert.equal(kind('::ffff:10.0.0.7'), 'private');
  assert.throws(() => checkListen('0.0.0.0'), /did not start[\s\S]*no login[\s\S]*Tailscale Serve/);
});
test('refusing happens before anything is opened or written', t => {
  const dir = path.join(folder(t), 'new'); assert.throws(() => createApp({ data: dir, host: '0.0.0.0' }), { code: 'PUBLIC_ADDRESS' }); assert.equal(fs.existsSync(dir), false);
});
test('the data folder is never inside the web root, also not through a link', t => {
  assert.throws(() => dataFolder(path.join(PUBLIC, 'data')), /outside/); assert.throws(() => dataFolder(PUBLIC), /outside/); assert.equal(fs.existsSync(path.join(PUBLIC, 'data')), false);
  const link = path.join(folder(t), 'link'); try { fs.symlinkSync(PUBLIC, link, 'junction'); } catch { t.skip('links are not allowed here'); return; }
  assert.throws(() => dataFolder(link), /outside/);
});

// fetch() doesn't let a test choose the Host header, so this asks by hand.
const ask = (url, { method = 'GET', headers = {}, body, where = '/api/state' } = {}) => new Promise((done, no) => { const u = new URL(url), r = http.request({ host: u.hostname, port: u.port, path: where, method, headers }, res => { let text = ''; res.on('data', c => { text += c; }); res.on('end', () => done({ status: res.statusCode, headers: res.headers, text })); }); r.on('error', no); r.end(body); });
test('it answers only to names it knows', async t => {
  const a = await app(t), port = new URL(a.url).port, at = host => ask(a.url, { headers: { Host: host } }).then(r => r.status);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]) assert.equal(await at(host), 200, host);
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:1`, `127.0.0.1:${port}.evil.example`, '10.0.0.20']) assert.equal(await at(host), 403, host);
  assert.equal((await ask(a.url, { where: '/', headers: { Host: 'evil.example' } })).status, 403, 'the page too');
  assert.equal(await at('home.example.ts.net'), 403);
  a.settings.save({ network: { allowed: ['https://home.example.ts.net/'] } }, a.settings.value.version);
  assert.equal(await at('home.example.ts.net'), 200, 'after it was added in Settings, without a restart');
});
test('other websites can neither read nor write', async t => {
  const a = await app(t, { settings: { ...SETTINGS, network: { allowed: ['https://home.example.ts.net'] } } }), port = new URL(a.url).port;
  const Host = `127.0.0.1:${port}`, body = JSON.stringify({ ops: [{ op: 'shopping.add', item: { id: 1, name: 'Milk' } }] }), json = { Host, 'Content-Type': 'application/json' };
  const post = headers => ask(a.url, { method: 'POST', where: '/api/household', headers, body }).then(r => r.status);
  for (const h of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: `https://127.0.0.1:${port}` }, { Origin: 'http://127.0.0.1:1' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) { assert.equal(await post({ ...json, ...h }), 403, JSON.stringify(h)); assert.equal((await ask(a.url, { headers: { Host, ...h } })).status, 403, `reading, ${JSON.stringify(h)}`); }
  assert.equal(await post({ Host, 'Content-Type': 'text/plain' }), 415, 'a form can only send this'); assert.equal(await post({ Host }), 415);
  assert.deepEqual(a.lists.view().shopping, [], 'nothing refused was saved');
  for (const h of [{}, { Origin: a.url }, { Origin: 'https://home.example.ts.net' }, { 'Sec-Fetch-Site': 'same-origin' }]) assert.equal(await post({ ...json, ...h }), 200, JSON.stringify(h));
  const r = await ask(a.url, { headers: { Host } }); assert.equal(r.headers['access-control-allow-origin'], undefined); assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal((await ask(a.url, { method: 'OPTIONS', headers: { Host, Origin: 'https://evil.example' } })).status, 403);
});
test('it does not answer through Tailscale Funnel, which is the open internet', async t => {
  const a = await app(t), r = await ask(a.url, { where: '/', headers: { Host: new URL(a.url).host, 'Tailscale-Funnel-Request': '?1' } }); assert.equal(r.status, 403); assert.match(r.text, /Tailscale Serve/);
});
test('nothing but the public folder can be downloaded', async t => {
  const a = await app(t), get = where => ask(a.url, { where, headers: { Host: new URL(a.url).host } }).then(r => r.status);
  for (const where of ['/server/app.js', '/package.json', '/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/%2e%2e%5cpackage.json', '/settings.json', '/state.json', '/.git/config', '/css', '/css/', '/%00', '/%', '//etc/passwd', '/index.html%00.js', '/household.js/']) assert.equal(await get(where), 404, where);
  assert.equal(await get('/household.js'), 200);
  assert.equal((await ask(a.url, { method: 'POST', where: '/household.js', headers: { Host: new URL(a.url).host } })).status, 405);
});
test('the page may load nothing from anywhere else', async t => {
  const a = await app(t), r = await a.api('GET', '/'), csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/); assert.match(csp, /connect-src 'self'/); assert.match(csp, /frame-ancestors 'none'/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const here = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8');
  for (const f of ['index.html', 'settings.html']) assert.doesNotMatch(here(f), /(?:src|href)="(?:https?:)?\/\//, f);
});
test('a request that is too big is refused, and a broken one is explained', async t => {
  const a = await app(t); assert.equal((await a.api('POST', '/api/household', { ops: ['x'.repeat(300000)] })).status, 413);
  const r = await ask(a.url, { method: 'POST', where: '/api/household', headers: { Host: new URL(a.url).host, 'Content-Type': 'application/json' }, body: '{' }); assert.equal(r.status, 400); assert.match(r.text, /Invalid JSON/);
  assert.equal((await a.api('GET', '/api/nothing')).status, 404); assert.equal((await a.api('DELETE', '/api/state')).status, 405);
});
test('private files: only this user can open them', { skip: process.platform === 'win32' }, async t => {
  const a = await app(t), modes = []; await a.api('POST', '/api/routine/events', { id: require('node:crypto').randomUUID(), person: 'a', source: 'phone', type: 'water', amountMl: 250 });
  const look = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name), m = fs.statSync(f).mode & 0o777; modes.push(e.name); assert.equal(m, e.isDirectory() ? 0o700 : 0o600, e.name); if (e.isDirectory()) look(f); } };
  assert.equal(fs.statSync(a.folder.dir).mode & 0o777, 0o700); look(a.folder.dir);
  for (const f of ['settings.json', 'state.json', 'push.json', 'recipes.sqlite', 'routine-config.json', 'routine-events.jsonl', 'backups']) assert.ok(modes.includes(f), f);
});
