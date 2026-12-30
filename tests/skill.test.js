'use strict';
// The setup skill is read by agents that trust it: what it names has to exist and work.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
require('./home');
const { check } = require('../server/settings');
const root = path.join(__dirname, '..'), dir = path.join(root, 'skills', 'set-up-home-os'), read = f => fs.readFileSync(f, 'utf8');
const files = [path.join(dir, 'SKILL.md'), ...fs.readdirSync(path.join(dir, 'references')).map(f => path.join(dir, 'references', f))], all = files.map(read).join('\n');

test('the skill has a name and says when to use it', () => { const head = read(files[0]).match(/^---\r?\n([\s\S]+?)\r?\n---/)[1]; assert.match(head, /^name: set-up-home-os$/m); assert.match(head, /Use when/); assert.match(read(path.join(root, 'README.md')), /skills\/set-up-home-os\/SKILL\.md/); });
test('every command, file and link in it exists', () => {
  const { scripts } = require('../package.json'); for (const [, s] of all.matchAll(/npm run ([a-z]+)/g)) assert.ok(scripts[s], `npm run ${s}`);
  for (const f of files) for (const [, to] of read(f).matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(fs.existsSync(path.join(path.dirname(f), to)), `${path.basename(f)} links to ${to}`);
  for (const f of ['AGENTS.md', 'docs/api.md', 'scripts/start.js']) { assert.ok(all.includes(f) && fs.existsSync(path.join(root, f)), f); }
  assert.match(read(path.join(root, 'server', 'app.js')) + read(path.join(root, 'scripts', 'start.js')), /4646/); assert.match(read(path.join(root, 'scripts', 'demo.js')), /4647/); assert.match(read(path.join(root, 'public', 'board.js')), /Use this device as the kitchen screen/);
});
test('its examples are accepted by the settings', () => {
  const blocks = [...all.matchAll(/```json\r?\n([\s\S]+?)```/g)].map(m => JSON.parse(m[1])); assert.equal(blocks.length, 2);
  const home = check(blocks.find(b => b.people), null); assert.ok(home.ok, home.errors?.join()); const more = check(blocks.find(b => b.network), home.value); assert.ok(more.ok, more.errors?.join()); assert.deepEqual(more.value.network.allowed, ['https://home.example.ts.net']);
  const { COLORS } = require('../public/household'); if (COLORS) for (const c of Object.keys(COLORS)) assert.ok(read(files[0]).includes(c), `it offers ${c}`);
});
test('it never opens the app to the internet or asks for a secret', () => { assert.doesNotMatch(all, /tailscale funnel (?!reset)|HOME_OS_HOST=|ngrok|cloudflared/i); assert.match(all, /Never ask for a secret in this chat/); });
