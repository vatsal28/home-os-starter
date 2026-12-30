'use strict';
// Reading a calendar link: only public addresses, also after a redirect and a name lookup.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
require('./home');
const { fetchCalendar } = require('../server/calendar/fetch');
const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', PUBLIC = [{ address: '93.184.216.34', family: 4 }];

/* A real local server behind made-up public names. `resolve` answers like DNS, and `request`
   leads to the local server, but first checks where the app was about to connect. */
async function web(t, handler, names = {}) {
  const s = http.createServer(handler); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); });
  const looked = [], went = [];
  const resolve = async host => { looked.push(host); const a = names[host] === undefined ? PUBLIC : typeof names[host] === 'function' ? names[host]() : names[host]; if (!a) throw new Error('ENOTFOUND'); return a; };
  const request = (url, options, cb) => { options.lookup(url.hostname, {}, (e, address) => went.push(address)); const { agent: _a, lookup: _l, ...rest } = options; return http.request({ ...rest, host: '127.0.0.1', port: s.address().port, path: url.pathname + url.search, headers: { ...options.headers, Host: url.host } }, cb); };
  return { looked, went, get: (link, extra) => fetchCalendar(link, { resolve, request, ...extra }) };
}
const code = c => e => { assert.equal(e.code, c, e.message); assert.doesNotMatch(e.message, /example\.test|secret/, 'the reason names no address'); return true; };

test('a calendar is read, and the connection goes to the address that was checked', async t => {
  let seen; const w = await web(t, (q, s) => { seen = q; s.end(ICS); });
  assert.equal(await w.get('https://cal.example.test/secret.ics?x=1'), ICS); assert.deepEqual(w.went, ['93.184.216.34']); assert.equal(seen.url, '/secret.ics?x=1'); assert.equal(seen.headers.host, 'cal.example.test'); assert.equal(seen.headers.cookie, undefined);
});
test('private, loopback and link-local addresses are refused before anything is asked', async t => {
  let asked = 0; const w = await web(t, (q, s) => { asked++; s.end(ICS); }, { 'inside.example.test': [{ address: '10.0.0.7', family: 4 }], 'meta.example.test': [{ address: '169.254.169.254', family: 4 }], 'six.example.test': [{ address: '::1', family: 6 }], 'mapped.example.test': [{ address: '::ffff:10.0.0.1', family: 6 }], 'both.example.test': [...PUBLIC, { address: '127.0.0.1', family: 4 }] });
  for (const host of ['127.0.0.1', '10.0.0.8', '[::1]', '[fd00::1]', '[::ffff:10.0.0.7]', '2130706433', '0x7f.1', '0177.0.0.1', '169.254.169.254', 'localhost', 'printer.local', 'router.lan', 'x.internal', 'inside.example.test', 'meta.example.test', 'six.example.test', 'mapped.example.test', 'both.example.test']) await assert.rejects(w.get(`https://${host}/a.ics`), code('refused'), host);
  assert.equal(asked, 0);
});
test('a redirect is checked like the first address', async t => {
  const to = {}; const w = await web(t, (q, s) => { const next = to[q.headers.host + q.url]; if (next) { s.writeHead(302, { Location: next }); s.end(); } else s.end(ICS); }, { 'inside.example.test': [{ address: '10.1.1.1', family: 4 }] });
  to['cal.example.test/a'] = 'https://other.example.test/b'; assert.equal(await w.get('https://cal.example.test/a'), ICS); assert.deepEqual(w.looked, ['cal.example.test', 'other.example.test']);
  to['cal.example.test/rel'] = '/b'; assert.equal(await w.get('https://cal.example.test/rel'), ICS);
  for (const bad of ['http://other.example.test/b', 'https://127.0.0.1/b', 'https://inside.example.test/b', 'https://other.example.test:8443/b', 'file:///etc/passwd']) { to['cal.example.test/a'] = bad; await assert.rejects(w.get('https://cal.example.test/a'), code('refused'), bad); }
  to['cal.example.test/a'] = 'https://cal.example.test/a'; await assert.rejects(w.get('https://cal.example.test/a'), code('redirects'));
});
test('a name that changes its answer can not lead inside', async t => {
  let n = 0; const w = await web(t, (q, s) => s.end(ICS), { 'twice.example.test': () => (n++ ? [{ address: '127.0.0.1', family: 4 }] : PUBLIC) });
  await w.get('https://twice.example.test/a'); assert.equal(n, 1, 'asked once'); assert.deepEqual(w.went, ['93.184.216.34']);
  await assert.rejects(w.get('https://twice.example.test/a'), code('refused'));
});
test('too big and too slow both stop', async t => {
  const w = await web(t, (q, s) => { if (q.url === '/big') { s.write(ICS); const more = setInterval(() => s.write('X'.repeat(4096)), 1); s.on('close', () => clearInterval(more)); } else if (q.url === '/said') { s.writeHead(200, { 'Content-Length': 99999 }); s.write(ICS); } else if (q.url === '/drip') { const more = setInterval(() => s.write('B'), 20); s.on('close', () => clearInterval(more)); } });
  await assert.rejects(w.get('https://cal.example.test/big', { maxBytes: 50000 }), code('too-big')); await assert.rejects(w.get('https://cal.example.test/said', { maxBytes: 50000 }), code('too-big'));
  await assert.rejects(w.get('https://cal.example.test/silent', { maxMs: 200 }), code('slow')); await assert.rejects(w.get('https://cal.example.test/drip', { maxMs: 250 }), code('slow'), 'a drip is not an answer');
});
test('what is not a calendar is said in words', async t => {
  const w = await web(t, (q, s) => { const n = Number(q.url.slice(1)); if (n) { s.writeHead(n); s.end('secret'); } else s.end('<html>Sign in</html>'); }, { 'gone.example.test': null });
  await assert.rejects(w.get('https://cal.example.test/page'), code('not-ical')); await assert.rejects(w.get('https://cal.example.test/404'), code('gone')); await assert.rejects(w.get('https://cal.example.test/403'), code('gone')); await assert.rejects(w.get('https://cal.example.test/500'), code('status')); await assert.rejects(w.get('https://gone.example.test/a'), code('unknown-host')); await assert.rejects(w.get('http://cal.example.test/a'), code('refused'));
});
test('a zipped answer is read, as Apple sends it unasked; one that unzips too big or is damaged is refused', async t => {
  const zlib = require('node:zlib'), bomb = zlib.gzipSync(Buffer.alloc(5e6, 'a')); assert.ok(bomb.length < 50000);
  const answers = { '/gzip': ['gzip', zlib.gzipSync(ICS)], '/GZIP': ['GZIP', zlib.gzipSync(ICS)], '/deflate': ['deflate', zlib.deflateSync(ICS)], '/br': ['br', zlib.brotliCompressSync(ICS)], '/plain': ['identity', Buffer.from(ICS)], '/bomb': ['gzip', bomb], '/cut': ['gzip', zlib.gzipSync(ICS).subarray(0, 20)], '/odd': ['zstd', Buffer.from(ICS)] };
  const w = await web(t, (q, s) => { const [how, bytes] = answers[q.url]; s.writeHead(200, { 'Content-Encoding': how }); s.end(bytes); });
  for (const p of ['gzip', 'GZIP', 'deflate', 'br', 'plain']) assert.equal(await w.get(`https://cal.example.test/${p}`), ICS, p);
  await assert.rejects(w.get('https://cal.example.test/bomb', { maxBytes: 50000 }), code('too-big')); for (const p of ['cut', 'odd']) await assert.rejects(w.get(`https://cal.example.test/${p}`), code('broken'), p);
});
