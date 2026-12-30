'use strict';
/* npm run stop. Ends the app that uses this data folder, however it was started, and looks
   whether it is really gone. Ending `npm start` can leave the app itself running. */
const { dataFolder } = require('../server/dataFolder');
const running = require('../server/running');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const folder = dataFolder(), note = await running.whoIsRunning(folder);
  if (!note) { console.log('Home OS is not running.'); return; }
  process.kill(note.pid);
  for (let i = 0; i < 40 && await running.whoIsRunning(folder); i++) await wait(250);
  if ((await running.whoIsRunning(folder))?.instance === note.instance) throw new Error(`Home OS at ${note.url} did not stop.`);
  // A service that starts it with the computer brings it back after a few seconds.
  for (let i = 0; i < 24; i++) {
    await wait(500); const again = await running.whoIsRunning(folder);
    if (again) { console.log(`Home OS was started again by itself, at ${again.url}, because it starts with the computer. To keep it off, stop it there: skills/set-up-home-os/references/always-on.md`); process.exitCode = 3; return; }
  }
  console.log('Home OS has stopped.');
})().catch(e => { console.error(e.message); process.exit(1); });
