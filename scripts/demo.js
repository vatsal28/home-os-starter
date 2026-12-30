'use strict';
/* npm run demo. A made-up family in a folder of its own, made new on every start. It never
   sends a notification, never asks the internet for anything and never opens your data. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createApp } = require('../server/app');
const { defaultDir, inside } = require('../server/dataFolder');
const { madeUp } = require('../server/weatherKeep');
const demo = require('../server/demoHome');
const Household = require('../public/household');
const dir = path.resolve(process.env.HOME_OS_DEMO_DATA || path.join(os.homedir(), '.home-os-demo')), mark = path.join(dir, 'this-is-the-demo');
let port; // its own variable, so that it runs next to a real home on any port

(async () => {
  port = require('./port')('HOME_OS_DEMO_PORT', 4647);
  if (inside(dir, defaultDir()) || inside(defaultDir(), dir)) throw new Error('The demo needs a folder of its own, apart from your data folder.');
  // Only ever throws away a folder that an earlier demo made.
  if (fs.existsSync(dir) && fs.readdirSync(dir).length && !fs.existsSync(mark)) throw new Error(`${dir} has something else in it, so the demo left it alone. Set HOME_OS_DEMO_DATA to another folder.`);
  const running = fs.existsSync(mark) && await require('../server/running').whoIsRunning({ running: path.join(dir, 'running.json') });
  if (running) throw new Error(`The demo is already running at ${running.url}.`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(mark, 'Made by npm run demo. It is deleted and made again on every start.\n');
  Household.configure(demo.SETTINGS);
  const app = createApp({ data: dir, host: process.env.HOME_OS_HOST || '127.0.0.1', port, demo: true, weather: async () => madeUp(), fetchCalendar: async url => demo.calendarText(url), places: async () => { throw new Error('off'); } });
  const saved = app.settings.save(demo.SETTINGS); if (!saved.ok) throw new Error(saved.errors[0]);
  await demo.fill(app);
  const url = await app.start();
  console.log(`The demo is running at ${url}\nEverything in it is made up. Stop it with Ctrl+C.`);
  const stop = () => app.stop().then(() => process.exit(0), () => process.exit(1));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch(e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set HOME_OS_DEMO_PORT to another number.` : e.message); process.exit(1); });
