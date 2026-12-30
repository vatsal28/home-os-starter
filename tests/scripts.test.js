'use strict';
// The commands a person or an agent runs: start, setup, demo, backup and restore.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { spawn } = require('node:child_process');
const { folder, SETTINGS, PLACES, closeLater } = require('./home');
const ROOT = path.join(__dirname, '..');
const freePort = () => new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
// Runs a script to its end, or until it prints `until`. Every test has its own HOME.
function run(t, name, { args = [], home = folder(t), env = {}, until } = {}) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts', `${name}.js`), ...args], { cwd: home, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, ...env } });
  closeLater(t, () => child.exitCode === null && !child.signalCode && new Promise(done => { child.on('exit', done); child.kill('SIGKILL'); }));
  let out = ''; const end = new Promise(done => child.on('exit', code => done({ code, out: () => out, child, home })));
  return new Promise(done => { const more = d => { out += d; if (until && until.test(out)) done({ code: null, out: () => out, child, home, end }); }; child.stdout.on('data', more); child.stderr.on('data', more); end.then(done); });
}
const write = (dir, name, v) => { const f = path.join(dir, name); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); return f; };

test('a home from one JSON file: set up, start, change while it runs, stop, start again', async t => {
  const home = folder(t), port = await freePort(), env = { HOME_OS_PORT: String(port) }, url = `http://127.0.0.1:${port}`;
  const s = await run(t, 'setup', { home, args: [write(home, 'home.json', SETTINGS)] }); assert.equal(s.code, 0, s.out()); assert.match(s.out(), /Saved for Maya and Theo in Dublin/); assert.ok(fs.existsSync(path.join(home, '.home-os', 'settings.json')), 'the default folder is in HOME');
  const a = await run(t, 'start', { home, env, until: /running at/ }); assert.match(a.out(), new RegExp(url)); assert.equal((await fetch(`${url}/api/state`)).status, 200);
  const change = await run(t, 'setup', { home, args: [write(home, 'place.json', { place: PLACES.newYork })] }); assert.equal(change.code, 0, change.out()); assert.equal((await (await fetch(`${url}/api/settings`)).json()).settings.place.city, 'New York', 'the running app knows at once');
  const second = await run(t, 'start', { home, env: { HOME_OS_PORT: String(await freePort()) } }); assert.equal(second.code, 1); assert.match(second.out(), /already running/, 'two on one folder would overwrite each other');
  const r = await run(t, 'restore', { home, args: ['2026-01-01'] }); assert.equal(r.code, 1); assert.match(r.out(), /Stop it first/);
  const b = await run(t, 'backup', { home }); assert.equal(b.code, 0, b.out()); assert.match(b.out(), /Backup of \d{4}-\d\d-\d\d-\d{4} made/);
  a.child.kill('SIGTERM'); await a.end; const c = await run(t, 'restore', { home }); const day = c.out().match(/\n(\d{4}-\d\d-\d\d)\n/)[1]; const back = await run(t, 'restore', { home, args: [day] }); assert.equal(back.code, 0, back.out()); assert.match(back.out(), /is back/);
  const again = await run(t, 'start', { home, env, until: /running at/ }); assert.equal(again.code, null, again.out());
});
test('setup says what is wrong with the file and changes nothing', async t => {
  const home = folder(t), bad = await run(t, 'setup', { home, args: [write(home, 'a.json', { people: [{ name: 'Maya' }] })] }); assert.equal(bad.code, 1); assert.match(bad.out(), /Nothing was changed[\s\S]*city/); assert.equal(fs.existsSync(path.join(home, '.home-os', 'settings.json')), false);
  assert.match((await run(t, 'setup', { home, args: [write(home, 'b.json', '{oops')] })).out(), /not valid JSON/); assert.match((await run(t, 'setup', { home, args: ['none.json'] })).out(), /no file/); assert.match((await run(t, 'setup', { home })).out(), /Usage/);
});
test('it refuses to start on a public address, and on an address for everyone', async t => {
  for (const host of ['0.0.0.0', '::', '8.8.8.8']) { const r = await run(t, 'start', { env: { HOME_OS_HOST: host } }); assert.equal(r.code, 1); assert.match(r.out(), /did not start/); assert.match(r.out(), /no login/); assert.doesNotMatch(r.out(), /at Object|node:internal/, 'words, not a stack'); }
});
test('a port that is taken is said in words', async t => { const s = net.createServer().listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r)); t.after(() => s.close()); const r = await run(t, 'start', { env: { HOME_OS_PORT: String(s.address().port) } }); assert.equal(r.code, 1); assert.match(r.out(), /already in use/); });
test('the demo: its own folder, made-up people, no notifications, and never someone’s data', async t => {
  const home = folder(t), port = await freePort(), url = `http://127.0.0.1:${port}`, d = await run(t, 'demo', { home, env: { HOME_OS_DEMO_PORT: String(port), HOME_OS_PORT: '1' }, until: /Stop it with/ }); assert.equal(d.code, null, d.out()); assert.deepEqual(fs.readdirSync(home), ['.home-os-demo']);
  const get = async p => (await fetch(url + p)).json(); assert.equal((await get('/api/settings')).demo, true); const month = await get('/api/board/month'); assert.ok(month.events.length > 5); assert.deepEqual(month.failed, []); assert.ok((await get('/api/state')).pantry.length > 20); assert.equal((await get('/api/weather')).source, 'made up');
  const push = await fetch(`${url}/api/routine/reminders/device`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(push.status, 409); assert.match((await push.json()).error, /never sends/);
  d.child.kill('SIGKILL'); await d.end; const other = folder(t); fs.writeFileSync(path.join(other, 'photo.jpg'), 'mine'); const no = await run(t, 'demo', { env: { HOME_OS_DEMO_DATA: other } }); assert.equal(no.code, 1); assert.match(no.out(), /left it alone/); assert.deepEqual(fs.readdirSync(other), ['photo.jpg']);
  const same = await run(t, 'demo', { env: { HOME_OS_DATA: other, HOME_OS_DEMO_DATA: other } }); assert.match(same.out(), /folder of its own/);
});
test('stop ends the app for real, says so, and has nothing to do the second time', async t => {
  const home = folder(t), port = await freePort(); await run(t, 'setup', { home, args: [write(home, 'home.json', SETTINGS)] });
  const a = await run(t, 'start', { home, args: ['--port', String(port)], until: /Data folder/ }); assert.match(a.out(), new RegExp(`:${port}`), '--port works too');
  const s = await run(t, 'stop', { home }); assert.equal(s.code, 0, s.out()); assert.match(s.out(), /has stopped/); await a.end; await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`));
  assert.match((await run(t, 'stop', { home })).out(), /not running/);
  for (const bad of [['--port'], ['--port', 'x'], ['--port', '70000']]) { const r = await run(t, 'start', { home, args: bad }); assert.equal(r.code, 1); assert.match(r.out(), /--port must be a number/); }
});
test('stop notices when a service brings the app back', async t => {
  const home = folder(t), port = await freePort(), args = ['--port', String(port)]; await run(t, 'setup', { home, args: [write(home, 'home.json', SETTINGS)] });
  const a = await run(t, 'start', { home, args, until: /Data folder/ }), stopping = run(t, 'stop', { home }); await a.end; await run(t, 'start', { home, args, until: /Data folder/ });
  const s = await stopping; assert.equal(s.code, 3, s.out()); assert.match(s.out(), /started again by itself/);
});
test('stop -- demo ends only the demo', async t => {
  const home = folder(t), [port, demo] = [await freePort(), await freePort()]; await run(t, 'setup', { home, args: [write(home, 'home.json', SETTINGS)] });
  await run(t, 'start', { home, args: ['--port', String(port)], until: /Data folder/ }); const d = await run(t, 'demo', { home, args: ['--port', String(demo)], until: /Stop it with/ });
  const s = await run(t, 'stop', { home, args: ['demo'] }); assert.equal(s.code, 0, s.out()); assert.match(s.out(), /The demo has stopped/); await d.end;
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/health`)).status, 200); assert.match((await run(t, 'stop', { home, args: ['demo'] })).out(), /The demo is not running/); assert.equal((await run(t, 'stop', { home, args: ['all'] })).code, 1);
});
