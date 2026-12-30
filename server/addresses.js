'use strict';
/* Which network addresses are what. Used twice: to refuse to start where strangers could
   reach the app, and to refuse calendar links that point back into the home network. */
const net = require('node:net');

function list(...ranges) {
  const b = new net.BlockList();
  for (const r of ranges) { const [ip, bits] = r.split('/'); b.addSubnet(ip, Number(bits), net.isIPv6(ip) ? 'ipv6' : 'ipv4'); }
  return b;
}
const LOOPBACK = list('127.0.0.0/8', '::1/128');
// Home networks, and 100.64.0.0/10 which Tailscale uses.
const PRIVATE = list('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', 'fc00::/7');
const NOT_PUBLIC = list(
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24',
  '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20');
const GLOBAL_V6 = list('2000::/3');
const NAT64 = list('64:ff9b::/96');

// The IPv4 address inside ::ffff:1.2.3.4 or 64:ff9b::102:304, or ''.
function embedded(ip) {
  const mapped = /^::ffff:/i.test(expand(ip)), nat = NAT64.check(ip, 'ipv6');
  if (!mapped && !nat) return '';
  const full = expand(ip).split(':'), [x, y] = full.slice(-2).map(h => parseInt(h, 16));
  return [x >> 8, x & 255, y >> 8, y & 255].join('.');
}
// Every spelling of an IPv6 address as eight groups, mapped ones as ::ffff:....
function expand(ip) {
  let s = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  if (/^::ffff:/.test(s)) return s;
  const [head, tail] = s.split('::');
  if (tail === undefined) return s;
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  return [...h, ...Array(8 - h.length - t.length).fill('0'), ...t].join(':');
}
const bare = ip => String(ip || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '');

function isPublic(address) {
  const ip = bare(address), family = net.isIP(ip);
  if (family === 4) return !NOT_PUBLIC.check(ip, 'ipv4');
  if (family !== 6) return false;
  const v4 = embedded(ip);
  if (v4) return isPublic(v4);
  return GLOBAL_V6.check(ip, 'ipv6') && !NOT_PUBLIC.check(ip, 'ipv6');
}
// 'loopback' and 'private' are fine to listen on. 'every' and 'public' never are.
function kind(address) {
  if (String(address).toLowerCase() === 'localhost') return 'loopback';
  const ip = bare(address), family = net.isIP(ip);
  if (!family) return 'unknown';
  if (/^(0\.0\.0\.0|::|0:0:0:0:0:0:0:0)$/.test(ip)) return 'every';
  if (family === 6) { const v4 = embedded(ip); if (v4) return kind(v4); }
  const type = family === 6 ? 'ipv6' : 'ipv4';
  return LOOPBACK.check(ip, type) ? 'loopback' : PRIVATE.check(ip, type) ? 'private' : 'public';
}
module.exports = { isPublic, kind };
