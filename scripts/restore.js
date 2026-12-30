'use strict';
// npm run restore shows the copies. npm run restore -- 2026-12-03 puts one back. "before" undoes the last restore.
const { dataFolder } = require('../server/dataFolder');
const { restore, list } = require('../server/backup');
const running = require('../server/running');
(async () => {
  const folder = dataFolder(), day = process.argv[2], days = list(folder);
  if (!day) { console.log(days.length ? `Backups in ${folder.backups}:\n${days.join('\n')}\n\nPut one back with: npm run restore -- ${days.at(-1)}` : `There are no backups in ${folder.backups} yet.`); return; }
  const note = await running.whoIsRunning(folder);
  if (note) throw new Error(`Home OS is running at ${note.url}. Stop it first, or it would write over what is put back.`);
  restore(folder, day);
  console.log(`${day === 'before' ? 'What was there before the last restore' : `The backup of ${day}`} is back.\nWhat was there until now is kept. Undo with: npm run restore -- before\nStart Home OS again with: npm start`);
})().catch(e => { console.error(e.message); process.exit(1); });
