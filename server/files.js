'use strict';
// Files in the data folder: private to this user, and never half written.
const fs = require('node:fs'), path = require('node:path');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  own(dir, 0o700);
  return dir;
}
// Windows has no such modes and ignores this. Some shared disks refuse it.
function own(file, mode) { try { fs.chmodSync(file, mode); } catch { /* not supported here */ } }

// Written beside the old file and then moved over it, so a crash leaves one or the other.
function writeAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  own(tmp, 0o600);
  fs.renameSync(tmp, file);
  // Makes the move itself survive a power cut. Windows can't open a folder like this.
  try { const dir = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); } } catch { /* not supported here */ }
}
const writeJson = (file, value) => writeAtomic(file, JSON.stringify(value, null, 2) + '\n');
function readJson(file) {
  const text = fs.readFileSync(file, 'utf8');
  // The built-in message quotes the file, and what is in it is private.
  try { return JSON.parse(text); } catch { throw new Error(`${path.basename(file)} is damaged and was left alone. Restore a backup.`); }
}

module.exports = { ensureDir, own, writeAtomic, writeJson, readJson };
