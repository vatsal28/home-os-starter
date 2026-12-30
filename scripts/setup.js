'use strict';
/* npm run setup -- home.json. Does what the setup and settings pages do, from a file.
   What the file leaves out stays as it is, so it can also change one thing later. */
const fs = require('node:fs');
const { dataFolder } = require('../server/dataFolder');
const { Settings, check } = require('../server/settings');
const { Calendars } = require('../server/calendar');
const running = require('../server/running');

(async () => {
  const file = process.argv[2];
  if (!file || file.startsWith('-')) { console.log('Usage: npm run setup -- home.json\nhome.example.json shows everything the file can hold. Only "people" and "place" are needed the first time.'); process.exitCode = file ? 0 : 1; return; }
  let input; try { input = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { throw new Error(e.code === 'ENOENT' ? `There is no file ${file}.` : `${file} is not valid JSON.`); }
  const folder = dataFolder(), settings = new Settings(folder.settings), note = await running.whoIsRunning(folder);
  const bad = check(input, settings.value); if (!bad.ok) throw new Error(`Nothing was changed.\n- ${bad.errors.join('\n- ')}`);
  if (note && settings.ready) {
    // The running app holds the settings, so it has to be the one that saves them.
    const now = await (await fetch(`${note.url}/api/settings`)).json();
    const r = await fetch(`${note.url}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: now.settings.version, settings: input }) });
    if (!r.ok) throw new Error(`Nothing was changed. ${(await r.json()).error}`);
    settings.reload();
  } else { const r = settings.save(input, settings.value?.version); if (!r.ok) throw new Error(`Nothing was changed.\n- ${r.errors.join('\n- ')}`); }
  const { people, place, calendars } = settings.value;
  console.log(`Saved for ${people.map(p => p.name).join(' and ')} in ${place.city} (${place.timeZone}).\nData folder: ${folder.dir}`);
  const reader = new Calendars({ settings, log() {} });
  for (const c of input.calendars ? calendars : []) { try { console.log(`Calendar "${c.name}": ${(await reader.read(c.url)).length} events found.`); } catch (e) { console.log(`Calendar "${c.name}" was saved, but it can't be read yet. ${e.code ? e.message : ''}`); } }
  console.log(note ? `Home OS is running at ${note.url}` : 'Start it with: npm start');
})().catch(e => { console.error(e.message); process.exit(1); });
