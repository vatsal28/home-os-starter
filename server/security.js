'use strict';
/* Home OS has no login. What keeps strangers out is where it listens and who it answers:
   - it only starts on this computer (127.0.0.1) or on an address of the home network or
     Tailscale, never on a public address or on "all addresses"
   - it only answers to names it knows, so a website can't reach it through a trick with
     its own domain name (DNS rebinding)
   - other websites can't read from it or write to it from someone's browser */
const { kind } = require('./addresses');

function checkListen(host) {
  const k = kind(host);
  if (k === 'loopback' || k === 'private') return;
  const why = k === 'every' ? `${host} means every network this computer is on, which can include the internet.`
    : k === 'public' ? `${host} can be reached from the internet.` : `"${host}" is not an address. Use a number such as 127.0.0.1 or 10.0.0.20.`;
  throw Object.assign(new Error(`Home OS did not start. ${why}\nIt has no login, so anyone who can reach it can read and change everything.\nLeave HOME_OS_HOST out to use this computer only (127.0.0.1), and use Tailscale Serve to reach it from a phone.`), { code: 'PUBLIC_ADDRESS' });
}
const hostOf = (host, port) => `${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port}`;

// `settings` is read on every request, so a new address in Settings works at once.
function createGate({ host, port, settings }) {
  const local = () => new Set([`127.0.0.1:${port()}`, `localhost:${port()}`, `[::1]:${port()}`, hostOf(host, port())]);
  const allowed = () => settings.ready ? settings.value.network.allowed : [];
  return function gate(req) {
    // Set by Tailscale Funnel, which puts a page on the open internet.
    if (req.headers['tailscale-funnel-request']) return 'Home OS has no login, so it does not answer on the open internet. Turn off Tailscale Funnel and use Tailscale Serve.';
    const name = String(req.headers.host || '').toLowerCase(), hosts = local(), origins = allowed();
    if (!hosts.has(name) && !origins.some(o => new URL(o).host === name)) return 'This address is not in the settings of Home OS. Add it under Settings, Addresses.';
    if (!req.url.startsWith('/api/')) return '';
    if (req.headers['sec-fetch-site'] === 'cross-site' || req.headers['sec-fetch-site'] === 'same-site') return 'Another website can not use Home OS.';
    const origin = req.headers.origin;
    if (origin && !origins.includes(origin) && ![...hosts].some(h => origin === `http://${h}`)) return 'Another website can not use Home OS.';
    return '';
  };
}
module.exports = { checkListen, createGate };
