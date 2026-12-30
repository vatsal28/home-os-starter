'use strict';
/* The files of the public folder, and nothing else. Three of them are filled in here:
   - index.html and settings.html get the home's settings and the people's colours
   - sw.js gets the list of files to keep for when there is no signal
   All get the release: a fingerprint of the public files and the settings. Change either,
   restart, and every open page offers the update by itself. There is no number to raise. */
const fs = require('node:fs'), path = require('node:path');
const { createHash } = require('node:crypto');
const Household = require('../public/household');
const { PUBLIC, inside } = require('./dataFolder');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const FILLED = ['/index.html', '/settings.html', '/sw.js', '/manifest.webmanifest'];
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  // Nothing is loaded from anywhere else, so no other site learns that this home exists.
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

function walk(dir, at = '') { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), `${at}/${e.name}`) : e.isFile() && !e.name.startsWith('.') ? [`${at}/${e.name}`] : []).sort(); }
// Safe inside a script tag, whatever someone called themselves.
const inScript = v => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

function createPages({ shared }) {
  const files = walk(PUBLIC), prints = createHash('sha256');
  for (const f of files) prints.update(f).update(fs.readFileSync(path.join(PUBLIC, f)));
  const code = prints.digest('hex');
  const release = () => `home-os-${createHash('sha256').update(code).update(JSON.stringify(shared())).digest('hex').slice(0, 12)}`;
  // The photos of the quiet screen are big and only the kitchen screen shows them.
  const shell = () => ['/', ...files.filter(f => /\.(js|css|woff2|png|svg|ico|webmanifest)$/.test(f) && f !== '/sw.js' && !f.startsWith('/settings'))];
  function fill(name) {
    const text = fs.readFileSync(path.join(PUBLIC, name), 'utf8'), settings = shared();
    return text.replaceAll('__RELEASE__', release())
      .replace('/*__SETTINGS__*/', () => `window.HOME_SETTINGS=${inScript(settings)};`)
      .replace('/*__PEOPLE__*/', () => Household.css())
      .replace("['__SHELL__']", () => JSON.stringify(shell(), null, 2));
  }
  function send(req, res, name) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS); res.end(); return; }
    let file; try { file = decodeURIComponent(name); } catch { file = ''; }
    const full = path.join(PUBLIC, file);
    if (!files.includes(file) || !inside(full, PUBLIC)) { res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const body = FILLED.includes(file) ? Buffer.from(fill(file)) : fs.readFileSync(full);
    const lasting = /\.(woff2|jpg)$/.test(file) ? 'public, max-age=604800' : 'no-cache';
    res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': FILLED.includes(file) ? 'no-store' : lasting });
    res.end(req.method === 'HEAD' ? undefined : body);
  }
  return { send, release, files };
}
module.exports = { createPages };
