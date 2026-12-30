/* Updates are never forced. A page with typed text, an open window or an unfinished save is
   left alone, and a small bar offers the update. The kitchen screen is the one exception:
   it updates itself, but only after 10 quiet minutes with nothing open or unsaved.
   The release is a fingerprint the server makes of the app's files and settings. */
(() => {
  'use strict';
  const release = document.currentScript.dataset.homeRelease;
  let registration, checking = false, offered = '', banner;
  const nativeFetch = window.fetch.bind(window);
  let writes = 0;
  // Covers both planner and routine writes without coupling their data stores.
  window.fetch = async function(input, init) {
    const method = String(init?.method || input?.method || 'GET').toUpperCase();
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (write) writes++;
    try { return await nativeFetch(input, init); } finally { if (write) writes--; }
  };
  function hasOpenWork() {
    let uncertain = false;
    try { uncertain = !!sessionStorage.getItem('routine-pending'); } catch { uncertain = true; }
    return writes > 0 || uncertain || !!document.querySelector('dialog[open]');
  }
  // Typed text anywhere visible counts as a draft and blocks the kiosk update.
  // So does a draft kept by the closed Add menu (addMenu.js).
  function hasDraft() {
    if (window.HomeAddMenu?.hasDraft?.()) return true;
    return [...document.querySelectorAll('input:not([type]),input[type=text],input[type=search],input[type=number],textarea')]
      .some(el => !el.readOnly && !el.disabled && String(el.value || '').trim() && el.getClientRects().length);
  }
  // hasWrites: writes in flight only (quiet.js checks dialogs and pending itself).
  window.HomeUpdate = { hasOpenWork, hasDraft, hasWrites: () => writes > 0, release };
  function isKiosk() { try { return localStorage.getItem('home-kiosk') === '1'; } catch { return false; } }
  const KIOSK_IDLE_MS = 10 * 60 * 1000;
  let kioskTimer = null;
  function targetFor(version) {
    // A new address, so an old stored page can't answer.
    const target = new URL(location.href);
    target.searchParams.set('release', version);
    return target;
  }
  function kioskAutoUpdate() {
    if (kioskTimer || !isKiosk()) return;
    kioskTimer = setInterval(() => {
      const idleMs = window.HomeIdle?.idleMs?.() ?? 0;
      if (!offered || idleMs < KIOSK_IDLE_MS || hasOpenWork() || hasDraft()) return;
      clearInterval(kioskTimer);
      location.replace(targetFor(offered));
    }, 30000);
  }
  function offer(version) {
    offered = version;
    kioskAutoUpdate();
    if (banner) return;
    banner = document.createElement('aside');
    banner.id = 'home-update-notice';
    banner.setAttribute('role', 'status');
    banner.style.cssText = 'position:fixed;top:8px;left:12px;right:12px;z-index:9999;padding:12px 16px;border-radius:14px;background:#1b1d3a;color:#fff;border:1px solid #7b80a9;box-shadow:0 3px 16px #0003;display:flex;flex-wrap:wrap;align-items:center;gap:10px;font:14px system-ui';
    const text = document.createElement('span');
    text.textContent = 'Home OS update ready. Finish and save your changes, then update.';
    const button = document.createElement('button');
    button.textContent = 'Update Home OS';
    button.style.cssText = 'min-height:44px;padding:8px 14px;border-radius:10px;border:0;background:white;color:#1b1d3a;font:600 14px system-ui;cursor:pointer';
    button.onclick = () => {
      if (hasOpenWork()) {
        text.textContent = 'Finish or cancel the open form, and resolve any saving check-in before updating.';
        return;
      }
      if (!window.confirm('Update Home OS now? Any unsaved edits on this page will be lost. Cancel to finish them first.')) return;
      location.replace(targetFor(offered));
    };
    banner.append(text, button);
    document.body.append(banner);
  }
  async function check() {
    if (checking || document.visibilityState !== 'visible') return;
    checking = true;
    try {
      // Asked from the server itself, so a page that is already open hears about it too.
      const r = await nativeFetch('/sw.js?release-check=' + Date.now(), {cache: 'no-store'});
      if (r.ok && !r.redirected) {
        const match = (await r.text()).match(/const CACHE = ['"]([^'"]+)['"]/);
        if (match && match[1] !== release) offer(match[1]);
      }
      await registration?.update();
    } catch { /* No signal: keep the page and its drafts. */ }
    finally { checking = false; }
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', check);
    navigator.serviceWorker.register('/sw.js?v=' + release, {updateViaCache: 'none'})
      .then(r => { registration = r; check(); }).catch(() => {});
  }
  window.addEventListener('online', check);
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 60000);
  check();
})();
