'use strict';
/* Reads one calendar link. The link is a secret and it comes from a person, so:
   - https only, on the usual port, with no name or password in it
   - the name is looked up here, every address it gives must be a public one, and the
     connection goes to exactly that address, so a second lookup can't change the answer
   - each redirect is checked again in the same way, three at most
   - the size and the time have a limit
   Errors say what went wrong in words that never contain the link. */
const https = require('node:https'), dns = require('node:dns'), net = require('node:net'), zlib = require('node:zlib');
const { isPublic } = require('../addresses');
const { calendarUrl } = require('../settings');

const MAX_BYTES = 10 * 1024 * 1024, MAX_MS = 20000, MAX_REDIRECTS = 3;
const problem = (code, message) => Object.assign(new Error(message), { code });
const REFUSED = () => problem('refused', 'That link points to a private address, so it was not opened.');

// Apple zips a calendar even when it is asked not to. The limit counts for what comes out
// too: a small file can unzip into an enormous one.
const UNZIP = { gzip: zlib.gunzip, 'x-gzip': zlib.gunzip, deflate: zlib.inflate, br: zlib.brotliDecompress };
function unpack(bytes, encoding, maxBytes) {
  const how = String(encoding || 'identity').trim().toLowerCase();
  if (how === 'identity' || !bytes.length) return Promise.resolve(bytes);
  if (!Object.hasOwn(UNZIP, how)) return Promise.reject(problem('broken', 'The calendar came in a form Home OS can’t read.'));
  return new Promise((done, no) => UNZIP[how](bytes, { maxOutputLength: maxBytes }, (e, out) => {
    if (e) no(e.code === 'ERR_BUFFER_TOO_LARGE' ? problem('too-big', 'The calendar is too big to read.') : problem('broken', 'The calendar came in damaged. Try again.')); else done(out);
  }));
}

const lookupAll = host => dns.promises.lookup(host, { all: true, verbatim: true });

async function publicAddress(host, resolve) {
  const name = host.replace(/^\[|\]$/g, '');
  if (net.isIP(name)) { if (!isPublic(name)) throw REFUSED(); return { address: name, family: net.isIP(name) }; }
  if (/(^|\.)(localhost|local|internal|home\.arpa|lan)$/i.test(name.replace(/\.$/, ''))) throw REFUSED();
  let found; try { found = await resolve(name); } catch { throw problem('unknown-host', 'The address in the link was not found.'); }
  if (!found.length) throw problem('unknown-host', 'The address in the link was not found.');
  if (!found.every(a => isPublic(a.address))) throw REFUSED();
  return found[0];
}

function ask(url, to, { request, left, maxBytes }) {
  return new Promise((done, no) => {
    const stop = e => { clearTimeout(timer); no(e); req.destroy(); };
    const req = request(url, {
      method: 'GET', agent: new https.Agent({ keepAlive: false }),
      headers: { 'User-Agent': 'Home OS starter', Accept: 'text/calendar, text/plain;q=0.5', 'Accept-Encoding': 'identity' },
      // The address that was checked, whatever the name says a moment later.
      lookup: (host, options, cb) => options && options.all ? cb(null, [to]) : cb(null, to.address, to.family),
    }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) { clearTimeout(timer); res.resume(); req.destroy(); done({ location: res.headers.location || '' }); return; }
      if (res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 404 || res.statusCode === 410) { stop(problem('gone', 'The calendar service refused the link. Make a new link and paste it again.')); return; }
      if (res.statusCode !== 200) { stop(problem('status', `The calendar service answered with an error (${res.statusCode}).`)); return; }
      if (Number(res.headers['content-length']) > maxBytes) { stop(problem('too-big', 'The calendar is too big to read.')); return; }
      const parts = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > maxBytes) { stop(problem('too-big', 'The calendar is too big to read.')); return; } parts.push(c); });
      res.on('end', () => { clearTimeout(timer); unpack(Buffer.concat(parts), res.headers['content-encoding'], maxBytes).then(b => done({ text: b.toString('utf8') }), no); });
      res.on('error', () => stop(problem('broken', 'The connection to the calendar broke off.')));
    });
    const timer = setTimeout(() => stop(problem('slow', 'The calendar took too long to answer.')), Math.max(1, left()));
    req.on('error', () => { clearTimeout(timer); no(problem('broken', 'The calendar could not be reached.')); });
    req.end();
  });
}

async function fetchCalendar(link, { resolve = lookupAll, request = https.request, maxBytes = MAX_BYTES, maxMs = MAX_MS } = {}) {
  const until = Date.now() + maxMs, left = () => until - Date.now();
  let url = calendarUrl(link);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!url) throw problem('refused', 'The link must start with https://.');
    const to = await publicAddress(new URL(url).hostname, resolve);
    if (left() <= 0) throw problem('slow', 'The calendar took too long to answer.');
    const r = await ask(new URL(url), to, { request, left, maxBytes });
    if (r.text !== undefined) {
      if (!/^\ufeff?\s*BEGIN:VCALENDAR/i.test(r.text)) throw problem('not-ical', 'That link does not lead to a calendar in iCal format.');
      return r.text;
    }
    let next = ''; try { next = new URL(r.location, url).toString(); } catch { /* stays empty */ }
    url = calendarUrl(next);
  }
  throw problem('redirects', 'The link sends the app around too many times.');
}
module.exports = { fetchCalendar };
