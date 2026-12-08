/* Paloma Dashboard — offline app shell.
 * Network-first with a short timeout, falling back to cache: deploys are
 * picked up immediately whenever the server is reachable, and the app still
 * opens (with localStorage-cached data) when it isn't — no internet, no boat
 * wifi, or the Pi is down. Only same-origin shell GETs are handled; SignalK
 * API/stream and external requests pass straight through. */
importScripts('build/shell.js');
var NAMESPACE = 'paloma-dashboard:' + self.registration.scope + '|';
var SHELL_PREFIX = NAMESPACE + 'shell:';
var CACHE = SHELL_PREFIX + self.dashboardShellRevision;
/* Chart tiles live in their own cache, kept apart from the shell so a shell
 * version bump does not throw the charts away — they are expensive to fetch
 * over the boat's link and they are the one thing worth having offline.
 *
 * The SignalK Charts plugin supplies local/proxied tiles from the Pi,
 * which covers "the boat is here and the internet is not".
 * This one covers the case that cannot: the iPad away from the boat. Ashore, in
 * the tender, planning tomorrow's passage from a café — the pi is unreachable
 * and what is in here is the only chart this device has.
 *
 * Why it has to be the service worker doing it: asked directly, the DFO WMS
 * answers every tile with `Cache-Control: must-revalidate, max-age=0` and an
 * Expires date in 2005, so the browser's own HTTP cache refuses to keep
 * anything. (Through the pi the headers are permanent, so the browser would
 * keep those by itself — but only until it decides to evict them, and this
 * survives that.)
 *
 * Cache-first, because a tile's URL is a fixed bbox on a fixed grid: the same
 * URL always means the same picture, so there is nothing to revalidate. ENC
 * charts are reissued every few weeks, which no expiry policy in here would
 * track honestly — use a versioned tile URL or the CLEAR CHART CACHE button in SETUP.
 * Clearing this device does not clear SignalK’s Pi-side cache. */
var TILES = NAMESPACE + 'tiles:v1';
/* Through the pi the tiles arrive as lossless WebP at about 10 KB rather than
 * 26 KB of PNG, so the same budget holds twice as much chart. */
var TILE_KEEP = 2500;      // ~30 MB of 256 px ENC tiles
var TILE_TRIM = 200;       // let it overshoot this far before trimming again
/* Match the tile URLs and ONLY the tile URLs.
 *
 * A prefix test on /signalk/chart-cache/ looks equivalent and is not: that path
 * also carries /stats, which the app polls to find out whether the cache plugin
 * is there and what its generation is. Cached here it would be answered from
 * this bucket forever — cache-first, never revalidated, no expiry — so the SETUP
 * figures would freeze at whatever they were the first time the app was opened,
 * and bumping the plugin's cache generation would never reach this device,
 * defeating the one mechanism there is for expiring charts. Hence the z/x/y
 * shape rather than a prefix. */
/* Rules are per controlled page: tabs may use different SignalK servers.
 * The worker accepts only credential-free, concrete XYZ/TMS templates from
 * dashboard clients, never arbitrary URL-prefix cache rules. */
var chartRules = new Map();
var RULES = NAMESPACE + 'rules:v1';
var MIGRATION = new URL('__legacy_tile_migration__', self.registration.scope).href;
function rulesKey(id) { return new URL('__chart_rules__/' + encodeURIComponent(id), self.registration.scope).href; }
async function restoreChartRules(id) {
  if (chartRules.has(id)) return;
  try {
    var cache = await caches.open(RULES), response = await cache.match(rulesKey(id));
    var saved = response ? await response.json() : [];
    if (!chartRules.has(id)) chartRules.set(id, saved.map(function (pattern) { return new RegExp(pattern); }));
  } catch (_) { if (!chartRules.has(id)) chartRules.set(id, []); }
}
async function saveChartRules(id, rules) {
  try {
    var cache = await caches.open(RULES);
    await cache.put(rulesKey(id), new Response(JSON.stringify(rules.map(function (r) { return r.source; })), { headers: { 'content-type': 'application/json' } }));
    var pages = await self.clients.matchAll({ type: 'window' });
    var live = pages.map(function (page) { return rulesKey(page.id); });
    var keys = await cache.keys();
    await Promise.all(keys.filter(function (key) { return key.url !== MIGRATION && live.indexOf(key.url) === -1; }).map(function (key) { return cache.delete(key); }));
  } catch (_) { /* Online chart rendering still works if rule persistence fails. */ }
}
function isShellURL(url) {
  return url.origin === location.origin && SHELL.some(function (name) {
    return new URL(name, self.registration.scope).pathname === url.pathname;
  });
}
function safeTileURL(url) {
  return !url.username && !url.password && !url.hash && Array.from(url.searchParams.keys()).every(function (key) {
    return /^(v|g|version|style|format|scale|transparent|request|service|layers|styles|crs|srs|width|height|bbox)$/i.test(key);
  });
}
var regionBuckets;
self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'paloma-region-buckets' && e.source && e.source.url &&
      e.source.url.startsWith(self.registration.scope)) {
    regionBuckets = null;
    return;
  }
  if (!e.data || e.data.type !== 'paloma-chart-sources' || !e.source || !e.source.url ||
      e.source.url.indexOf(self.registration.scope) !== 0 || !Array.isArray(e.data.charts)) return;
  var rules = [];
  e.data.charts.slice(0, 200).forEach(function (chart) {
    try {
      var u = new URL(chart.url);
      if (!/^https?:$/.test(u.protocol) || !safeTileURL(u)) return;
      var template = u.href.replace(/%7B/gi, '{').replace(/%7D/gi, '}');
      if (!/{z}/.test(template) || !/{x}/.test(template) || !/{-?y}/.test(template) || /{(?!z}|x}|-?y})[^}]*}/.test(template)) return;
      var pattern = template.split(/({(?:z|x|-?y)})/).map(function (part) {
        return /^{(?:z|x|-?y)}$/.test(part) ? '[0-9]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      rules.push(new RegExp('^' + pattern + '$'));
    } catch (_) {}
  });
  chartRules.set(e.source.id, rules);
  e.waitUntil(saveChartRules(e.source.id, rules));
});
function isTile(url, clientId) {
  if (!safeTileURL(url)) return false;
  if (/^\/signalk\/chart-tiles\/(?!cache\/)[^/]+\/\d+\/\d+\/\d+(?:\.(?:png|jpe?g|webp|gif|avif))?$/.test(url.pathname) ||
      /^\/signalk\/chart-cache\/\d+\/\d+\/\d+(?:\.\w+)?$/.test(url.pathname)) return true;
  if (url.origin === 'https://egisp.dfo-mpo.gc.ca' && url.pathname.endsWith('/WMSServer') && url.searchParams.get('request') === 'GetMap') return true;
  return (chartRules.get(clientId) || []).some(function (rule) { return rule.test(url.href); });
}
function rasterResponse(r) { return r && r.ok && r.type !== 'opaque' && /^image\/(png|jpeg|webp|gif|avif)(?:;|$)/i.test(r.headers.get('content-type') || ''); }
var SHELL = [
  './', 'index.html', 'chart-tools.js', 'device-cache.js', 'offline-regions.js', 'app.js', 'ais.js', 'tracks.js', 'anchor.js', 'chart-sources.js', 'bindings.js', 'startup.js', 'boat.default.json', 'boat.json', 'boat.schema.json', 'energy.js', 'charts.js', 'tides.js', 'anchoring.js', 'anchor-overlays.js', 'anchor-map-ui.js', 'styles.css',
  'fonts.css',
  'fonts/ChivoMono-400.woff2',
  'fonts/ChivoMono-500.woff2',
  'fonts/ChivoMono-600.woff2',
  'fonts/Silkscreen-400.woff2',
  'fonts/SpaceGrotesk-400.woff2',
  'fonts/SpaceGrotesk-500.woff2',
  'fonts/SpaceGrotesk-600.woff2',
  'fonts/SpaceGrotesk-700.woff2',
  'icon.svg', 'manifest.webmanifest'
].concat(self.dashboardAssets);

// Legacy rolling tiles were origin-wide. Only a mount with evidence of a v1.1
// installation imports them. Leave that cache intact for any remaining v1.1 tab.
async function migrateLegacyTiles() {
  var meta = await caches.open(RULES);
  if (await meta.match(MIGRATION)) return;
  var previous = await caches.match(new URL('app.js', self.registration.scope), {cacheName:'aw-shared-shell-v2'});
  if (previous && await caches.has('aw-shared-tiles-v1')) {
    var legacy = await caches.open('aw-shared-tiles-v1'), target = await caches.open(TILES);
    var existing = new Set((await target.keys()).map(function (req) {return req.url;}));
    var keys = (await legacy.keys()).filter(function (req) {return !existing.has(req.url);});
    for (var i = 0; i < keys.length; i += 8) {
      await Promise.all(keys.slice(i, i+8).map(async function (req) {
        var value = await legacy.match(req);
        if (safeTileURL(new URL(req.url)) && rasterResponse(value)) await target.put(req, value);
      }));
    }
  }
  await meta.put(MIGRATION, new Response('complete'));
}
self.addEventListener('install', function (e) {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(function (c) {
      // Everything in SHELL must be present, except the vessel profile: that
      // file belongs to the boat, so a package with no boat.json still installs
      // a complete shell and simply boots on boat.default.json.
      return c.addAll(SHELL.filter(function (name) { return name !== 'boat.json'; })).then(function () {
        return c.add(new URL('boat.json', self.registration.scope).href).catch(function () {});
      });
    }),
    migrateLegacyTiles()
  ]).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) {
      return key.startsWith(SHELL_PREFIX) && key !== CACHE;
    }).map(function (key) { return caches.delete(key); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Cache.keys() comes back in insertion order, so the oldest fetched tiles are
 * at the front — near enough to LRU for something that only has to stop the
 * cache growing without limit. Trimming in batches keeps it off the hot path. */
var trimming = false;
function trimTiles() {
  if (trimming) return;
  trimming = true;
  caches.open(TILES).then(function (c) {
    return c.keys().then(function (keys) {
      if (keys.length <= TILE_KEEP + TILE_TRIM) return;
      return Promise.all(keys.slice(0, keys.length - TILE_KEEP).map(function (k) { return c.delete(k); }));
    });
  }).catch(function () {}).then(function () { trimming = false; });
}

/* Chart tiles: straight from the cache when we have them, otherwise fetched and
 * kept. No timeout race like the shell — a tile that is slow is still the tile
 * we want, and the chart layer has its own queue and its own coarse levels to
 * show meanwhile.
 *
 * Only `r.ok` is stored, and that is load-bearing rather than incidental. The
 * pi answers 404 for "CHS has no chart on this square" and 503 for "no internet
 * and I have never seen this square". Both must reach the page as a failed
 * image load, because the chart layer treats a tile that loads as proof the WMS
 * is covering the view and stands the pi's own offline charts down (app.js,
 * drawTiles). Caching or faking a success here would blank the chart. */
async function tileFetch(req) {
  var cache = await caches.open(TILES).catch(function () { return null; });
  if (cache) {
    var hit = await cache.match(req).catch(function () { return null; });
    if (rasterResponse(hit)) return hit;
    if (hit) await cache.delete(req).catch(function () {});
  }
  // Pinned regions use separate buckets so eviction from the rolling cache and
  // removing an overlapping region cannot invalidate a saved area.
  try {
    var prefix = 'paloma-region-v1:' + self.registration.scope + '|';
    if (!regionBuckets) regionBuckets = caches.keys().then(function (keys) {
      return keys.filter(function (name) { return name.startsWith(prefix); });
    }).catch(function () { regionBuckets = null; return []; });
    for (var name of await regionBuckets) {
      var pinned = await caches.match(req, {cacheName: name});
      if (rasterResponse(pinned)) return pinned;
    }
  } catch (_) { /* Continue online if storage is unavailable. */ }
  var r;
  try { r = await fetch(req); }
  catch (_) { return new Response('Tile unavailable offline', {status:503, headers:{'Cache-Control':'no-store'}}); }
  if (cache && rasterResponse(r)) {
    try {
      // Do not persist HTML/error pages disguised as successful tile images.
      if (typeof createImageBitmap === 'function') {
        var bitmap = await createImageBitmap(await r.clone().blob()); bitmap.close();
      }
      await cache.put(req, r.clone()); trimTiles();
    } catch (_) { /* Quota, decode or storage failure must not block the map. */ }
  }
  return r;
}

function fetchWithTimeout(req, ms) {
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    fetch(req).then(function (r) { clearTimeout(t); resolve(r); },
                    function (e) { clearTimeout(t); reject(e); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  /* Chart tiles, wherever they come from: the pi's MBTiles store, the pi's
   * chart cache, or CHS directly. This branch must stay ABOVE the same-origin
   * bail-out below. It originally had to be there because the CHS tiles are
   * cross-origin; now that most of them come from the pi the reason has changed
   * but not gone away — below the bail-out they would fall into the shell's
   * network-first policy and be written into aw-shell-v2, which the activate
   * handler deletes on every version bump. */
  if (isTile(url, e.clientId)) { e.respondWith(tileFetch(req)); return; }
  if (/^\/(signalk|plugins)(?:\/|$)/.test(url.pathname)) return; // APIs never become offline shell data
  // Only the known app assets enter the shell cache. An unregistered or
  // credential-bearing chart must never fall through into a different cache.
  if (!safeTileURL(url)) return;
  if (!isShellURL(url)) {
    if (e.clientId) e.respondWith(restoreChartRules(e.clientId).then(function () {
      return isTile(url, e.clientId) ? tileFetch(req) : fetch(req);
    }));
    return;
  }
  e.respondWith(
    fetchWithTimeout(req, 4000).then(function (r) {
      if (r && r.ok) {
        var copy = r.clone();
        e.waitUntil(caches.open(CACHE).then(function (c) { return c.put(req, copy); }).catch(function () {}));
      }
      return r;
    }).catch(function () {
      return caches.match(req, { cacheName:CACHE, ignoreSearch: req.mode === 'navigate' }).then(function (m) {
        if (m) return m;
        if (req.mode === 'navigate') return caches.match(new URL('index.html', self.registration.scope), {cacheName:CACHE});
        return Response.error();
      });
    })
  );
});
