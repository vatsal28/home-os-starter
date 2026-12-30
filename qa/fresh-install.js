'use strict';
/* Follows skills/set-up-home-os on this very machine: install, set up while running, restart,
   backup, restore, and then the "start with the computer" part exactly as always-on.md has it.
   The commands come out of that file, so the instructions themselves are what is tested.
   Made for GitHub's empty machines: it adds a real start entry for this user and takes it away.
   Run with: node qa/fresh-install.js --yes-this-machine (needs git, npm and the network). */
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
if (!process.argv.includes('--yes-this-machine')) { console.error('This adds a start entry for your user. Add --yes-this-machine if that is what you want.'); process.exit(2); }
const REPO = path.join(__dirname, '..'), WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const HOME = os.homedir(), FOLDER = path.join(HOME, 'home-os-check'), DATA = path.join(HOME, '.home-os'), O = 'http://127.0.0.1:4646';
assert.ok(!fs.existsSync(DATA), `${DATA} exists: this machine has a home already`); assert.ok(!fs.existsSync(FOLDER));
const npm = WIN ? 'npm.cmd' : 'npm', steps = [], step = s => { steps.push(s); console.log('ok  ', s); };
function run(cmd, args, { cwd = FOLDER, shell = WIN && cmd === npm, ok = true, input } = {}) {
  const r = spawnSync(cmd, args, { cwd, shell, input, encoding: 'utf8', timeout: 300000 }), text = `${r.stdout || ''}${r.stderr || ''}`;
  if (ok && r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} ended with ${r.status ?? r.error}\n${text.slice(-1500)}`);
  return text;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const get = async p => { const r = await fetch(O + p); return r.json(); };
const post = async (p, body) => { const r = await fetch(O + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); assert.equal(r.status, 200, await r.clone().text()); return r.json(); };
const comesBack = () => { const r = spawnSync(npm, ['run', 'stop'], { cwd: FOLDER, encoding: 'utf8', timeout: 60000 }); assert.equal(r.status, 3, r.stdout + r.stderr); assert.match(r.stdout, /started again by itself/); };
async function health(want, ms = 60000) { for (const end = Date.now() + ms; Date.now() < end; await wait(500)) { const up = await get('/api/health').catch(() => null); if (!!up === want) return up; } throw new Error(want ? 'Home OS did not answer' : 'Home OS still answers'); }
let child; const start = () => { child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/start.js'], { cwd: FOLDER, stdio: 'inherit' }); return health(true); };
const stop = async () => { child.kill(); await health(false); };
// The fenced blocks of one language under a heading, with the two placeholders filled in.
function blocks(text, title, lang) {
  const found = []; let open = null;
  for (const line of text.split(/^## /m).find(p => p.startsWith(title)).split(/\r?\n/)) {
    if (!line.startsWith('```')) { open?.lines.push(line); continue; }
    if (open) { if (open.lang === lang) found.push(open.lines.join('\n') + '\n'); open = null; } else open = { lang: line.slice(3), lines: [] };
  }
  assert.ok(found.length, `${title} has no such block`);
  return found.map(b => b.replaceAll('FOLDER', FOLDER).replace(/(^|[>="'\s])NODE(?=[\s<"'])/gm, (_, before) => before + process.execPath));
}

(async () => {
  run('git', ['clone', '-q', REPO, FOLDER], { cwd: HOME }); run(npm, ['ci', '--no-audit', '--no-fund']); step('downloaded and installed');
  assert.match(run(npm, ['test']), /fail 0/); step('its own tests pass');
  assert.equal((await start()).ready, false); step('starts empty');
  const found = (await get('/api/places?q=Lisbon')).places[0]; assert.equal(found.timeZone, 'Europe/Lisbon'); step('finds a city');
  const file = path.join(os.tmpdir(), 'home os check.json'); fs.writeFileSync(file, JSON.stringify({ people: [{ name: 'Maya', color: 'green' }, { name: 'Theo', color: 'pink' }], place: { ...found, locale: 'en-GB', region: undefined }, food: { avoid: ['fish'], without: ['mushrooms'] } }));
  assert.match(run(npm, ['run', 'setup', '--', WIN ? `"${file}"` : file]), /Saved for Maya and Theo in Lisbon/); assert.equal((await get('/api/health')).ready, true); step('set up while it runs, from a path with a space');
  await post('/api/household', { ops: [{ op: 'shopping.add', item: { id: 1, name: 'Oat milk' } }] }); assert.match(run(npm, ['run', 'backup']), /\w/); step('a list is saved and a backup is made');
  await post('/api/household', { ops: [{ op: 'shopping.remove', id: 1 }] }); await stop();
  const day = fs.readdirSync(path.join(DATA, 'backups')).map(f => f.match(/^\d{4}-\d\d-\d\d-\d{4}$/)?.[0]).find(Boolean); run(npm, ['run', 'restore', '--', day]);
  await start(); assert.deepEqual((await get('/api/state')).shopping.map(x => x.name), ['Oat milk']); step('the backup comes back after a restart'); await stop();

  const text = fs.readFileSync(path.join(FOLDER, 'skills', 'set-up-home-os', 'references', 'always-on.md'), 'utf8');
  if (WIN) {
    const ps = path.join(os.tmpdir(), 'home-os-task.ps1'); fs.writeFileSync(ps, '﻿' + blocks(text, 'Windows', 'powershell')[0]);
    console.log(run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps])); assert.equal((await health(true)).ready, true); step('starts as a scheduled task, without a window');
    const shell = s => run('powershell.exe', ['-NoProfile', '-Command', s]); shell("Stop-ScheduledTask -TaskName 'Home OS'"); await wait(2000); console.log(await get('/api/health').then(() => 'note: the task stopped, the app did not', () => 'note: stopping the task stops the app'));
    run(npm, ['run', 'stop']); await health(false); step('stop ends it'); shell("Start-ScheduledTask -TaskName 'Home OS'"); await health(true); step('the task starts it again'); assert.match(run(npm, ['run', 'stop']), /has stopped/); await health(false);
    shell("Unregister-ScheduledTask -TaskName 'Home OS' -Confirm:$false"); step('stops and goes away');
  } else if (MAC) {
    const file = path.join(HOME, 'Library', 'LaunchAgents', 'org.home-os.starter.plist'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, blocks(text, 'Mac', 'xml')[0]);
    console.log(run('bash', ['-e'], { input: blocks(text, 'Mac', '')[0] })); assert.equal((await health(true)).ready, true); step('starts as a launch agent');
    run('bash', ['-c', 'launchctl kickstart -k gui/$(id -u)/org.home-os.starter']); await wait(1500); await health(true); step('restarts'); await wait(11000); comesBack(); step('comes back when it is stopped');
    run('bash', ['-c', 'launchctl bootout gui/$(id -u)/org.home-os.starter']); await health(false); fs.unlinkSync(file); step('stops and goes away');
  } else {
    const [unit, commands] = blocks(text, 'Linux', ''), file = path.join(HOME, '.config', 'systemd', 'user', 'home-os.service'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, unit);
    console.log(run('bash', ['-e'], { input: commands.replace('user status home-os', 'user status home-os --no-pager') })); assert.equal((await health(true)).ready, true); step('starts as a user service'); comesBack(); step('comes back when it is stopped');
    run('systemctl', ['--user', 'disable', '--now', 'home-os']); await health(false); fs.unlinkSync(file); step('stops and goes away');
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).people.map(p => p.name), ['Maya', 'Theo']); step('the data is still there');
  console.log(`${process.platform}: ${steps.length} pass, 0 fail`);
})().catch(e => { console.error('FAIL', e.stack); process.exitCode = 1; }).finally(() => child?.kill());
