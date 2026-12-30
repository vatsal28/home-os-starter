'use strict';
/* One copy a day of everything in the data folder, the last 14 kept, in backups/ in the
   same folder. A copy made by hand has its time in its name and never replaces another one. That helps against mistakes and a damaged file, not against a broken disk:
   for that, copy the data folder somewhere else as well. */
const fs = require('node:fs'), path = require('node:path');
const { ensureDir, own, writeAtomic } = require('./files');
const KEEP = 14, NAME = /^\d{4}-\d{2}-\d{2}(?:-\d{4})?$/, byHand = name => name.length > 10;
// Everything worth keeping. The recipes are copied by the database itself.
const FILES = ['settings.json', 'state.json', 'shopping-ticks.json', 'push.json', 'routine/routine-config.json', 'routine/routine-events.jsonl'];
const RECIPES = 'recipes.sqlite';

const list = folder => fs.existsSync(folder.backups) ? fs.readdirSync(folder.backups).filter(n => NAME.test(n) && fs.existsSync(path.join(folder.backups, n, 'complete'))).sort() : [];

function copyInto(folder, to, recipes) {
  ensureDir(to);
  for (const f of FILES) {
    const from = path.join(folder.dir, ...f.split('/')), out = path.join(to, ...f.split('/'));
    if (!fs.existsSync(from)) continue;
    ensureDir(path.dirname(out)); fs.copyFileSync(from, out); own(out, 0o600);
  }
  const db = path.join(to, RECIPES);
  if (recipes) recipes.copyTo(db); else if (fs.existsSync(folder.recipes)) { fs.copyFileSync(folder.recipes, db); own(db, 0o600); }
}
/* Makes the copy of `day` (2026-12-03, by hand 2026-12-03-1830) unless it is there. It is built under another name and moved
   into place, so a copy that broke off half way is never taken for a whole one. */
function backup(folder, { day, recipes = null, again = false }) {
  const to = path.join(folder.backups, day);
  if (!NAME.test(day)) throw new Error('A backup needs a day like 2026-12-03.');
  if (!again && list(folder).includes(day)) return { day, made: false };
  const tmp = path.join(folder.backups, `making-${process.pid}`);
  // Also what an earlier crash left behind.
  for (const n of fs.readdirSync(folder.backups)) if (n.startsWith('making-')) fs.rmSync(path.join(folder.backups, n), { recursive: true, force: true });
  copyInto(folder, tmp, recipes);
  writeAtomic(path.join(tmp, 'complete'), `${new Date().toISOString()}\n`);
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(tmp, to);
  for (const old of list(folder).filter(n => byHand(n) === byHand(day)).slice(0, -KEEP)) fs.rmSync(path.join(folder.backups, old), { recursive: true, force: true });
  return { day, made: true };
}
/* Puts the copy of `day` back, or 'before' for what was there before the last restore.
   What is there now is kept as before-restore, so a restore can always be undone.
   Home OS must be stopped: scripts/restore.js checks that. */
function restore(folder, day) {
  const before = path.join(folder.backups, 'before-restore'), from = day === 'before' ? before : path.join(folder.backups, day);
  if (day === 'before' ? !fs.existsSync(before) : !list(folder).includes(day)) throw new Error(day === 'before' ? 'Nothing was restored before.' : `There is no backup of ${day}.`);
  const now = path.join(folder.backups, `making-${process.pid}`);
  fs.rmSync(now, { recursive: true, force: true });
  copyInto(folder, now, null);
  for (const f of [...FILES, RECIPES]) {
    const saved = path.join(from, ...f.split('/')), to = path.join(folder.dir, ...f.split('/'));
    if (fs.existsSync(saved)) { ensureDir(path.dirname(to)); writeAtomic(to, fs.readFileSync(saved)); } else fs.rmSync(to, { force: true });
  }
  for (const extra of ['-journal', '-wal', '-shm']) fs.rmSync(folder.recipes + extra, { force: true });
  fs.rmSync(before, { recursive: true, force: true });
  fs.renameSync(now, before);
  return { day, before };
}
module.exports = { backup, restore, list, KEEP };
