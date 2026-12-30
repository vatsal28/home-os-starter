'use strict';
// npm run backup. Makes today's copy now, also when there is one already. Fine while the app runs.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { dataFolder } = require('../server/dataFolder');
const { Settings } = require('../server/settings');
const { backup, list, KEEP } = require('../server/backup');
const Board = require('../public/boardRules');
try {
  const folder = dataFolder(), settings = new Settings(folder.settings);
  if (!settings.ready) throw new Error('There is nothing to back up yet. Set up the home first.');
  const db = fs.existsSync(folder.recipes) ? new DatabaseSync(folder.recipes, { readOnly: true }) : null;
  const { day } = backup(folder, { day: Board.homeDay(new Date()), again: true, recipes: db && { copyTo: file => { db.prepare('VACUUM INTO ?').run(file); fs.chmodSync(file, 0o600); } } });
  db?.close();
  console.log(`Backup of ${day} made in ${folder.backups}\n${list(folder).length} of at most ${KEEP} are kept.`);
} catch (e) { console.error(e.message); process.exit(1); }
