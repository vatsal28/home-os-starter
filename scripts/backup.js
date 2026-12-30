'use strict';
// npm run backup. Makes a copy now, next to the daily one. Fine while the app runs.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { dataFolder } = require('../server/dataFolder');
const { Settings } = require('../server/settings');
const { backup, KEEP } = require('../server/backup');
const Board = require('../public/boardRules');
try {
  const folder = dataFolder(), settings = new Settings(folder.settings);
  if (!settings.ready) throw new Error('There is nothing to back up yet. Set up the home first.');
  const db = fs.existsSync(folder.recipes) ? new DatabaseSync(folder.recipes, { readOnly: true }) : null;
  const now = new Date(), { hour, minute } = Board.homeParts(now), name = `${Board.homeDay(now)}-${String(hour).padStart(2, '0')}${String(minute).padStart(2, '0')}`;
  const { day } = backup(folder, { day: name, again: true, recipes: db && { copyTo: file => { db.prepare('VACUUM INTO ?').run(file); fs.chmodSync(file, 0o600); } } });
  db?.close();
  console.log(`Backup of ${day} made in ${folder.backups}\nPut it back with: npm run restore -- ${day}\nThe last ${KEEP} made by hand are kept, and the last ${KEEP} daily ones.`);
} catch (e) { console.error(e.message); process.exit(1); }
