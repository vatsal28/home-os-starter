'use strict';
// Web Push without a library: the message is encrypted for one phone (RFC 8291,
// aes128gcm) and signed with this home's own key (RFC 8292, VAPID). Google's and Apple's
// push services carry it but can't read it. Pure apart from send().
const crypto = require('node:crypto');
const b64 = b => Buffer.from(b).toString('base64url');
const unb64 = s => Buffer.from(String(s), 'base64url');
const RECORD = 4096, MAX_TEXT = 3000;
// Only the browsers' own push services. A page can't make this server call anything else.
const HOSTS = /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/;

function allowed(endpoint) {
  try { const u = new URL(endpoint); return String(endpoint).length <= 1000 && u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname); } catch { return false; }
}
function newKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), j = publicKey.export({ format: 'jwk' });
  return { publicKey: b64(Buffer.concat([Buffer.from([4]), unb64(j.x), unb64(j.y)])), privateKey: privateKey.export({ format: 'jwk' }) };
}
const hkdf = (salt, key, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, n));

// `fixed` ({ salt, privateKey }) is for the RFC's own example in the tests.
function encrypt(text, keys, fixed = {}) {
  const theirs = unb64(keys.p256dh), auth = unb64(keys.auth), plain = Buffer.from(text, 'utf8');
  if (theirs.length !== 65 || theirs[0] !== 4 || auth.length !== 16) throw new Error('Bad subscription keys');
  if (plain.length > MAX_TEXT) throw new Error('Message too long');
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(fixed.privateKey); else ecdh.generateKeys();
  const ours = ecdh.getPublicKey(), salt = fixed.salt || crypto.randomBytes(16);
  const ikm = hkdf(auth, ecdh.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const cipher = crypto.createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(RECORD, 16); head[20] = ours.length;
  return Buffer.concat([head, ours, cipher.update(Buffer.concat([plain, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
}
function authorization(endpoint, vapid, subject, now = Date.now()) {
  const part = o => b64(JSON.stringify(o)), body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = crypto.sign('sha256', Buffer.from(body), { key: crypto.createPrivateKey({ key: vapid.privateKey, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${b64(sig)}, k=${vapid.publicKey}`;
}
// Why a message didn't go, once for each reason, never which phone.
let lastWhy = '';
const why = text => { if (text !== lastWhy) console.error(lastWhy = text); };
// 'sent', 'gone' (that phone no longer wants them) or 'failed' (worth another try).
async function send(sub, message, { vapid, subject, ttl = 3600, topic, fetch: get = fetch, now } = {}) {
  if (!allowed(sub.endpoint)) return 'gone';
  try {
    const r = await get(sub.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), body: encrypt(JSON.stringify(message), sub.keys),
      headers: { Authorization: authorization(sub.endpoint, vapid, subject, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high', ...(topic ? { Topic: topic } : {}) } });
    if (r.status >= 200 && r.status < 300) return 'sent';
    if (r.status === 404 || r.status === 410) return 'gone';
    why(`Reminder refused by ${new URL(sub.endpoint).hostname}: ${r.status}`); return 'failed';
  } catch (e) { why(`Reminder not sent to ${new URL(sub.endpoint).hostname}: ${e.message}`); return 'failed'; }
}
module.exports = { allowed, newKeys, encrypt, send, unb64, b64 };
