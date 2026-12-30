/* Keeps the app on the phone, so it opens without a signal, and shows notifications.
   The server fills in the release and the list of files (server/pages.js), so a new file or
   a change needs nothing here. What is saved in the home is never kept by this file: the
   lists for "no signal" are in lastLists.js. */
const CACHE = '__RELEASE__';
const SHELL = ['__SHELL__'];

// Everything but the page and the big assets is asked for with its release in the address,
// so an open page never gets a file of another release.
const named = (path) => path === '/' || path.startsWith('/assets/') ? path : `${path}?v=${CACHE}`;
const isNavigation = (request) => request.mode === 'navigate';
const isApi = (url) => url.pathname.startsWith('/api/');
const isAsset = (url) => url.origin === self.location.origin && url.pathname !== '/' && (SHELL.includes(url.pathname) || url.pathname.startsWith('/assets/'));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map(path => new Request(named(path), { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('home-os-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

// A weak signal can leave a request hanging for ever, which is worse than none.
const PAGE_MS = 3000;
const isPage = (url) => url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html');
const storedPage = () => caches.open(CACHE).then((cache) => cache.match('/')).then((page) => page || caches.match('/'));
const after = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value));

// The network first, so a new release or a sign-in page is seen. The stored page when it
// fails, when Home OS behind it is down, or when it takes too long.
async function openPage(request, url) {
  const ours = isPage(url), live = fetch(request).then((r) => ours && r.status >= 500 ? null : r, () => null);
  // Signing in needs the real answer, however slow.
  const first = ours && !url.searchParams.has('signin') ? await Promise.race([live, after(PAGE_MS, null)]) : await live;
  return first || await storedPage() || await live || Response.error();
}

// The supplement reminder. The server sends it only while the supplement isn't ticked.
// Something is always shown: Safari takes the permission away otherwise.
self.addEventListener('push', (event) => {
  let m = {}; try { m = event.data.json(); } catch { /* shown as plain below */ }
  event.waitUntil(self.registration.showNotification(m.title || 'Home OS', { body: m.body || '', tag: m.tag || 'home-os', renotify: true, icon: `/icons/icon-192.png?v=${CACHE}`, badge: `/icons/badge-96.png?v=${CACHE}` }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    const page = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (!page) return self.clients.openWindow('/?tab=today');
    page.postMessage({ type: 'home-show-today' }); return page.focus();
  }));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || isApi(url) || url.pathname === '/sw.js') return;
  if (isNavigation(event.request)) {
    event.respondWith(openPage(event.request, url));
    return;
  }
  if (isAsset(url)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request)).then((cached) => cached || fetch(event.request).then((response) => {
      if (response.ok && !response.redirected) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    })));
  }
});
