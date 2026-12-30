'use strict';
/* Two copies of the app on one data folder would overwrite each other. The first one
   leaves a note in the folder. The second one, and a restore, look at it and ask that
   address whether the app is really there: after a power cut the note can be old. */
const fs = require('node:fs');
const { writeJson, readJson } = require('./files');

async function whoIsRunning(folder) {
  let note; try { note = readJson(folder.running); } catch { return null; }
  if (note.pid === process.pid) return null;
  try { process.kill(note.pid, 0); } catch (e) { if (e.code !== 'EPERM') return null; }
  try {
    const r = await fetch(`${note.url}/api/health`, { signal: AbortSignal.timeout(3000) });
    return (await r.json()).instance === note.instance ? note : null;
  } catch { return null; }
}
const say = (folder, note) => writeJson(folder.running, { pid: process.pid, ...note });
function clear(folder, instance) { try { if (readJson(folder.running).instance === instance) fs.rmSync(folder.running, { force: true }); } catch { /* already gone */ } }
module.exports = { whoIsRunning, say, clear };
