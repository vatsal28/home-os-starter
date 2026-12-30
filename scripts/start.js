'use strict';
// npm start. HOME_OS_DATA, HOME_OS_HOST and HOME_OS_PORT (or --port 4650) change where the data is and where it listens.
const { createApp } = require('../server/app');
let port;

(async () => {
  port = require('./port')('HOME_OS_PORT', 4646);
  const app = createApp({ host: process.env.HOME_OS_HOST || '127.0.0.1', port });
  const url = await app.start();
  console.log(app.settings.ready ? `Home OS is running at ${url}` : `Home OS is running. Set it up at ${url}/setup`);
  console.log(`Data folder: ${app.folder.dir}`);
  const stop = () => app.stop().then(() => process.exit(0), () => process.exit(1));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch(e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Stop the other program, or set HOME_OS_PORT to another number.` : e.message);
  process.exit(1);
});
