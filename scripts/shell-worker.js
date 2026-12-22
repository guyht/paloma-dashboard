// The build supplies a revision and the complete set of public shell files.
const root = self.registration.scope;
const prefix = 'paloma-shell:' + root + ':';
const name = prefix + SHELL_REVISION;
const files = SHELL_FILES.map((path) => new URL(path, root).href);
const assets = new Set(files);
const index = new URL('index.html', root).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(name)
      .then((cache) =>
        cache.addAll(files.map((url) => new Request(url, { cache: 'reload' }))),
      ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  if (
    request.mode === 'navigate' &&
    (url.href === root || url.href === index)
  ) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(name);
        return (await cache.match(index)) || Response.error();
      }),
    );
  } else if (assets.has(request.url)) {
    event.respondWith(
      caches.open(name).then(
        async (cache) =>
          // These allowlisted build files have identical bytes for every client.
          (await cache.match(request, { ignoreVary: true })) || fetch(request),
      ),
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  if (!event.notification.tag.startsWith('paloma-anchor-watch:')) return;
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const helm = windows.find((window) => window.url === root || window.url === index);
    if (helm) await helm.focus();
    else await self.clients.openWindow(root);
  })());
});
