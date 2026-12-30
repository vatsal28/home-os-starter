'use strict';
/* npm run stop, or npm run stop -- demo. Ends the app that uses this data folder, however it was started, and looks
   whether it is really gone. Ending `npm start` can leave the app itself running. */
const os = require('node:os'), path = require('node:path');
const { dataFolder } = require('../server/dataFolder');
const running = require('../server/running');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const demo = process.argv[2] === 'demo', name = demo ? 'The demo' : 'Home OS';
  if (process.argv[2] && !demo) throw new Error('Usage: npm run stop, or npm run stop -- demo');
  const folder = demo ? { running: path.join(path.resolve(process.env.HOME_OS_DEMO_DATA || path.join(os.homedir(), '.home-os-demo')), 'running.json') } : dataFolder();
  const note = await running.whoIsRunning(folder);
  if (!note) { console.log(`${name} is not running.`); return; }
  process.kill(note.pid);
  for (let i = 0; i < 40 && await running.whoIsRunning(folder); i++) await wait(250);
  if ((await running.whoIsRunning(folder))?.instance === note.instance) throw new Error(`${name} at ${note.url} did not stop.`);
  if (demo) { console.log('The demo has stopped.'); return; }
  // A service that starts it with the computer brings it back after a few seconds.
  for (let i = 0; i < 24; i++) {
    await wait(500); const again = await running.whoIsRunning(folder);
    if (again) { console.log(`Home OS was started again by itself, at ${again.url}, because it starts with the computer. To keep it off, stop it there: skills/set-up-home-os/references/always-on.md`); process.exitCode = 3; return; }
  }
  console.log('Home OS has stopped.');
})().catch(e => { console.error(e.message); process.exit(1); });
