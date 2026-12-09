import { createRuler, segmentHit, validPoint } from './chart-tools.js';

import { mountRegions } from './offline-regions.js';
export let localCollectorHeaders;
/* Paloma Dashboard
 * iPad-first anchor watch dashboard.
 * - Position source: iPad GPS or boat (SignalK) GPS, toggled by tapping the GPS
 *   chip; the unselected source remains the fallback so the watch never goes blind
 * - Track history: 5 days in localStorage, display window adjustable via slider
 * - Chart underlay: CHS ENC WMS (DFO), centered on the anchor; pinch / wheel to
 *   zoom over a cached pyramid of zoom levels (no refetch jank)
 * - Hourly history (max gust + wind dir, mean depth) for the trend bar charts
 * - Drag to pan the chart, pinch/wheel zoom about the touch point; AIS targets
 *   from the SignalK vessels.* stream overlaid as course-oriented markers
 * - Energy page: house bank, equipment and source-qualified energy history
 * - Vessel page: identity, dimensions, equipment and an illustrative sketch
 * - Tide gauge on the anchor chart: 24 h min/max depth envelope from the live
 *   below-keel depth ± the predicted tide at the nearest CHS station
 * - No simulated data: every gauge shows "—" until its SignalK path reports
 */
(function () {
'use strict';

var WMS_BASE = 'https://egisp.dfo-mpo.gc.ca/arcgis/rest/services/chs/ENC_MaritimeChartService/MapServer/exts/MaritimeChartService/WMSServer';
var WMS_LAYERS = '0,1,2,3,4,5,6,7,10,11';
/* The chart cache plugin on the pi, if it is running. It fetches from the WMS
 * above once and keeps the tile forever, so the second time anyone aboard looks
 * at a piece of coast it comes off the pi's disk instead of over the boat's
 * link. chartCache stays null when the plugin is absent, and everything below
 * falls back to asking CHS directly — the dashboard has to keep working on a
 * server that does not have it. */
var CACHE_TILES = '/signalk/chart-cache/';
/* Null until probeChartCache() says otherwise — but seeded from localStorage at
 * startup, so it is only null on a boat that has never seen the plugin.
 * Asking the server costs a round trip and the first tiles are requested before
 * the answer lands, so without that memory a cold start sent its whole opening
 * screenful straight to CHS every single time — exactly the traffic this is
 * meant to stop. (Assigned in the startup block, not here: LS is defined
 * further down the file.) */
var chartCache = null;
var TRACK_MS = 5 * 24 * 3600 * 1000;   // 5 day retention
var TRACK_MAX_PTS = 50000;             // hard cap for localStorage safety
var FIX_FRESH_MS = 15000;      // SignalK position freshness
var GPS_FRESH_MS = 30000;      // iPad GPS freshness (providers can throttle to ~30s)
var FIX_LOST_MS = 45000;
var WIN_MIN_MIN = 5, WIN_MAX_MIN = 5 * 24 * 60;
// zoom factor relative to the anchor-radius fit; the floor is low enough to
// reach the coarsest local chart tiles (chartPpm clamps the result anyway)
// Tile zoom 4 is a regional overview supported by the installed chart catalogue.
var CHART_MIN_TILE_ZOOM = 4, ZOOM_MAX = 6, CHART_MAX_PPM = 20;
var KN = 1.94384, D2R = Math.PI / 180, R2D = 180 / Math.PI;
var svgNS = 'http://www.w3.org/2000/svg';

/* ---------- drawn icon set -------------------------------------------------
 * Ported from the Open Design specimen 06-iconography.html: one family on a
 * 24 px grid at a single 1.75 stroke with round caps, as inline paths. Stroke
 * is action, fill is state, and nothing is drawn below 20 px. The chrome used
 * to borrow font characters as icons; a character carries the text font's
 * weight and baseline, sits off-centre in a button and changes shape with the
 * system font — and a triangle means "warning" in every marine convention
 * while it was doing duty as "traffic".
 */
var ICONS = {
  'centre-on-boat': '<circle cx="12" cy="12" r="6.4"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><path d="M12 1.6v3.1M12 19.3v3.1M1.6 12h3.1M19.3 12h3.1"/>',
  'measure': '<g transform="rotate(-45 12 12)"><rect x="2.6" y="9.5" width="18.8" height="5" rx="1.2"/><path d="M6.6 9.5v2.3M9.6 9.5v1.7M12.6 9.5v2.3M15.6 9.5v1.7M18.6 9.5v2.3"/></g>',
  'zoom-in': '<circle cx="10.4" cy="10.4" r="7.1"/><path d="M15.4 15.4 20.4 20.4"/><path d="M10.4 6.6v7.6M6.6 10.4h7.6" stroke-width="2.2"/>',
  'zoom-out': '<circle cx="10.4" cy="10.4" r="7.1"/><path d="M15.4 15.4 20.4 20.4"/><path d="M6.6 10.4h7.6" stroke-width="2.2"/>',
  'chart-sources': '<path d="M12 3.2 2.8 8.1 12 13l9.2-4.9L12 3.2Z"/><path d="M2.8 12.4 12 17.3l9.2-4.9"/>',
  'full-chart': '<path d="M9.4 3.6H3.6v5.8"/><path d="M14.6 3.6h5.8v5.8"/><path d="M20.4 14.6v5.8h-5.8"/><path d="M3.6 14.6v5.8h5.8"/>',
  'show-instruments': '<rect x="2.8" y="4.6" width="18.4" height="14.8" rx="2.4"/><path d="M15.4 4.6v14.8"/><path d="M17.9 8.6h1.1M17.9 12h1.1M17.9 15.4h1.1"/>',
  'chart-page': '<path d="M2.8 5.8 8.7 3.6l6.6 2.2 5.9-2.2v14.6l-5.9 2.2-6.6-2.2-5.9 2.2V5.8Z"/><path d="M8.7 3.6v14.6M15.3 5.8v14.6"/>',
  'route-passage': '<circle cx="4.4" cy="19.6" r="1.9"/><circle cx="19.6" cy="4.4" r="1.9"/><path d="M7.1 18.9c3.2-.9 2.4-4.6 5.3-5.4 3.3-.9 3.1-4.4 5.2-5.3" stroke-dasharray="2.4 2.4"/>',
  'waypoint': '<path d="M12 3.4 20.6 12 12 20.6 3.4 12 12 3.4Z"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
  'wind': '<path d="M3.4 8.6h11.2a2.9 2.9 0 1 0-2.9-2.9"/><path d="M3.4 13h14.4a2.9 2.9 0 1 1-2.9 2.9"/><path d="M3.4 17.4h6.4"/>',
  'depth': '<path d="M12 2.8v9.6"/><path d="M8.2 8.8 12 12.6l3.8-3.8"/><path d="M3.2 16.6c1.5-1.5 3-1.5 4.4 0s3 1.5 4.4 0 3-1.5 4.4 0 3 1.5 4.4 0"/>',
  'anchor': '<path d="M12 6.8v12.4"/><circle cx="12" cy="4.3" r="2.1"/><path d="M8.2 9.2h7.6"/><path d="M6.2 14.2c0 3.2 2.6 5.2 5.8 5.2s5.8-2 5.8-5.2"/><path d="M6.2 14.2 4.6 12.4M6.2 14.2l-2.3.4M17.8 14.2l1.6-1.8M17.8 14.2l2.3.4"/>',
  'ais-traffic': '<path d="M12 3.4 17.6 15.2H6.4L12 3.4Z"/><path d="M12 18.2v2.4"/><path d="M4.2 11.4a8.6 8.6 0 0 1 1.5-4.6M19.8 11.4a8.6 8.6 0 0 0-1.5-4.6" stroke-dasharray="2 2.4"/>',
  'tide': '<path d="M12 2.8v11"/><path d="M9.2 5.2 12 2.4l2.8 2.8"/><path d="M9.2 11.4 12 14.2l2.8-2.8"/><path d="M3 17.8c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0"/>',
  'fix': '<circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 16.4a6.2 6.2 0 0 0 0-8.8"/><path d="M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 19.4a10.5 10.5 0 0 0 0-14.8" stroke-dasharray="2.6 2.6"/>',
  'weather': '<path d="M7.4 14.8a3.9 3.9 0 0 1 .5-7.8 5.2 5.2 0 0 1 9.8 1.5 3.2 3.2 0 0 1-.6 6.3H7.4Z"/><path d="M7.6 19.2h2.2M12.4 19.2h4.4"/>',
  'day': '<circle cx="12" cy="12" r="4.2"/><path d="M12 1.9v2.2M12 19.9v2.2M22.1 12h-2.2M4.1 12H1.9M19.1 4.9l-1.6 1.6M6.5 17.5l-1.6 1.6M19.1 19.1l-1.6-1.6M6.5 6.5 4.9 4.9"/>',
  'night': '<path d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8a8.6 8.6 0 1 0 10.8 10.8Z"/>',
  'power': '<rect x="2.6" y="7.6" width="16.2" height="8.8" rx="2.2"/><path d="M21.4 10.4v3.2"/><rect x="5.2" y="10.2" width="7.6" height="3.6" rx="1" fill="currentColor" stroke="none"/>',
  'no-position': '<path d="M12 3.6 21.2 19.6H2.8L12 3.6Z"/><path d="M12 9.4v4.4"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/>',
  'menu': '<path d="M4 7.4h16M4 12h16M4 16.6h10"/>',
  'more': '<circle cx="5.6" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="18.4" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  'confirm': '<path d="M4.6 12.6 9.6 17.6 19.6 6.6"/>',
  /* Control furniture with no state meaning, drawn on the same grid. */
  'gear': '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.6v2.6M12 18.8v2.6M21.4 12h-2.6M5.2 12H2.6M18.6 5.4l-1.9 1.9M7.3 16.7l-1.9 1.9M18.6 18.6l-1.9-1.9M7.3 7.3 5.4 5.4"/>',
  'refresh': '<path d="M20.4 12a8.4 8.4 0 1 1-2.5-5.9"/><path d="M20.4 3.8v4.6h-4.6"/>',
  'plus': '<path d="M12 4.6v14.8M4.6 12h14.8"/>',
  'chevron': '<path d="M8.2 15.2 12 11.4l3.8 3.8"/>',
  'close': '<path d="M6.4 6.4 17.6 17.6M17.6 6.4 6.4 17.6"/>',
  'status-live': '<circle cx="12" cy="12" r="6.6" fill="currentColor" stroke="none"/>',
  'status-offline': '<circle cx="12" cy="12" r="6.6"/><path d="M7.6 7.6l8.8 8.8"/>',
  'status-wait': '<circle cx="12" cy="12" r="6.6"/>'
};
function icon(name, size) {
  var body = ICONS[name];
  if (!body) return '';
  var s = size || 20;
  return '<svg class="ic" viewBox="0 0 24 24" width="' + s + '" height="' + s +
    '" aria-hidden="true" focusable="false">' + body + '</svg>';
}
function iconLabel(el, name, text, size) {
  if (!el) return;
  // The status chips are refreshed on every frame; compare two dataset strings
  // rather than reading innerHTML (which serialises the SVG subtree) each tick.
  if (el.dataset.ic === name && el.dataset.ict === text) return;
  el.dataset.ic = name; el.dataset.ict = text;
  el.innerHTML = icon(name, size) + '<span class="ic-t">' + escXml(text) + '</span>';
}

function $(id) { return document.getElementById(id); }
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function pad(n) { return ('00' + n).slice(-2); }
function numOr(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

var LS = {
  get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
};

/* Page order, matching the <section class="page"> order in index.html:
   chart -> energy -> vessel. Referenced by
   index rather than name in a few render guards, so they live here. The boat
   page is updated from the read-only vessel snapshot.
   PAGE_N itself is counted off the DOM, so adding a page needs no change here
   beyond a dot in the header. */
var PAGE_BATT = 1;

/* ---------- SignalK path registry (paths editable in the debug tab) ---------- */
var PATH_DEFS = Object.keys(BoatProfile.bindings).map(function (key) {
  return { key: key, label: key.replace(/([A-Z])/g, ' $1').toUpperCase() };
});


/* ---------- config (persisted) ---------- */
var cfg = Object.assign({
  // served from the SignalK server (directly or via a reverse proxy like
  // tailscale serve) the page's own origin is the SignalK API; the fallback
  // only matters when opened from file:// or a dev static server
  skHost: location.hostname && /^https?:$/.test(location.protocol) ? location.host : 'localhost:3000',
  boatName: 'VESSEL',
  theme: 'day',
  radius: 35,
  windowMin: 12 * 60,
  zoom: 1,
  ais: true,
  posSrc: 'sk',      // preferred position source: 'ipad' | 'sk' (tap the GPS chip)
  anchor: null,        // {lat,lon}
  anchorSet: false,
  lastPos: null,       // {lat,lon,t} last fix ever seen — survives reloads so the
                       // weather/tide station picking keeps working with no GPS
  lastDepth: null,     // {v,t} last sounding — the tide envelope is drawn from it
                       // when the sounder is quiet, greyed rather than blanked
  mapMode: 'anchor',   // 'anchor' | 'underway' — follows drop/raise, or the toggle
  tideVisible: false,
  gaugesOpen: true,    // derived from chartLayout; used by the gauge renderer
  chartLayout: null,  // null follows the device default; explicit choices persist
  chartRestore: null, // the last non-full layout
  mark: null,          // {lat,lon} a mark to steer to (long-press the map)
  muted: false
}, LS.get('aw.shared.cfg', {}));
if (!BoatProfile.items.depth.enabled) cfg.tideVisible = false;
cfg.ais = true; // AIS is always shown; old device off-settings no longer hide targets.
// The weather sheet owns the overlay switches and persists them under one key;
// the legacy canvas renderer reads the same state here.
var wxOverlays = Object.assign({ route: true, waypoints: true, ais: true }, LS.get('paloma-weather-overlays', {}));
window.addEventListener('paloma-overlay-change', function (e) {
  var d = e.detail || {}, changed = false;
  ['route', 'waypoints', 'ais'].forEach(function (key) {
    if (typeof d[key] === 'boolean' && wxOverlays[key] !== d[key]) { wxOverlays[key] = d[key]; changed = true; }
  });
  if (changed) scheduleRender(true);
});
window.PalomaWeatherOverlays = function () {
  return { route: wxOverlays.route, waypoints: wxOverlays.waypoints, ais: wxOverlays.ais };
};
// The helm's view mode, for anything outside this file (the weather sheet's
// per-mode field choice). Mirrored from the mode button below.
document.documentElement.dataset.mapMode = cfg.mapMode === 'underway' ? 'underway' : 'anchor';
var bindingSignature = JSON.stringify(BoatProfile.bindings);
if (LS.get('aw.shared.profile', '') !== bindingSignature) {
  ['hr','track','wx','polar'].forEach(key => LS.del('aw.shared.' + key));
  cfg.lastDepth = null;
  cfg.lastPos = null;
  LS.set('aw.shared.cfg', cfg);
  LS.set('aw.shared.profile', bindingSignature);
}
// Server anchor state is never restored from device settings.
cfg.anchor = null; cfg.anchorSet = false; cfg.radius = cfg.anchorRadiusDefault || 35;
function saveCfg() { var saved = Object.assign({}, cfg); delete saved.anchor; delete saved.anchorSet; delete saved.radius; LS.set('aw.shared.cfg', saved); }
function pathFor(key) { return BoatProfile.bindings[key]?.path || null; }

/* ---------- track store ---------- */
var track = LS.get('aw.shared.track', []);
if (!Array.isArray(track)) track = [];
var trackDirty = false;

function pruneTrack() {
  var cut = Date.now() - TRACK_MS, i = 0;
  while (i < track.length && track[i][0] < cut) i++;
  if (i > 0) { track.splice(0, i); trackDirty = true; }
}
function saveTrack() {
  pruneTrack();
  try { localStorage.setItem('aw.shared.track', JSON.stringify(track)); }
  catch (e) {
    track.splice(0, Math.ceil(track.length / 2));
    try { localStorage.setItem('aw.shared.track', JSON.stringify(track)); } catch (e2) {}
  }
  trackDirty = false;
}
pruneTrack();

/* ---------- hourly history (max gust + wind dir vector, mean depth, mean SOC) ---------- */
var HR_KEEP = 26;                       // hours kept: 24 shown + current + slack
var hb = LS.get('aw.shared.hr', {});           // hourKey -> {g,sx,sy,n,ds,dn,ssS,ssN,...}
var hbDirty = false;
function hourBucket(t) {
  var h = Math.floor(t / 3600000);
  var b = hb[h];
  if (!b) {
    b = hb[h] = { g: 0, sx: 0, sy: 0, n: 0, ds: 0, dn: 0 };
    Object.keys(hb).forEach(function (k) { if (+k < h - HR_KEEP) delete hb[k]; });
    hbDirty = true;
  }
  return b;
}
function saveHr() { LS.set('aw.shared.hr', hb); hbDirty = false; }

function flushStores() {
  var a = performance.now();
  if (trackDirty) saveTrack();
  if (hbDirty) saveHr();
  if (polarDirty) savePolar();
  var ms = performance.now() - a;
  if (ms > 0.5) { PERF.stores++; PERF.storeMs += ms; perfMark('flushStores', ms); }
}
setInterval(flushStores, 30000);
window.addEventListener('pagehide', flushStores);

/* ---------- AIS targets: context -> {lat,lon,cog,sog,name,label,t} ---------- */
var AIS = Object.create(null);
var selfCtx = null;
var aisSelection = null, aisPress = null;
var aisHits = [];

function lowerBound(arr, t) {
  var lo = 0, hi = arr.length;
  while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m][0] < t) lo = m + 1; else hi = m; }
  return lo;
}

/* Chart coordinates use Web Mercator, scaled to ground metres at the
 * reference latitude. Both raster engines and every SVG overlay share them. */
function projectedWorldMetres(lat) {
  return 2 * MERC_C * Math.cos(clamp(lat, -85.05112878, 85.05112878) * D2R);
}
function toXY(lat, lon, ref) {
  var world = projectedWorldMetres(ref.lat);
  return { x: (lon - ref.lon) / 360 * world, y: (lat2ty(ref.lat, 0) - lat2ty(lat, 0)) * world };
}
function fromXY(mx, my, ref) {
  var world = projectedWorldMetres(ref.lat);
  return { lat: ty2lat(lat2ty(ref.lat, 0) - my / world, 0), lon: ref.lon + mx / world * 360 };
}
// Keep the established local distance and bearing calculations independent of display projection.
function localMetres(lat, lon, ref) {
  return { x: (lon - ref.lon) * 111320 * Math.cos(ref.lat * D2R), y: (lat - ref.lat) * 111320 };
}
function distM(aLat, aLon, bLat, bLon) {
  var p = localMetres(bLat, bLon, { lat: aLat, lon: aLon });
  return Math.hypot(p.x, p.y);
}

/* ---------- live data store: key -> {v, t}; unmatched paths kept for debugging ---------- */
var D = {};
function resetEquipmentReadings() {
  Object.keys(D).forEach(function (key) { if (/^(wm|gen)/.test(key) || key === 'fuelEstimate') delete D[key]; });
}
var OTHER = {};
// Seed the last sounding so a reload during an instrument outage still has a
// depth to hang the tide envelope on. It carries its original timestamp, so
// every freshness check treats it as the old reading it is.
if (pathFor('depth') && cfg.lastDepth && numOr(cfg.lastDepth.v) != null && cfg.lastDepth.t) {
  D.depth = { v: cfg.lastDepth.v, t: cfg.lastDepth.t };
}
function dVal(key) { var d = D[key]; return d ? d.v : null; }
/* ---------- freshness ----------
   Two tiers, because "not updated this second" and "gone" are very different
   things and one grey for both made normal polling look like a fault:

     grey      a few updates missed — the number may have moved since
     grey-red  far enough past due that the source should be treated as gone

   Venus power is frequent; unchanged SOC can be older, but is usable only
   while that monitor still supplies fresh power. */
var FRESH_DEFAULT = { warn: 45000, bad: 300000 };      // N2K instruments, ~1 Hz
var FRESH_RULES = [
  { re: /^(soc|epochSoc)$/, warn: 14400000, bad: 14400000 },
  { re: /^(s[123](a|st)?|p?y[123]|solarW|solarA|volt|amps|power|shuntPower|loadW|inverterW|wm.*|gen.*)$/, warn: 60000, bad: 300000 },
  { re: /^(itemp|hum|otemp|ohum)$/,  warn: 120000, bad: 600000 }
];
function freshRule(key) {
  for (var i = 0; i < FRESH_RULES.length; i++) if (FRESH_RULES[i].re.test(key)) return FRESH_RULES[i];
  return FRESH_DEFAULT;
}
/* 0 = current, 1 = stale (grey), 2 = very stale (grey-red).
   Never seen at all is grey, not red: the value shows as a dash, which already
   says there is nothing, and the instruments are simply off at anchor half the
   time. Red is for a real number that is old enough to mislead. */
function staleLevel(key) {
  var d = D[key];
  if (!d) return 1;
  var age = Date.now() - d.t, r = freshRule(key);
  return age > r.bad ? 2 : age > r.warn ? 1 : 0;
}
function isStale(key) { return staleLevel(key) > 0; }
function stCls(elm, lvl) {
  if (typeof lvl === 'boolean') lvl = lvl ? 1 : 0;
  elm.classList.toggle('stale', lvl === 1);
  elm.classList.toggle('vstale', lvl >= 2);
}
/* ' stale' / ' vstale' for the places that build a className string. */

/* unit conversion at render time (SignalK is SI) */
function windKn() { var v = numOr(dVal('windSpd')); return v == null ? null : v * KN; }
function windDeg() { var v = numOr(dVal('windAng')); return v == null ? null : ((v * R2D) % 360 + 360) % 360; }
function depthM() { var v = numOr(dVal('depth')); return v; }

/* All three in metres, to match the big number, or null. Null propagates on
 * purpose: with no sounding these must read '—' and not the offsets alone,
 * which would put a confident 2 m under the bow of a boat that has no idea
 * where the bottom is. */
function depthsM() {
  var depths = Paloma.depths(numOr(dVal('depth')), dVal('draft'), dVal('bowHeight'));
  return { wl: depths.wl == null ? null : depths.wl,
    keel: depths.keel == null ? null : depths.keel,
    bow: depths.bow == null ? null : depths.bow };
}
function tempC(key) { var v = numOr(dVal(key)); if (v == null) return null; return v > 150 ? v - 273.15 : v; }
function ratio01(key) { var v = numOr(dVal(key)); if (v == null) return null; return v > 1 ? v / 100 : v; }
/* Primary SOC is primary; Epoch retains electrical readings and reference SOC. */
function bankSoc() { return Paloma.houseSoc(D, Date.now()); }
function fmtHours(h) {
  if (h == null) return '—';
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' MIN';
  if (h < 24) return h.toFixed(1) + ' H';
  return (h / 24).toFixed(1) + ' D';
}

function yieldWh(key) { return Paloma.yieldWh(dVal(key)); }


/* ---------- state ---------- */
var S = {
  now: new Date(),
  gps: null,           // {lat,lon,acc,sog,cog,t} from the iPad
  gpsErr: null,
  skPos: null,         // {lat,lon,t} from SignalK
  cur: null,           // {lat,lon} position used for the watch
  posSrc: null,
  lastFixT: 0, hadFix: false,
  gust: null,
  lastDelta: 0, sockState: 'CLOSED',
  dist: null, alarm: false, posLost: false, snoozeUntil: 0,
  menu: null
};
if (track.length) S.cur = { lat: track[track.length - 1][1], lon: track[track.length - 1][2] };

function centerRef() {
  if (cfg.anchorSet && cfg.anchor) return cfg.anchor;
  return S.cur || (view && view.browse) || null;
}

/* Server navigation: old browser trails/settings are never replayed as commands. */
var trackCache = {
  get: function (key, fallback) { return LS.get('aw.shared.' + key, fallback); },
  set: function (key, value) { LS.set('aw.shared.' + key, value); },
  del: function (key) { LS.del('aw.shared.' + key); }
};
var recordedTracks = PalomaTracks.create({ baseUrl: function () { return skUrl(''); }, headers: function () { return skHeaders(false); }, cache: trackCache,
  onChange: function () { scheduleRender(); } });
var anchorWatch = PalomaAnchor.create({ baseUrl: function () { return skUrl(''); }, headers: function () { return skHeaders(false); },
  onChange: function () { syncServerAnchor(); scheduleRender(); } });
var radiusDraft = cfg.anchorRadiusDefault || 35, serverZoneSignature = '';
var manualAnchor = PalomaAnchor.createPreview(), anchorPreviewDrag = null;
function previewAuthority() {
  var snap = anchorWatch.snapshot, fix = S.skPos;
  var notification = snap.notification;
  return { snapshot: snap, identity: streamIdentityKnown && selfCtx ? JSON.stringify([skUrl(''), selfCtx]) : null,
    usable: anchorWatch.usable() && S.sockState === 'OPEN' && !document.hidden && curPage === 0 &&
      cfg.mapMode !== 'underway' && !measure.on && !ED.on && !chart3D && !$('chartStage').classList.contains('chart-blocked'),
    fix: !!(fix && fix.t <= Date.now() && boatFix()),
    notification: notification && !/disabled|lost|unavailable|stale/i.test(notification.message) ? notification.state : null };
}
function stopAnchorPreview(restoreFocus) {
  manualAnchor.cancel(); anchorPreviewDrag = null;
  if (restoreFocus) {
    var opener = $('anchorPreviewBtn');
    if (opener.getClientRects().length) opener.focus({ preventScroll: true });
    else $('mobileChartToolsBtn').focus({ preventScroll: true });
  }
  scheduleRender(true);
}
function startAnchorPreview(point) {
  if (!manualAnchor.draft && !manualAnchor.start(previewAuthority())) return false;
  if (point && !manualAnchor.move(point)) return false;
  closeMenu();
  if (chartSurface === 'tools' || chartSurface === 'readings') closeChartSurface(false);
  render();
  $('anchorPreviewCancel').focus({ preventScroll: true });
  return true;
}
function overlayCurrent(){return {server:skUrl(''),vessel:selfCtx,snapshot:anchorWatch.snapshot,usable:anchorWatch.usable()&&S.sockState==='OPEN',watchTime:anchorWatch.lastReceived,fix:S.skPos};}
function overlayTideRange(){var live=tideLive();return live?{low:live.hMin-live.hNow,high:live.hMax-live.hNow}:null;}
function overlayBowOffset(){var d=depthsM(),raw=numOr(dVal('depth'));return d&&d.bow!=null&&raw!=null?d.bow-raw:null;}
var anchorOverlays=PalomaAnchorOverlays.create({current:overlayCurrent,headers:function(){return skHeaders(false);},cache:trackCache,
  sourceFor:function(path){
    var binding = Object.entries(BoatProfile.bindings).find(([, signal]) => signal.path === path);
    return binding && (binding[1].source || D[binding[0]]?.source) || false;
  },
  depthBinding:function(){var row=D.depth,d=depthsM();return row?{value:d.bow,t:row.t,source:row.source,draft:dVal('draft'),bowHeight:dVal('bowHeight')}:null;},
  tideBinding:function(){var td=WX.tide;return td&&tideLive()?{station:td.station.id,datum:td.datum,coverageEnd:td.coverageEnd,fetchedAt:td.fetchedAt}:null;},
  bowOffset:overlayBowOffset,bowDepth:function(){var d=depthsM();return d&&d.bow;},tideRange:overlayTideRange,
  beforeApply:function(){return anchorWatch.refresh();},command:async function(body){
    var server=skUrl(''),identity=selfCtx,accepted=await anchorCommand('setZone',body);if(!accepted)return false;
    return new Promise(function(resolve){var start=Date.now();function check(){if(server!==skUrl('')||identity!==selfCtx)return resolve(false);if(!anchorWatch.pending)return resolve(/confirmed/i.test(anchorWatch.message)&&!/not|uncertain|timeout/i.test(anchorWatch.message));if(Date.now()-start>=16000)return resolve(false);setTimeout(check,100);}check();});
  },onChange:function(){scheduleRender();}
});
var anchorMapUI=PalomaAnchorMapUI.mount(anchorOverlays);
var ownWeatherKey = null;
function updateOwnWeather(t) {
  var api=window.PalomaWeather;if(!api?.setOwnWind)return;
  var w=D.trueWind, d=D.trueWindDirection, p=S.skPos;
  var valid=S.sockState==='OPEN'&&p&&t-p.t<FIX_FRESH_MS&&w&&t-w.t<=30000&&numOr(w.v)!==null;
  var direction=valid&&d&&Math.abs(d.t-w.t)<=15000&&t-d.t<=30000&&numOr(d.v)!==null?((d.v*R2D)%360+360)%360:null;
  var key=valid?[p.lon,p.lat,w.t,w.v,direction].join('|'):'';
  if(key===ownWeatherKey)return;
  ownWeatherKey=key;
  if(valid)api.setOwnWind(p.lon,p.lat,w.v,direction,w.t);
  else api.setOwnWind(NaN,NaN,NaN,null,0);
}
function observeAnchorInputs(){
  var wind=D.trueWind,dir=D.trueWindDirection,heading=D.hdg,raw=D.depth,d=depthsM();
  var w=wind&&dir&&Math.abs(wind.t-dir.t)<=15000?{t:Math.min(wind.t,dir.t),speed:numOr(wind.v),direction:numOr(dir.v)}:wind&&numOr(wind.v)!==null&&wind.v<2/KN?{t:wind.t,speed:wind.v,direction:null}:null;
  anchorOverlays.observe({position:S.skPos,wind:w,heading:heading?{t:heading.t,v:numOr(heading.v)}:null,depth:raw&&d&&d.bow!=null?{t:raw.t,v:d.bow}:null});
}
setInterval(function(){if(!document.hidden)anchorOverlays.refresh(false);},60000);

function syncServerAnchor() {
  var snapshot = anchorWatch.snapshot;
  cfg.anchorSet = !!(snapshot && snapshot.on === true);
  cfg.anchor = cfg.anchorSet && snapshot.position ? snapshot.position : null;
  var extent = snapshot && PalomaAnchor.zoneExtent(snapshot.zone);
  if (cfg.anchorSet && extent > 0) cfg.radius = extent;
  var signature = JSON.stringify(snapshot && [snapshot.on, snapshot.zone]);
  if (signature !== serverZoneSignature) {
    serverZoneSignature = signature;
    radiusDraft = snapshot && snapshot.on && snapshot.zone && snapshot.zone.type === 'circle' ? snapshot.zone.radius : cfg.anchorRadiusDefault || 35;
  }
  if(typeof anchorOverlays!=='undefined')anchorOverlays.check();
  S.dist = snapshot && Number.isFinite(snapshot.distance) ? snapshot.distance : null;
  S.alarm = !!(cfg.anchorSet && snapshot.notification && /^(alarm|emergency)$/.test(snapshot.notification.state));
}
function trackIdentityKey() { return 'aw.shared.self.' + skUrl(''); }
function fetchRecordedTracks() {
  var identity = selfCtx || LS.get(trackIdentityKey(), null);
  if (identity && identity !== 'vessels.self') return recordedTracks.load(cfg.windowMin * 60000, identity);
  return Promise.resolve();
}
function forgetBoatFix() {
  S.skPos = null; S.posSrc = null; S.lastFixT = 0; S.hadFix = false; S.hdg = null;
  delete D.pos; delete D.hdg; delete D.hdgM; delete D.magVar;
}
function boatFix() {
  return S.skPos && Date.now() - S.skPos.t < FIX_FRESH_MS && Number.isFinite(S.skPos.lat) && Number.isFinite(S.skPos.lon)
    ? { lat: S.skPos.lat, lon: S.skPos.lon } : null;
}
function anchorCommand(action, body) {
  if (S.sockState !== 'OPEN') return Promise.resolve(false);
  return anchorWatch.command(action, body).then(function (accepted) { if (accepted) return anchorWatch.refresh(); });
}
function placeServerAnchor(position) {
  if (!anchorWatch.usable() || S.sockState !== 'OPEN') return;
  if (!boatFix()) { $('anchorMessage').textContent = 'A fresh boat GPS fix is required.'; return; }
  var snap = anchorWatch.snapshot;
  var zone = snap.on ? snap.zone : { type: 'circle', radius: radiusDraft };
  return anchorCommand(snap.on ? 'setZone' : 'drop', { position: { latitude: position.lat, longitude: position.lon }, zone: zone });
}
function mayApplyLegacyRadius() {
  var state = previewAuthority(), snap = state.snapshot;
  return !manualAnchor.draft && state.usable && state.fix && !!state.identity &&
    state.notification === 'normal' && snap.on === true && snap.zone && snap.zone.type === 'circle' &&
    Number.isFinite(radiusDraft) && radiusDraft > 0 && radiusDraft !== snap.zone.radius;
}
function anchorDistance() {
  if (!anchorWatch.snapshot || anchorWatch.snapshot.on !== true || S.posLost) return null;
  return Number.isFinite(S.dist) && S.dist >= 0 ? S.dist : null;
}
// Displacement over the last ten minutes, from the Signal K track. A watch
// drifts for hours, so the rate matters far more than the total swing.
function anchorDriftKn() {
  var latest = null, earlier = null, nowT = Date.now(), horizon = nowT - 600000;
  if (recordedTracks.source === 'unavailable') return null;
  recordedTracks.segments.forEach(function (rows) {
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], at = row[0];
      if (!Number.isFinite(at) || at > nowT) continue;
      if (!latest || at > latest[0]) latest = row;
      if (at <= horizon && (!earlier || at > earlier[0])) earlier = row;
    }
  });
  if (!latest || !earlier || latest[0] - earlier[0] < 120000) return null;
  var minutes = (latest[0] - earlier[0]) / 60000;
  return { kn: distM(earlier[1], earlier[2], latest[1], latest[2]) / minutes * 60 / 1852, at: latest[0] };
}
function fmtBandMetres(m) {
  if (!Number.isFinite(m)) return '—';
  return m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m';
}
// The band is the safety surface, so it states only what it can stand behind:
// every cell falls back to an em dash rather than inventing a reading. It is
// app level and stays up while the watch is armed, an alarm is raised, or the
// anchor API cannot be read at all — a blind watch must not be a silent one.
function fmtWatchSince(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  var minutes = Math.floor(ms / 60000), hours = Math.floor(minutes / 60);
  return hours + ':' + String(minutes % 60).padStart(2, '0');
}
function renderAnchorBand(t) {
  var snap = anchorWatch.snapshot, active = !!(snap && snap.on === true);
  var unknown = !snap || snap.on === null, reason = anchorWatch.reason || '';
  // A short landscape phone has no room for the band as a block: there the
  // blind state waits for the chart's status strip, while an armed watch or a
  // live alarm still takes the screen it needs.
  var shortScreen = window.matchMedia('(max-height:520px)').matches;
  var open = active || !el.alarmChip.hidden || (unknown && !shortScreen);
  if (!open && el.abRadiusRow && !el.abRadiusRow.hidden) setRadiusRow(false);
  el.anchorBand.classList.toggle('watch', active);
  el.anchorBand.classList.toggle('open', open);
  if (!open) return;
  var stale = anchorWatch.lastReceived === null || t - anchorWatch.lastReceived > 45000;
  var zone = snap && snap.zone, circle = !!(zone && zone.type === 'circle' && Number.isFinite(zone.radius));
  var dist = anchorDistance(), radius = circle ? zone.radius : null;
  var fix = boatFix(), from = snap && snap.position;
  var bearing = fix && from ? bearingTo(fix, from) : null;
  var drift = anchorDriftKn();
  var depth = depthM();
  el.abWatch.className = 'ab-watch' + (active ? '' : ' off') + (stale || S.sockState !== 'OPEN' ? ' stale' : '');
  el.abWatchLbl.textContent = unknown ? 'WATCH UNKNOWN'
    : S.sockState !== 'OPEN' ? 'WATCH OFFLINE' : stale ? 'WATCH STALE' : active ? 'WATCH' : 'WATCH OFF';
  var since = active && anchorWatch.since ? fmtWatchSince(t - anchorWatch.since) : '';
  el.abSince.textContent = since;
  el.abSince.hidden = !since;
  // Only em dashes and the reason: no coloured guesswork in a safety band.
  var put = function (node, text) { node.textContent = text; node.className = 'ab-v' + (text === '—' ? ' dim' : ''); };
  put(el.abFrom, fmtBandMetres(dist));
  put(el.abBoundary, circle && dist != null ? fmtBandMetres(Math.max(0, radius - dist)) : '—');
  put(el.abBearing, bearing == null ? '—' : Math.round(bearing) % 360 + '°');
  put(el.abDrift, drift ? drift.kn.toFixed(1) + ' kn' : '—');
  put(el.abDepth, depth == null ? '—' : depth.toFixed(1) + ' m');
  put(el.abSwing, circle && dist != null ? Math.round(Math.min(100, Math.max(0, dist / radius * 100))) + '%' : '—');
  put(el.abMax, Number.isFinite(snap && snap.max) ? fmtBandMetres(snap.max) : '—');
  el.abReason.textContent = unknown ? (reason || 'Anchor state unavailable') : reason;
  el.abReason.hidden = !el.abReason.textContent;
  var usable = anchorWatch.usable() && S.sockState === 'OPEN' && !unknown;
  el.abDisarmBtn.disabled = !(usable && active) || !!anchorWatch.pending;
  renderAnchorRadius();
}
// The radius row lives inside the band so it works in every layout, including
// full-chart mode where the chart's own anchor strip is gone.
function renderAnchorRadius() {
  if (el.abRadiusRow.hidden) return;
  var slider = el.abRadiusRange;
  slider.min = Math.min(1, Math.floor(radiusDraft)); slider.max = Math.max(100, Math.ceil(radiusDraft / 100) * 100); slider.step = '1';
  if (document.activeElement !== slider) slider.value = radiusDraft;
  el.abRadiusOut.textContent = Math.round(radiusDraft) + ' m';
  var may = mayApplyLegacyRadius();
  el.abRadiusApply.disabled = !may;
  el.abRadiusApply.hidden = !anchorWatch.snapshot || anchorWatch.snapshot.on !== true;
  el.abRadiusNote.textContent = !may
    ? 'Draft only: this Signal K has no confirmed atomic anchor-update guard.'
    : '';
}
function renderServerNavigation(t) {
  var snap = anchorWatch.snapshot, known = snap && snap.on !== null;
  var stale = anchorWatch.lastReceived === null || t - anchorWatch.lastReceived > 45000;
  var active = snap && snap.on, circle = active && snap.zone && snap.zone.type === 'circle';
  var count = recordedTracks.segments.reduce(function (n, segment) { return n + segment.length; }, 0);
  var oldTracks = recordedTracks.source !== 'SignalK' || !recordedTracks.loadedAt || t - recordedTracks.loadedAt > 45000;
  $('tracksStatus').textContent = recordedTracks.loading && !recordedTracks.loadedAt ? 'Tracks: loading…'
    : recordedTracks.source === 'unavailable' ? 'SignalK tracks unavailable'
    : (oldTracks ? 'Cached tracks' : 'SignalK tracks') + ' · ' + count + ' points · ' + fmtWin(cfg.windowMin);
  $('tracksStatus').title = recordedTracks.error || (recordedTracks.loadedAt ? 'Fetched ' + new Date(recordedTracks.loadedAt).toLocaleString() : 'Waiting for the own-vessel identity');
  $('anchorStatus').textContent = !known ? 'Anchor: UNKNOWN' : 'SignalK anchor: ' + (active ? 'ON' : 'OFF') +
    (active ? ' · ' + (snap.zone ? snap.zone.type : 'invalid zone') + (!snap.position ? ' · anchor position unavailable' : '') : '') + (stale ? ' · stale' : '') + (S.sockState !== 'OPEN' ? ' · disconnected' : '');
  // The band already states the watch and, when the API is missing, the one
  // short reason; repeating either here is the duplicated line this replaced.
  $('tracksStatus').hidden = !recordedTracks.error && !oldTracks;
  var bandUp = el.anchorBand.classList.contains('open');
  var unverified = active && (!snap.notification || !snap.zone || !snap.position || stale || S.sockState !== 'OPEN');
  $('anchorStatus').hidden = bandUp || (!!known && !stale && S.sockState === 'OPEN' && !unverified);
  if (unverified) $('anchorStatus').textContent += ' · alarm status unverified';
  $('anchorMessage').textContent = anchorWatch.message || (snap && snap.notification && snap.notification.message) || (!bandUp ? anchorWatch.reason || '' : '');
  $('anchorMessage').hidden = !$('anchorMessage').textContent || /^watching[ .…]*$/i.test($('anchorMessage').textContent);
  var usable = anchorWatch.usable() && S.sockState === 'OPEN', pending = !!anchorWatch.pending;
  var label = pending ? 'ANCHOR PENDING…' : !known ? 'ANCHOR UNKNOWN' : active ? 'RAISE ANCHOR' : 'DROP ANCHOR';
  ['ancBtn', 'uwAncBtn'].forEach(function (id) { $(id).textContent = label; $(id).disabled = !usable || !active && !boatFix(); $(id).className = 'btn' + (active ? ' off' : ''); });
  var authority = previewAuthority();
  var previewAvailable = !!(active && authority.usable && authority.fix && authority.identity && authority.notification === 'normal');
  $('anchorPreviewBtn').hidden = !active || cfg.mapMode === 'underway';
  $('anchorPreviewBtn').disabled = !previewAvailable;
  $('menuBtn').disabled = !previewAvailable;
  var slider = $('radSlider');
  slider.min = Math.min(1, Math.floor(radiusDraft)); slider.max = Math.max(100, Math.ceil(radiusDraft / 100) * 100); slider.step = '1';
  if (document.activeElement !== slider) slider.value = radiusDraft;
  slider.disabled = !usable || active && (!circle || !previewAvailable || !!manualAnchor.draft);
  $('anchorApply').hidden = !active || !circle;
  $('anchorApply').disabled = !mayApplyLegacyRadius();
  $('radLbl').textContent = active && !circle ? 'WATCH ZONE · ' + (snap.zone ? snap.zone.type.toUpperCase() : 'UNKNOWN')
    : (active ? 'RADIUS DRAFT' : 'NEXT DROP RADIUS') + ' · ' + radiusDraft + ' M';
  $('winLbl').textContent = 'TRACK · ' + fmtWin(cfg.windowMin);
  var warning = snap && snap.notification && /^(warn|alert|alarm|emergency)$/.test(snap.notification.state);
  var safety = [S.alarm || warning ? (snap.notification && snap.notification.message || 'ANCHOR ALARM') : '',
    S.posLost ? 'BOAT POSITION LOST' : '', active && stale ? 'ANCHOR STATE STALE' : '',
    unverified && !stale ? 'ANCHOR ALARM STATUS UNVERIFIED' : ''].filter(Boolean).join(' · ');
  el.alarmChip.hidden = !safety;
  if (safety) {
    if (el.alarmChip.dataset.safety !== safety) {
      el.alarmChip.dataset.safety = safety;
      el.alarmChip.innerHTML = icon('no-position', 20) + '<span class="ic-t">' + escXml(safety) + '</span>';
    }
  } else if (el.alarmChip.dataset.safety) {
    el.alarmChip.dataset.safety = '';
    el.alarmChip.innerHTML = '';
  }
  document.querySelectorAll('.scene-anchor-status').forEach(function (status) {
    status.hidden = !safety;
    if (status.textContent !== safety) status.textContent = safety;
  });
  if (!el.alarmChip.hidden && $('anchorMessage').textContent === el.alarmChip.textContent) $('anchorMessage').hidden = true;
  el.alarmBtns.hidden = !(S.alarm || warning);
  el.muteBtn.textContent = cfg.muted ? 'UNMUTE THIS DEVICE' : 'MUTE THIS DEVICE';
  renderAnchorBand(t);
}
function renderWatchSummary(underway, snapshot, fresh) {
  var title, value;
  if (underway) {
    var speed = numOr(dVal('sog'));
    title = 'Underway';
    value = fresh && !isStale('sog') && speed != null ? (speed * KN).toFixed(1) + ' kn' : '— kn';
  } else if (snapshot.on === null || !cfg.anchorSet) {
    title = 'Anchor';
    value = snapshot.on === null ? 'Unknown' : 'Up';
  } else {
    title = 'Anchor watch';
    var watchFresh = anchorWatch.lastReceived != null && Date.now() - anchorWatch.lastReceived <= 45000;
    value = fresh && !S.posLost && watchFresh && S.sockState === 'OPEN' && Number.isFinite(S.dist)
      ? S.dist.toFixed(1) + ' m' : '—';
    if (snapshot.zone) value += snapshot.zone.type === 'circle'
      ? ' of ' + snapshot.zone.radius + ' m' : ' · ' + snapshot.zone.type;
  }
  if ($('watchSummaryTitle').textContent !== title) $('watchSummaryTitle').textContent = title;
  if ($('watchSummaryValue').textContent !== value) $('watchSummaryValue').textContent = value;
}
function renderWatchZone(ppm) {
  var snapshot = anchorWatch.snapshot, zone = snapshot && snapshot.zone;
  var visible = cfg.anchorSet && cfg.anchor;
  var warning = snapshot && snapshot.notification && /^(warn|alert)$/.test(snapshot.notification.state);
  $('panG').dataset.watchLevel = S.alarm ? 'alarm' : warning ? 'warning' : 'normal';
  ['zoneF', 'zoneL', 'zoneShapeF', 'zoneShapeL'].forEach(function (id) { $(id).setAttribute('display', 'none'); });
  if (!visible) { el.ancG.setAttribute('display', 'none'); return; }
  el.ancG.removeAttribute('display');
  el.ancG.setAttribute('transform', 'translate(' + VB.cx + ' ' + VB.cy + ')');
  if (zone && zone.type === 'circle') {
    ['zoneF', 'zoneL'].forEach(function (id) { var e = $(id); e.setAttribute('cx', VB.cx); e.setAttribute('cy', VB.cy); e.setAttribute('r', zone.radius * ppm); e.removeAttribute('display'); });
  } else {
    var points = PalomaAnchor.zonePoints(zone);
    if (points) {
      var d = points.map(function (p, i) { return (i ? 'L' : 'M') + (VB.cx + p[0] * ppm).toFixed(2) + ',' + (VB.cy - p[1] * ppm).toFixed(2); }).join(' ') + ' Z';
      ['zoneShapeF', 'zoneShapeL'].forEach(function (id) { $(id).setAttribute('d', d); $(id).removeAttribute('display'); });
    }
  }
}
function renderRecordedTracks(t, a, PX, night) {
  var rendered = [], count = 0, cut = t - cfg.windowMin * 60000;
  var total = recordedTracks.segments.reduce(function (n, segment) { return n + segment.length; }, 0);
  var stride = Math.max(1, Math.ceil(total / 1500));
  if (a) recordedTracks.segments.forEach(function (rows, segmentIndex) {
    var valid = rows.filter(function (p) { return p[0] >= cut && p[0] <= t; });
    count += valid.length;
    var previous = null, current = null;
    for (var i = 0; i < valid.length; i = Math.min(i + stride, valid.length - 1)) {
      var p = valid[i], bucket = Math.min(TRK_BUCKETS - 1, Math.max(0, Math.floor((p[0] - cut) / (t - cut) * TRK_BUCKETS)));
      var xy = PX(toXY(p[1], p[2], a));
      if (!current || current.b !== bucket) { current = { b: bucket, segment: segmentIndex, pts: previous ? [previous] : [] }; rendered.push(current); }
      current.pts.push(xy); previous = xy;
      if (i === valid.length - 1) break;
    }
  });
  var pool = el.trkG.children;
  rendered.forEach(function (segment, i) {
    var pl = pool[i]; if (!pl) { pl = document.createElementNS(svgNS, 'polyline'); pl.setAttribute('class', 'trk'); el.trkG.appendChild(pl); }
    var f = (segment.b + .5) / TRK_BUCKETS;
    pl.setAttribute('points', segment.pts.join(' ')); pl.setAttribute('data-segment', segment.segment);
    pl.setAttribute('stroke', trkColor(f, night)); pl.setAttribute('stroke-width', (1.8 + 1.2 * f).toFixed(2)); pl.removeAttribute('display');
  });
  for (var j = rendered.length; j < pool.length; j++) { pool[j].setAttribute('display', 'none'); pool[j].removeAttribute('data-segment'); }
  return count;
}
setInterval(function () { if (S.sockState === 'OPEN' && !document.hidden) { anchorWatch.refresh(); if (!recordedTracks.loading) fetchRecordedTracks(); } }, 15000);

/* ---------- true wind ----------
 * Prefer the configured true-wind fields. If unavailable, derive from apparent plus the
 * boat's own motion. Speed through water is the correct reference (wind over
 * the water, not over the ground) but it is a paddle wheel and often stale, so
 * SOG stands in when it is.
 *
 * Masthead data is far too noisy to steer or draw a layline from, so samples
 * are averaged over 30 s: direction as a unit vector (so it wraps correctly
 * through north) and speed as a plain scalar mean (a vector mean would read low
 * in shifty wind, which is not what a speed readout should do).
 */
var twHist = [], TW_WIN_MS = 30000;
function trueWindRaw() {
  var measuredSpeed = numOr(dVal('trueWind')), measuredAngle = numOr(dVal('trueWindAngle'));
  if (measuredSpeed != null && measuredAngle != null && !isStale('trueWind') && !isStale('trueWindAngle'))
    return { tws: measuredSpeed, twa: measuredAngle * R2D };
  var aws = numOr(dVal('windSpd')), awa = numOr(dVal('windAng'));
  if (aws == null || awa == null || staleLevel('windSpd') > 1) return null;
  var bs = numOr(dVal('stw'));
  if (bs == null || staleLevel('stw') > 0) bs = numOr(dVal('sog'));
  if (bs == null) bs = 0;
  var x = aws * Math.sin(awa), y = aws * Math.cos(awa) - bs;
  return { tws: Math.hypot(x, y), twa: Math.atan2(x, y) * R2D };   // twa signed, rel. heading
}
function twSample(t) {
  var w = trueWindRaw();
  if (!w || S.hdg == null) return;
  var twd = ((S.hdg + w.twa) % 360 + 360) % 360, r = twd * D2R;
  twHist.push([t, w.tws * KN, Math.sin(r), Math.cos(r)]);
  while (twHist.length && t - twHist[0][0] > TW_WIN_MS) twHist.shift();
}
function trueWind() {
  var measuredSpeed = numOr(dVal('trueWind')), measuredAngle = numOr(dVal('trueWindAngle')), direction = numOr(dVal('trueWindDirection'));
  if (measuredSpeed != null && measuredAngle != null && direction != null && !isStale('trueWind') && !isStale('trueWindAngle') && !isStale('trueWindDirection'))
    return { tws: measuredSpeed * KN, twa: measuredAngle * R2D, twd: ((direction * R2D) % 360 + 360) % 360 };
  var n = twHist.length;
  if (!n) return null;
  var s = 0, sx = 0, sy = 0, i;
  for (i = 0; i < n; i++) { s += twHist[i][1]; sx += twHist[i][2]; sy += twHist[i][3]; }
  var twd = ((Math.atan2(sx, sy) * R2D) % 360 + 360) % 360;
  return {
    tws: s / n, twd: twd,
    twa: S.hdg == null ? null : ((twd - S.hdg + 540) % 360) - 180   // -180..180, + = starboard
  };
}

/* ---------- SignalK resources: routes, waypoints, active course ----------
 * Everything here goes through the standard v2 APIs, not a private store, so
 * routes made here show up in Freeboard-SK and on the plotter, and a route
 * activated in either place is the same active course everywhere:
 *
 *   GET/POST      /signalk/v2/api/resources/{routes|waypoints}
 *   GET/PUT/DELETE            .../{id}
 *   PUT  /signalk/v2/api/vessels/self/navigation/course/destination  {href|position}
 *   PUT                              .../course/activeRoute          {href, pointIndex, reverse}
 *   PUT                              .../course/activeRoute/nextPoint {value: +-1}
 *   DELETE                           .../course
 *
 * hrefs are the SignalK form "/resources/routes/<uuid>", which is what the
 * course API parses and what other clients publish.
 */
var RES = { routes: {}, waypoints: {}, course: null, courseAt: 0, t: 0, err: null, rev: 0 };
var RES_POLL_MS = 60000, COURSE_POLL_MS = 5000;
var COURSE_PATH = '/signalk/v2/api/vessels/self/navigation/course';
function resHref(kind, id) { return '/resources/' + kind + '/' + id; }
function hrefId(href) { return href ? String(href).split('/').pop() : null; }

/* Writes need a paired token; reads are anonymous on this server. */
function skHeaders(json) {
  var h = {};
  if (json) h['Content-Type'] = 'application/json';
  if (cfg.token) h.Authorization = 'Bearer ' + cfg.token;
  return h;
}
localCollectorHeaders = function () {
  return new URL(skUrl('/'), location.href).origin === location.origin ? skHeaders(false) : {};
};
function skWrite(method, path, body) {
  if (!cfg.token) return Promise.reject(new Error('not paired'));
  return fetch(skUrl(path), {
    method: method, headers: skHeaders(!!body),
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    if (!r.ok) return r.text().then(function (tx) { throw new Error('HTTP ' + r.status + ' ' + tx.slice(0, 120)); });
    return r.status === 204 ? null : r.json().catch(function () { return null; });
  });
}

// Guard against late reads from another connection or receiver identity.
var navReadEpoch = 0, navRequest = 0, resourcesApplied = 0, courseApplied = 0;
function resetNavReads() {
  navReadEpoch++;
  RES.course = null; RES.courseAt = 0; RES.routes = {}; RES.waypoints = {};
  RES.t = 0; RES.rev++;
  resourcePreview = null;
}
function readNavContext() {
  var epoch = navReadEpoch, identity = selfCtx, server = skUrl('');
  return function () { return epoch === navReadEpoch && identity === selfCtx && server === skUrl(''); };
}
function currentCourse() {
  return S.sockState === 'OPEN' && RES.courseAt && Date.now() - RES.courseAt < COURSE_POLL_MS * 3
    ? RES.course : null;
}
function loadResources() {
  var valid = readNavContext(), request = ++navRequest;
  return Promise.all([
    wxFetch(skUrl('/signalk/v2/api/resources/routes')).catch(function () { return {}; }),
    wxFetch(skUrl('/signalk/v2/api/resources/waypoints')).catch(function () { return {}; })
  ]).then(function (r) {
    if (!valid() || request < resourcesApplied) return;
    resourcesApplied = request;
    RES.routes = r[0] || {}; RES.waypoints = r[1] || {};
    RES.t = Date.now(); RES.rev++;
    if (!$('rteScrim').hidden) renderRouteList();
    scheduleRender(true);
  });
}
function loadCourse() {
  var valid = readNavContext(), request = ++navRequest;
  function accept(course) {
    if (!valid() || request < courseApplied) return;
    courseApplied = request;
    RES.course = course; RES.courseAt = course ? Date.now() : 0; RES.rev++;
    if (!$('rteScrim').hidden) renderRouteList();
    scheduleRender(true);
  }
  return wxFetch(skUrl(COURSE_PATH)).then(accept).catch(function () { accept(null); });
}
setInterval(function () { if (S.sockState === 'OPEN') loadResources().catch(function () {}); }, RES_POLL_MS);
setInterval(function () { if (S.sockState === 'OPEN') loadCourse(); }, COURSE_POLL_MS);

/* Coordinates out of a resource feature, as {lat,lon} — GeoJSON is [lon,lat]. */
function featPts(f) {
  var g = f && f.feature && f.feature.geometry;
  if (!g) return [];
  function point(c) {
    return Array.isArray(c) && Number.isFinite(c[0]) && Math.abs(c[0]) <= 180 &&
      Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 ? { lat: c[1], lon: c[0] } : null;
  }
  if (g.type === 'Point') { var p = point(g.coordinates); return p ? [p] : []; }
  if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
    var pts = g.coordinates.map(point);
    // Don't silently connect valid waypoints across malformed route geometry.
    return pts.some(function (p) { return !p; }) ? [] : pts;
  }
  return [];
}
function ptsToLineString(pts) {
  return pts.map(function (p) { return [+p.lon.toFixed(7), +p.lat.toFixed(7)]; });
}
function routeLength(pts) {
  var d = 0;
  for (var i = 1; i < pts.length; i++) d += distM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  return Math.round(d);
}

/* ---- writes: the same shapes the server already stores ---- */
function saveRoute(id, name, pts) {
  var body = {
    name: name || 'Route',
    description: '',
    distance: routeLength(pts),
    feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: ptsToLineString(pts) }, properties: {} }
  };
  return id ? skWrite('PUT', '/signalk/v2/api/resources/routes/' + id, body).then(function () { return id; })
            : skWrite('POST', '/signalk/v2/api/resources/routes', body).then(function (r) { return r && (r.id || hrefId(r.href)); });
}
function saveWaypoint(id, name, p) {
  var body = {
    name: name || 'Mark',
    description: '',
    feature: { type: 'Feature', geometry: { type: 'Point', coordinates: [+p.lon.toFixed(7), +p.lat.toFixed(7)] }, properties: {} }
  };
  return id ? skWrite('PUT', '/signalk/v2/api/resources/waypoints/' + id, body).then(function () { return id; })
            : skWrite('POST', '/signalk/v2/api/resources/waypoints', body).then(function (r) { return r && (r.id || hrefId(r.href)); });
}
function deleteResource(kind, id) { return skWrite('DELETE', '/signalk/v2/api/resources/' + kind + '/' + id); }

/* ---- the active course, shared with every other client ---- */
function activateRoute(id, reverse) {
  return skWrite('PUT', COURSE_PATH + '/activeRoute',
    { href: resHref('routes', id), pointIndex: 0, reverse: !!reverse }).then(loadCourse);
}
function activateWaypoint(id) {
  return skWrite('PUT', COURSE_PATH + '/destination', { href: resHref('waypoints', id) }).then(loadCourse);
}
function courseToPosition(p) {
  return skWrite('PUT', COURSE_PATH + '/destination',
    { position: { latitude: p.lat, longitude: p.lon } }).then(loadCourse);
}
function clearCourse() { return skWrite('DELETE', COURSE_PATH).then(loadCourse); }
function courseStep(delta) {
  return skWrite('PUT', COURSE_PATH + '/activeRoute/nextPoint', { value: delta }).then(loadCourse);
}
/* Where the server says we are going, if anywhere. */
function coursePoint(point) {
  var p = point && point.position;
  return p && Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
    Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180
    ? { lat: p.latitude, lon: p.longitude } : null;
}
function courseNext() { var course = currentCourse(); return coursePoint(course && course.nextPoint); }
function coursePrev() { var course = currentCourse(); return coursePoint(course && course.previousPoint); }
/* The leg after the active waypoint, for the rail's "then …" line. Only a
 * server course carries a following leg; a local mark does not. The waypoint's
 * name, when one of the saved marks sits on that point, is preferred over the
 * positional "WP<n>" fallback. */
function courseFollowing() {
  var course = currentCourse();
  if (!course || !course.activeRoute) return null;
  var route = RES.routes[hrefId(course.activeRoute.href)];
  if (!route) return null;
  var pts = featPts(route);
  if (pts.length < 2) return null;
  if (course.activeRoute.reverse) pts = pts.slice().reverse();
  var next = coursePoint(course.nextPoint);
  if (!next) return null;
  var i = -1;
  for (var n = 0; n < pts.length; n++) {
    if (Math.abs(pts[n].lat - next.lat) < 1e-6 && Math.abs(pts[n].lon - next.lon) < 1e-6) { i = n; break; }
  }
  if (i < 0 || i + 1 >= pts.length) return null;
  var after = pts[i + 1], name = 'WP' + (i + 2);
  Object.keys(RES.waypoints).forEach(function (id) {
    var mark = RES.waypoints[id], p = featPts(mark)[0];
    if (p && Math.abs(p.lat - after.lat) < 3e-4 && Math.abs(p.lon - after.lon) < 3e-4) name = mark.name || name;
  });
  return { name: name, distance: distM(next.lat, next.lon, after.lat, after.lon) };
}

/* ---------- pairing (device access request) ----------
 * Reads are anonymous but every write is rejected, so the iPad asks the server
 * for its own token and the request is approved once in the admin UI. */
/* Accept a token wherever the server chose to put it. An already-approved
 * clientId can come back approved on the POST itself, without ever going
 * pending. */
function pairTokenFrom(j) {
  var ar = (j && (j.accessRequest || j.data)) || {};
  return ar.token || (j && j.token) || null;
}
function pairRequest() {
  var id = cfg.clientId || (cfg.clientId = 'aw-' + Math.random().toString(36).slice(2, 10));
  saveCfg();
  return fetch(skUrl('/signalk/v1/access/requests'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: id, description: 'ANCHOR//WATCH iPad (' + cfg.boatName + ')' })
  }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
    var tok = pairTokenFrom(j);
    if (tok) { cfg.token = tok; cfg.pairHref = null; saveCfg(); return 'APPROVED'; }
    if (!j.href) throw new Error(j.message || 'server refused the request');
    cfg.pairHref = j.href; saveCfg();
    return 'PENDING';
  });
}
/* Resolves to APPROVED / PENDING / DENIED / GONE.
 * GONE matters: pending requests live only in the server's memory, so a
 * SignalK restart between asking and approving loses the request even though
 * the device itself was approved and saved. Silently reporting PENDING forever
 * is exactly the trap that wasted time on 2026-07-28 — say it, and re-ask. */
function pairPoll() {
  if (!cfg.pairHref) return Promise.resolve('GONE');
  return fetch(skUrl(cfg.pairHref), { headers: { Accept: 'application/json' } })
    .then(function (r) {
      if (r.ok) return r.json();
      // A forgotten request answers 500 with a plain-text "not found", not 404
      // (verified against signalk-server 2.27.0). Treating that as an error is
      // what left the UI stuck on WAITING with nothing to explain it.
      return r.text().then(function (tx) {
        if (r.status === 404 || /not found/i.test(tx)) return null;
        throw new Error('HTTP ' + r.status + ' ' + tx.slice(0, 80));
      });
    })
    .then(function (j) {
      if (!j) { cfg.pairHref = null; saveCfg(); return 'GONE'; }
      var tok = pairTokenFrom(j);
      if (tok) { cfg.token = tok; cfg.pairHref = null; saveCfg(); return 'APPROVED'; }
      if (j.state === 'COMPLETED') {
        var perm = ((j.accessRequest || j.data) || {}).permission;
        cfg.pairHref = null; saveCfg();
        // completed and approved but no token means the request outlived its
        // token; asking again with the same clientId is the way back
        return perm === 'APPROVED' ? 'GONE' : (perm || 'DENIED');
      }
      return 'PENDING';
    });
}

/* ---------- learned tacking angle ----------
 * There is no polar table on the server and no way to guess one honestly, so
 * the boat's own upwind angles are recorded as she is sailed. Only genuine
 * beating counts: engine off, |TWA| in a plausible upwind band, actually
 * moving, and settled on one heading for a minute — which excludes tacks,
 * motoring and drifting, all of which would drag the number the wrong way.
 *
 * Stored as a per-degree histogram rather than a sample list, so it is bounded
 * however long the boat sails, and halved when it gets large so the last few
 * seasons matter more than the first. The angle used is the 25th percentile:
 * the tight end of what she really does, without chasing a single lucky puff.
 * Until a bucket has TACK_MIN_SAMPLES it falls back to the SETUP default, and
 * the debug tab shows exactly what has been learned so far.
 */
var TACK_MIN = 25, TACK_MAX = 60;          // degrees of |TWA| that count as beating
var TACK_BINS = TACK_MAX - TACK_MIN + 1;
var TWS_EDGES = [8, 14, 20];               // kn: bucket 0 is <8, 3 is >=20
var TACK_MIN_SAMPLES = 30, TACK_PCTL = 0.25, TACK_HALVE_AT = 4000;
var TACK_SAMPLE_MS = 10000;                // 1 Hz would just weight long tacks

var polar = LS.get('aw.shared.polar', null);
if (!polar || !polar.h || polar.h.length !== 4) {
  polar = { h: [[], [], [], []], n: [0, 0, 0, 0] };
  for (var pb = 0; pb < 4; pb++) for (var pi2 = 0; pi2 < TACK_BINS; pi2++) polar.h[pb][pi2] = 0;
}
var polarDirty = false, polarLastT = 0;
var tackRef = { hdg: null, since: 0 };

function twsBucket(kn) {
  for (var i = 0; i < TWS_EDGES.length; i++) if (kn < TWS_EDGES[i]) return i;
  return TWS_EDGES.length;
}
function twsBucketLabel(b) {
  return b === 0 ? '<' + TWS_EDGES[0] + ' KN'
    : b === TWS_EDGES.length ? TWS_EDGES[b - 1] + '+ KN'
    : TWS_EDGES[b - 1] + '-' + TWS_EDGES[b] + ' KN';
}
function headingSteady(t) {
  if (S.hdg == null) { tackRef.hdg = null; return false; }
  if (tackRef.hdg == null || Math.abs(((S.hdg - tackRef.hdg + 540) % 360) - 180) > 12) {
    tackRef.hdg = S.hdg; tackRef.since = t; return false;
  }
  return t - tackRef.since > 60000;
}
function tackSample(t) {
  if (t - polarLastT < TACK_SAMPLE_MS) return;
  var tw = trueWind();
  if (!tw || tw.twa == null) return;
  var a = Math.abs(tw.twa);
  if (a < TACK_MIN || a > TACK_MAX) return;
  var sog = numOr(dVal('sog'));
  if (sog == null || sog * KN < 1.5) return;                 // drifting proves nothing
  var rpm = numOr(dVal('rpm'));
  if (rpm != null && staleLevel('rpm') === 0 && rpm * 60 > 100) return;   // motor-sailing
  if (!headingSteady(t)) return;                             // mid-tack, or wandering
  polarLastT = t;
  var b = twsBucket(tw.tws);
  polar.h[b][Math.round(a) - TACK_MIN]++;
  polar.n[b]++;
  if (polar.n[b] > TACK_HALVE_AT) {                          // forget slowly
    var tot = 0, i;
    for (i = 0; i < TACK_BINS; i++) { polar.h[b][i] = Math.floor(polar.h[b][i] / 2); tot += polar.h[b][i]; }
    polar.n[b] = tot;
  }
  polarDirty = true;
}
/* {deg, learned, n} — what angle to lay out, and whether it was earned. */
function tackAngle(tws) {
  var b = twsBucket(tws == null ? 0 : tws);
  var n = polar.n[b];
  if (n >= TACK_MIN_SAMPLES) {
    var target = n * TACK_PCTL, acc = 0, i;
    for (i = 0; i < TACK_BINS; i++) {
      acc += polar.h[b][i];
      if (acc >= target) return { deg: TACK_MIN + i, learned: true, n: n };
    }
  }
  return { deg: cfg.tackAngle || 45, learned: false, n: n };
}
function savePolar() { LS.set('aw.shared.polar', polar); polarDirty = false; }

/* ---------- steering to a mark ---------- */
function bearingTo(from, to) {
  var d = localMetres(to.lat, to.lon, from);
  return ((Math.atan2(d.x, d.y) * R2D) % 360 + 360) % 360;
}
function fmtDist(m) {
  var nm = m / 1852;
  if (nm >= 0.1) return nm.toFixed(nm < 10 ? 2 : 1) + ' nm';
  return Math.round(m) + ' m';
}

/* ---------- SignalK connection ---------- */
var pathMap = window.PalomaStream.indexBindings(BoatProfile.bindings);
var streamIdentityKnown = false;
var sockStarted = 0, sockLastDelta = 0;
var STREAM_HANDSHAKE_MS = 15000, STREAM_SILENT_MS = 30000, STREAM_QUIET_MS = 120000, STREAM_RESUME_MS = 12000;
var transport = window.PalomaStream.createSignalKStream(pathMap.keys(), {
  url: skWsUrl,
  connecting: function () {
    sockStarted = Date.now(); sockLastDelta = 0;
    streamIdentityKnown = false; S.sockState = 'CONNECTING'; resetNavReads();
  },
  opened: streamOpened,
  message: receivePacket,
  closed: function () { S.sockState = 'CLOSED'; resetNavReads(); scheduleRender(true); }
});
function connect() { transport.connect(); }

// An apparently OPEN connection can stop receiving data without a close event.
function streamAge() { return Date.now() - Math.max(sockStarted, sockLastDelta); }
function ensureStream() {
  var sock = transport.socket;
  // Missing or closing sockets are handled by the transport's close retry.
  if (sock && sock.readyState <= WebSocket.OPEN && streamAge() > STREAM_RESUME_MS) connect();
}
setInterval(function () {
  var sock = transport.socket;
  if (document.hidden || !sock) return; // Resume checks the link when visible again.
  if ((sock.readyState === WebSocket.CONNECTING && streamAge() > STREAM_HANDSHAKE_MS) ||
      (sock.readyState === WebSocket.OPEN && streamAge() > (sockLastDelta ? STREAM_SILENT_MS : STREAM_QUIET_MS))) connect();
}, 5000);
window.addEventListener('online', ensureStream);
window.addEventListener('pageshow', function (e) { if (e.persisted) ensureStream(); });

function skWsUrl() {
  var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  return proto + cfg.skHost + '/signalk/v1/stream?subscribe=none';
}
function skUrl(path) {
  return (location.protocol === 'https:' ? 'https://' : 'http://') + cfg.skHost + path;
}

function streamOpened() {
  S.sockState = 'OPEN';
  AIS = Object.create(null); aisInfo = Object.create(null); aisRev++;
  if(selfCtx)refreshPaloma();
  anchorWatch.refresh();
  fetchRecordedTracks();
  aisNames();
  // the pi is back, so ask again whether the chart cache came back with it
  probeChartCache();
  loadChartLayer();
}
function receivePacket(d) {
  if (d.self && !d.updates) {   // hello message: remember own context for AIS filtering
    var previousIdentity = selfCtx || LS.get(trackIdentityKey(), null);
    selfCtx = d.self.indexOf('vessels.') === 0 ? d.self : 'vessels.' + d.self;
    if (previousIdentity !== selfCtx) resetNavReads();
    streamIdentityKnown = true;
    if (previousIdentity && previousIdentity !== selfCtx) {
      AIS = Object.create(null); aisInfo = Object.create(null); aisRev++;
      forgetBoatFix(); anchorOverlays.reset();resetEquipmentReadings(); recordedTracks.reset(); anchorWatch.reset(); anchorWatch.refresh(); }
    refreshPaloma(); loadResources(); loadCourse();
    if (selfCtx !== 'vessels.self') { LS.set(trackIdentityKey(), selfCtx); fetchRecordedTracks(); }
    return;
  }
  if (!d.updates) return;
  var t = Date.now();
  S.lastDelta = sockLastDelta = t;
  PERF.deltas++;
  (d.updates || []).forEach(function (u) { PERF.values += (u.values || []).length; });
  if (typeof d.context === 'string' && d.context.indexOf('vessels.') === 0 && d.context !== 'vessels.self') {
    // A wildcard vessel delta can beat a new stream's hello. It is not your
    // boat unless it matches the confirmed context for this connection.
    if (!streamIdentityKnown) return;
    if (d.context !== selfCtx) { aisDelta(d, t); return; }
  }
  d.updates.forEach(function (u) {
    (u.values || []).forEach(function (v) {
      if (v.path.indexOf('navigation.anchor.') === 0 || v.path === 'notifications.navigation.anchor') {
        anchorWatch.observe(v.path, v.value, Date.parse(u.timestamp), String(u.$source || (u.source && u.source.label) || ''));
      }
      var keys = pathMap.get(v.path);
      if (!keys) { OTHER[v.path] = { v: v.value, t: t }; return; }
      keys.forEach(function (k) {
        var source = String(u.$source || (u.source && u.source.label) || '');
        var stamp = Date.parse(u.timestamp);
        if (!Paloma.accept(k, source) || !isFinite(stamp) || stamp > t + 5000 ||
            (D[k] && stamp < D[k].t)) return;
        D[k] = { v: v.value, t: stamp, received: t, source: source };
        if (v.value == null) return;
        if (k === 'windSpd') {
          var kn = numOr(v.value);
          if (kn != null) {
            kn *= KN;
            if (S.gust == null || kn > S.gust) S.gust = kn;
            // Ten minutes is the window a "gust" reading means on the rail.
            gustWindow.push([t, kn]);
            while (gustWindow.length && t - gustWindow[0][0] > 600000) gustWindow.shift();
            var bw = hourBucket(t);
            if (kn > bw.g) { bw.g = kn; hbDirty = true; }
          }
        } else if (k === 'windAng') {
          var wa = numOr(v.value);   // radians; vector-sum for the hourly mean direction
          if (wa != null) { var ba = hourBucket(t); ba.sx += Math.sin(wa); ba.sy += Math.cos(wa); ba.n++; hbDirty = true; }
        } else if (k === 'sog') {
          // Mean SOG per hour, for the COURSE card's 24 h line.
          var skn = numOr(v.value);
          if (skn != null) { var bp = hourBucket(t); bp.ps = (bp.ps || 0) + skn * KN; bp.pn = (bp.pn || 0) + 1; hbDirty = true; }
        } else if (k === 'depth') {
          var dm = numOr(v.value);
          if (dm != null) { var bd = hourBucket(t); bd.ds += dm; bd.dn++; hbDirty = true; }
        } else if (k === 'soc') {
          // Record the primary SOC in the local hourly history.
          var sv = bankSoc();
          if (sv != null) { var bs = hourBucket(t); bs.ssS = (bs.ssS || 0) + sv; bs.ssN = (bs.ssN || 0) + 1; hbDirty = true; }
        } else if (k === 'pos' && PalomaAIS.coordinate(v.value.latitude, v.value.longitude)) {
          // ignore leftovers from the retired iPad-GPS exporter still cached
          // on the server, so "boat GPS" really means the instruments
          var sl = String(u.$source || (u.source && u.source.label) || '');
          if (sl.indexOf('ipad-gps') === -1) S.skPos = { lat: v.value.latitude, lon: v.value.longitude, t: stamp };

        }
      });
    });
  });
}

/* Slow-changing values may predate the stream subscription. Never re-date them. */
function refreshPaloma() {
  var server = skUrl(''), identity = selfCtx, stream = transport.socket;
  var before = Object.assign({}, D);
  return wxFetch(skUrl('/signalk/v1/api/vessels/self')).then(function (tree) {
    if (stream !== transport.socket || server !== skUrl('') || identity !== selfCtx) return;
    var now = Date.now();
    PATH_DEFS.forEach(function (entry) {
      var path = pathFor(entry.key);
      if (!path) return;
      var node = path.split('.').reduce(function (value, part) { return value && value[part]; }, tree);
      var selected = Paloma.snapshot(entry.key, node, now);
      if (selected && (!D[entry.key] || selected.t >= D[entry.key].t)) D[entry.key] = Object.assign(selected, { received: now });
      else if (!selected && D[entry.key] === before[entry.key]) delete D[entry.key];
    });
    var pos = D.pos;
    if (pos && pos.v && now - pos.t < FIX_FRESH_MS && PalomaAIS.coordinate(pos.v.latitude, pos.v.longitude)) {
      S.skPos = { lat: pos.v.latitude, lon: pos.v.longitude, t: pos.t };
    }
    renderBoatInfo(tree);
    wxMaybeRefresh();
    scheduleRender();
  }).catch(function () {});
}
setInterval(function () { if (transport.socket && S.sockState === 'OPEN') refreshPaloma(); }, 60000);

/* AIS static data (name, ship type) arrives over the stream only when the
 * target retransmits it — minutes for class A, far longer for class B — so a
 * target picked up mid-passage would sit there labelled with its MMSI. The REST
 * tree already holds everything the server has ever heard, so take a snapshot
 * on connect and periodically after. */
var aisRev = 0;     // bumped whenever a target moves or is named, to gate redraws
var aisInfo = Object.create(null);   // context -> {name, type}; consulted when a target first appears
function aisNames() {
  var stream = transport.socket;
  wxFetch(skUrl('/signalk/v1/api/vessels')).then(function (j) {
    if (stream !== transport.socket) return;
    for (var key in j) {
      var v = j[key];
      // the REST tree is keyed on the bare urn
      // while delta contexts carry the "vessels." prefix — match the latter
      var ctx = key.indexOf('vessels.') === 0 ? key : 'vessels.' + key;
      var rec = { name: v.name ? String(v.name).trim().slice(0,80) : null, type: null };
      var ty = v.design && v.design.aisShipType && v.design.aisShipType.value;
      if (ty && ty.name) rec.type = String(ty.name).slice(0,80);
      if (!rec.name && !rec.type) continue;
      aisInfo[ctx] = rec;
      var a = AIS[ctx];
      if (a) { if (rec.name) a.name = rec.name; if (rec.type) a.type = rec.type; }
    }
    aisHtml = null; aisRev++;   // force the overlay to repaint with the new labels
  }).catch(function () {});
}
// only worth re-fetching while something on screen is still unlabelled — the
// whole vessels tree is a few hundred KB in a busy anchorage
setInterval(function () {
  if (S.sockState !== 'OPEN') return;
  for (var k in AIS) if (!AIS[k].name) { aisNames(); return; }
}, 300000);

/* ---------- AIS ingest (deltas whose context is another vessel) ---------- */
function aisDelta(d, t) {
  var a = AIS[d.context];
  if (!a) {
    var mmsi = d.context.slice(d.context.lastIndexOf(':') + 1, d.context.lastIndexOf(':') + 33);
    var known = aisInfo[d.context] || {};
    a = AIS[d.context] = { label: mmsi, name: known.name, type: known.type };
  }
  if (PalomaAIS.ingest(a, d.updates, t)) { aisRev++; scheduleRender(true); }
}

/* ---------- iPad GPS ---------- */
function startGps() {
  if (!('geolocation' in navigator)) { S.gpsErr = 'unsupported'; return; }
  var onFix = function (p) {
    S.gps = {
      lat: p.coords.latitude, lon: p.coords.longitude,
      acc: p.coords.accuracy,
      sog: p.coords.speed, cog: p.coords.heading,
      t: Date.now(),                       // when the provider asserted this position
      fixT: p.timestamp || Date.now()      // when the fix was actually taken
    };
    S.gpsErr = null;
  };
  var onErr = function (err) {
    S.gpsErr = (err && err.code === 1 ? 'denied' : 'no fix') + (err && err.message ? ': ' + err.message : '');
  };
  var watchId = null;
  var startWatch = function () {
    if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch (e) {} }
    watchId = navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  };
  startWatch();
  // iOS fires watchPosition only when the position changes — at anchor that can be
  // rarely, which would let the iPad fix go stale and the app fall back to the boat
  // GPS. Nudge with getCurrentPosition, and restart the watch if it stays silent
  // (a new watch always reports the current position immediately).
  setInterval(function () {
    var t = Date.now();
    if (S.gps && t - S.gps.t < 5000) return;
    // maximumAge lets throttled providers re-assert their cached fix instead of timing out
    navigator.geolocation.getCurrentPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 25000, timeout: 8000 });
    if (!S.gps || t - S.gps.t > 20000) startWatch();
  }, 5000);
}

/* ---------- siren (WebAudio; unlocked by first touch on iOS) ---------- */
var audioCtx = null, sir = null;
function ensureAudio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
}
document.addEventListener('pointerdown', ensureAudio);

function startSiren() {
  if (sir) return;
  ensureAudio();
  if (!audioCtx || audioCtx.state !== 'running') return;
  var o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'square'; g.gain.value = .12;
  o.connect(g); g.connect(audioCtx.destination); o.start();
  var sweep = function () {
    var t = audioCtx.currentTime;
    o.frequency.setValueAtTime(620, t);
    o.frequency.linearRampToValueAtTime(980, t + .38);
    o.frequency.linearRampToValueAtTime(620, t + .76);
  };
  sweep();
  sir = { o: o, g: g, timer: setInterval(sweep, 800) };
}
function stopSiren() {
  if (!sir) return;
  clearInterval(sir.timer);
  try { sir.o.stop(); } catch (e) {}
  try { sir.g.disconnect(); } catch (e) {}
  sir = null;
}

/* ---------- worldwide tide predictions, refreshed hourly ----------
 * Datum cancels against the live below-keel depth: only predicted differences
 * contribute to the 24-hour depth envelope. */
var WX_REFRESH_MS = 3600000;

var WX = LS.get('aw.shared.wx', {});   // {t, tide, wind, forecast, meteo} — cached so the page paints on reload
if (typeof WX !== 'object' || !WX) WX = {};
if (WX.tide && WX.tide.provider !== 'openwaters') WX.tide = null;
delete WX.wind; delete WX.forecast; delete WX.meteo;
var wxRev = 1;                  // bumped on any data change; render rebuilds when it moves
var wxBusy = false, wxInflight = null;

/* Every one of these is a remote service on a boat's internet connection, and
 * fetch() has no timeout of its own: one unreachable provider used to leave the
 * whole refresh pending forever, so WX.t never advanced and the UPDATED chip sat
 * on NEVER with no way to tell that from "still trying". Give each request a
 * deadline so the others can still land and the refresh button can report. */
var WX_TIMEOUT_MS = 20000;
function wxFetch(url, opts, ms) {
  var o = opts || {};
  var ctl = typeof AbortController === 'function' ? new AbortController() : null;
  if (ctl) { o = Object.assign({}, o, { signal: ctl.signal }); }
  var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || WX_TIMEOUT_MS);
  return fetch(url, o).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) { clearTimeout(timer); return j; },
          function (e) { clearTimeout(timer); throw e; });
}
function wxPos() {
  // boat (SignalK) position first — station picking should follow the vessel,
  // not the iPad or a stale anchor point
  if (S.skPos && Date.now() - S.skPos.t < FIX_FRESH_MS) return { lat: S.skPos.lat, lon: S.skPos.lon };
  if (S.cur) return S.cur;
  if (cfg.anchorSet && cfg.anchor) return cfg.anchor;
  // last resort: wherever we were last. A boat with a dead GPS is still in the
  // same bay, so the nearest tide station has not changed.
  return cfg.lastPos ? { lat: cfg.lastPos.lat, lon: cfg.lastPos.lon } : null;
}
/* --- Open Waters worldwide station tides; no extrapolated synthetic curve --- */
var tidesProvider = PalomaTides.create({cache:{get:function(k,d){return LS.get('aw.shared.'+k,d);},set:function(k,v){LS.set('aw.shared.'+k,v);}}});
function seriesAt(series,t){return PalomaTides.seriesAt(series,t);}
function refreshTide(p) {
  return tidesProvider.load(p).then(function(value){
    var current=wxPos();
    if(!current||distM(current.lat,current.lon,p.lat,p.lon)>10000)return;
    WX.tide=value?Object.assign(value,{provider:'openwaters'}):null;wxRev++;
    if(!value)throw Error('No usable nearby tide station or prediction coverage');
  });
}

// Only tides remain after removing the weather page.
function refreshWx() {
  if (wxBusy) return wxInflight || Promise.resolve();
  var p = wxPos();
  if (!p) return Promise.reject(new Error('no position'));
  wxBusy = true;
  wxInflight = refreshTide(p).then(function () {
    WX.t = Date.now(); WX.pos = {lat:p.lat,lon:p.lon}; WX.err = {};
    LS.set('aw.shared.wx',WX); wxRev++; scheduleRender();
  }).catch(function(e) { WX.err = {tide:String(e)}; throw e; }).finally(function() { wxBusy=false;wxInflight=null; });
  return wxInflight;
}
// refresh when due, when there is no usable cache yet, or when the boat has
// moved well away from where the stations were last picked (underway)
function wxMaybeRefresh() {
  var p = wxPos();
  var moved = p && WX.pos && distM(WX.pos.lat, WX.pos.lon, p.lat, p.lon) > 10000;
  if (moved || !WX.pos || Date.now() - (WX.t || 0) > WX_REFRESH_MS - 30000) {
    refreshWx().catch(function () {});   // background retries stay silent
  }
}
setInterval(wxMaybeRefresh, 60000);

/* ---------- history trends (SignalK History API — InfluxDB on the Pi) ----------
 * The signalk-to-influxdb2 plugin records every path server-side at 10 s
 * resolution, so trends survive the iPad app being closed. Recording outages remain gaps. The same
 * origin that serves this app exposes:
 *   GET /signalk/v2/api/history/values?paths=…&from=…&to=…&resolution=<sec>
 * returning per-bucket averages; columns are matched by values[].path (never
 * by request order). Fetched on page entry / window change / refresh, not polled. */
var HIST_WINS = { '24h': 86400000, '3d': 259200000, '7d': 604800000 };
var HIST_KEYS = ['soc', 'epochSoc', 'volt', 'power', 'inverterW', 'itemp', 'hum', 'otemp', 'ohum', 'wtemp', 'solarW', 'loadW', 'engineChargeW', 'charger1W', 'charger2W', 'charger1V', 'charger1A', 'charger2V', 'charger2A'];
var HIST = { win: '24h', series: {}, from: 0, to: 0, loadedAt: 0, busy: false, err: false, rev: 0, analysis: null };
var histInflight = null, histKickAt = 0;
function histQuery(paths, fromMs, toMs, resSec) {
  if (!paths.length) return Promise.resolve({});
  var url = skUrl('/signalk/v2/api/history/values?paths=' + encodeURIComponent(paths.map(function (path) { return path + ':average'; }).join(',')) +
    '&from=' + new Date(fromMs).toISOString() + '&to=' + new Date(toMs).toISOString() +
    '&resolution=' + resSec + '&provider=signalk-to-influxdb2&context=vessels.self&sourcePolicy=all');
  return wxFetch(url).then(function (j) {
    if (!j || !Array.isArray(j.values) || !Array.isArray(j.data)) throw new Error('Invalid history response');
    var columns = {};
    j.values.forEach(function (value, i) {
      if (typeof value.path !== 'string' || value.method !== 'average') return;
      HIST_KEYS.filter(key => pathFor(key) === value.path).forEach(function (key) {
        const required = BoatProfile.bindings[key].source || D[key]?.source;
        const matching = j.values.filter(v => v.path === value.path && v.method === 'average');
        if (required ? value.$source !== required : matching.length !== 1) return;
        columns[key] = j.data.map(row => [Date.parse(row[0]), numOr(row[i + 1])])
          .filter(point => Number.isFinite(point[0]));
      });
    });
    return columns;
  });
}
function histFetch() {
  if (HIST.busy) return histInflight || Promise.resolve();
  var to = Date.now(), from = PalomaEnergy.dayStart(to) - 7 * 86400000;
  HIST.busy = true; HIST.err = false; HIST.rev++;
  histInflight = histQuery(Array.from(new Set(HIST_KEYS.map(pathFor).filter(Boolean))), from, to, 300).then(function (columns) {
    var series = {};
    HIST_KEYS.forEach(function (key) { series[key] = columns[key] || []; });
    series.houseLoadW = PalomaEnergy.consumptionSeries(series);
    HIST.series = series; HIST.from = from; HIST.to = to; HIST.loadedAt = Date.now();
    HIST.analysis = PalomaEnergy.analyse({ from: from, to: to, resolutionMs: 300000,
      production: series.solarW, consumption: series.houseLoadW, batteryPower:series.power, soc:series.soc, engineCharging: series.engineChargeW, generatorCharging: PalomaEnergy.chargingSeries(series) }, to);
    HIST.busy = false; histInflight = null; HIST.rev++; scheduleRender();
  }).catch(function () {
    HIST.busy = false; HIST.err = true; HIST.analysis = null; HIST.series = {};
    histInflight = null; HIST.rev++; scheduleRender();
  });
  return histInflight;
}
function histMaybeFetch(force) {
  if (force || !HIST.loadedAt || Date.now() - HIST.loadedAt > 300000) histFetch();
}
setInterval(function () { if (curPage === PAGE_BATT) histMaybeFetch(false); }, 60000);

function fmtClock24(ms) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

/* ---------- burn-in guard ----------
 * The app is displayed 24/7; OLED iPads (Pro M4+) can burn in and LCDs can get
 * image persistence from a static UI. Orbit the whole UI by ±2px, one step per
 * minute — invisible to the eye (it sits inside the screen padding) but keeps
 * every hard edge, label and chart axis moving over the pixels underneath. */
var SHIFT_PATH = [[0, 0], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0], [-2, -2], [0, -2], [2, -2]];
var shiftI = 0;
setInterval(function () {
  shiftI = (shiftI + 1) % SHIFT_PATH.length;
  var s = SHIFT_PATH[shiftI];
  document.getElementById('app').style.transform = 'translate(' + s[0] + 'px,' + s[1] + 'px)';
}, 60000);

/* ---------- wake lock (keep iPad screen on while watching) ---------- */
function getLock() {
  if (!('wakeLock' in navigator)) return;
  navigator.wakeLock.request('screen').catch(function () {});
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') {
    getLock(); flushStores();
    ensureStream();
    wxMaybeRefresh();
    anchorWatch.refresh(); fetchRecordedTracks();
    if (curPage === PAGE_BATT) histMaybeFetch(false);   // reopened on the trends page
  }
});

/* ---------- main tick (1 Hz) ---------- */
function tick() {
  var t = Date.now();
  S.now = new Date();

  // position: the selected source first (tap the GPS chip to toggle), the other
  // as fallback so the watch never goes blind — never simulated
  var ipadFix = S.gps && t - S.gps.t < GPS_FRESH_MS ? { lat: S.gps.lat, lon: S.gps.lon, src: 'IPAD' } : null;
  var skFix = S.skPos && t - S.skPos.t < FIX_FRESH_MS ? { lat: S.skPos.lat, lon: S.skPos.lon, src: 'SK' } : null;
  var fix = cfg.posSrc === 'sk' ? (skFix || ipadFix) : (ipadFix || skFix);

  if (fix) {
    S.cur = { lat: fix.lat, lon: fix.lon };
    S.posSrc = fix.src;
    S.lastFixT = t; S.hadFix = true;
    // remember where we were, persistently: with no fix at all the tide/weather
    // still need somewhere to pick stations from (throttled — this hits disk)
    var lp = cfg.lastPos;
    if (!lp || t - lp.t > 300000 || distM(lp.lat, lp.lon, fix.lat, fix.lon) > 100) {
      cfg.lastPos = { lat: fix.lat, lon: fix.lon, t: t };
      saveCfg();
    }
    var last = track[track.length - 1];
    var moved = last ? distM(last[1], last[2], fix.lat, fix.lon) : 1e9;
    var age = last ? t - last[0] : 1e9;
    if (!last || (age >= 5000 && moved > 2) || age >= 60000) {
      track.push([t, +fix.lat.toFixed(6), +fix.lon.toFixed(6)]);
      if (track.length > TRACK_MAX_PTS) track.splice(0, track.length - TRACK_MAX_PTS);
      trackDirty = true;
    }
  } else {
    S.posSrc = null;
  }

  // heading for the boat marker: headingTrue, else headingMagnetic + variation
  // (this boat only publishes magnetic), else iPad COG
  var hd = D.hdg && t - D.hdg.t < 10000 ? numOr(D.hdg.v) : null;
  if (hd == null && D.hdgM && t - D.hdgM.t < 10000) {
    var hm = numOr(D.hdgM.v);
    if (hm != null) {
      var mv = D.magVar && t - D.magVar.t < 600000 ? numOr(D.magVar.v) : null;
      hd = hm + (mv || 0);
    }
  }
  if (hd != null) S.hdg = ((hd * R2D) % 360 + 360) % 360;
  else if (fix && S.gps && S.gps.cog != null && !isNaN(S.gps.cog)) S.hdg = S.gps.cog;

  anchorWatch.tick();
  syncServerAnchor();
  S.posLost = !!(cfg.anchorSet && (!S.skPos || t - S.skPos.t > FIX_LOST_MS));
  var notification = anchorWatch.snapshot.notification;
  var audible = cfg.anchorSet && PalomaAnchor.wantsSound(notification) &&
    anchorWatch.lastReceived !== null && t - anchorWatch.lastReceived <= 45000 && !cfg.muted && t > S.snoozeUntil;
  if (audible) startSiren(); else stopSiren();

  twSample(t);
  if (t - PERF.rateT >= 2000) {                      // deltas/s over the last 2 s
    var dt = (t - PERF.rateT) / 1000;
    if (PERF.rateT) { PERF.dRate = (PERF.deltas - PERF.rateD) / dt; PERF.vRate = (PERF.values - PERF.rateV) / dt; }
    PERF.rateT = t; PERF.rateD = PERF.deltas; PERF.rateV = PERF.values;
  }
  tackSample(t);

  // keep the last live sounding on disk for the tide envelope (throttled)
  if (D.depth && t - D.depth.t < 60000 && numOr(D.depth.v) != null &&
      (!cfg.lastDepth || D.depth.t - cfg.lastDepth.t > 60000)) {
    cfg.lastDepth = { v: D.depth.v, t: D.depth.t };
    saveCfg();
  }

  // drop stale AIS targets
  for (var ak in AIS) if (t - (AIS[ak].t || AIS[ak].lastT || 0) > PalomaAIS.EXPIRE_MS) { delete AIS[ak]; aisRev++; }

  render();
}

/* ---------- chart viewport ----------
 * The chart used to be a fixed 800x800 viewBox centred in its panel, so on a
 * landscape iPad most of the panel was empty bars either side of a square map.
 * The viewBox now tracks the element's real pixel size 1:1 — one viewBox unit
 * is one CSS pixel — and everything that was written against the constant
 * 400,400 centre reads VB.cx / VB.cy instead. */
var VB = { w: 800, h: 800, cx: 400, cy: 400 };

/* ---------- range rings ----------
 * These used to be three circles at fixed fractions of the panel (0.3/0.6/0.9
 * of the half-axis) stroked in --grid. Two things were wrong with that: --grid
 * is a hair off --panel and disappeared entirely over the chart imagery, and a
 * ring at "0.6 of however tall the panel is" measures nothing. They are now
 * real range rings — a round distance apart, redrawn as the zoom changes, and
 * labelled with what they mean.
 *
 * Spacings stay round in the unit they are LABELLED in. A metric ladder shown
 * in nautical miles gives rings at "0.27 nm", which is not a number anyone
 * reads off a chart. Ascending order matters: the snap below assumes it. */
var RING_STEPS = [
  // The 2 m and 5 m steps are for anchor zoom, where the whole view is 15 m
  // across: without them the close-in view gets a single ring and no scale.
  { m: 2 }, { m: 5 },
  { m: 10 }, { m: 25 }, { m: 50 }, { m: 100 }, { m: 250 }, { m: 500 },
  { m: 1852 / 2, nm: 1 }, { m: 1852, nm: 1 }, { m: 1852 * 2, nm: 1 },
  { m: 1852 * 5, nm: 1 }, { m: 1852 * 10, nm: 1 }, { m: 1852 * 25, nm: 1 },
  { m: 1852 * 50, nm: 1 }, { m: 1852 * 100, nm: 1 }, { m: 1852 * 200, nm: 1 },
  { m: 1852 * 500, nm: 1 }, { m: 1852 * 1000, nm: 1 }
];
var RING_MAX = 6;   // past this the labels are more clutter than information
function ringLabel(st, k) {
  if (!st.nm) return Math.round(st.m * k) + ' M';
  var nm = st.m * k / 1852;
  return (nm % 1 ? nm.toFixed(2).replace(/0$/, '') : nm) + ' NM';
}
var ringHtml = null;
function renderRings(ppm) {
  // ringG is inside panG, so the rings stay pinned to the centre reference —
  // the anchor while one is down, otherwise the boat — and pan with the chart.
  var half = Math.min(VB.w, VB.h) / 2, edge = half * 0.98;
  // The largest round spacing that still fits three rings across the shorter
  // half-axis. Snapping DOWN rather than to the nearest is what guarantees the
  // three: the ladder steps by up to 2.5x, so nearest-snap can leave one ring
  // on its own at some zooms.
  var st = RING_STEPS[0], room = edge / ppm / 3;
  for (var i = 1; i < RING_STEPS.length && RING_STEPS[i].m <= room; i++) st = RING_STEPS[i];

  var scaleRoom = Math.min(100, VB.w / 4) / ppm, step = RING_STEPS[0];
  for (i = 1; i < RING_STEPS.length && RING_STEPS[i].m <= scaleRoom; i++) step = RING_STEPS[i];
  var scale = $('chartScale').firstElementChild, width = Math.round(step.m * ppm * 10) / 10 + 'px', label = ringLabel(step, 1);
  if (scale.style.width !== width) scale.style.width = width;
  if (scale.textContent !== label) {
    scale.textContent = label;
    scale.parentElement.setAttribute('aria-label', 'Distance scale, ' + label.replace(' NM', ' nautical miles').replace(' M', ' metres'));
  }

  var out = '', r;
  for (var k = 1; k <= RING_MAX && (r = st.m * k * ppm) <= edge; k++) {
    out += '<circle class="ring" cx="' + VB.cx + '" cy="' + VB.cy + '" r="' + r.toFixed(1) + '"/>';
    // One label gives the spacing without repeatedly obscuring soundings.
    if (k === 1) out += '<text class="legtxt" x="' + (VB.cx + r).toFixed(1) + '" y="' + (VB.cy - 5).toFixed(1) +
      '" text-anchor="middle">' + ringLabel(st, k) + '</text>';
  }
  out += '<line class="ring" x1="' + VB.cx + '" y1="' + (VB.cy - half * 0.95).toFixed(1) +
         '" x2="' + VB.cx + '" y2="' + (VB.cy + half * 0.95).toFixed(1) + '"/>' +
         '<line class="ring" x1="' + (VB.cx - half * 0.95).toFixed(1) + '" y1="' + VB.cy +
         '" x2="' + (VB.cx + half * 0.95).toFixed(1) + '" y2="' + VB.cy + '"/>';
  if (out !== ringHtml) { ringHtml = out; el.ringG.innerHTML = out; }
}
function syncVB() {
  var c = $('chart');
  var w = Math.max(120, Math.round(c.clientWidth)), h = Math.max(120, Math.round(c.clientHeight));
  var viewportWidth = w;
  if (comparingCharts) w /= 2;
  var bounds = '0 0 ' + viewportWidth + ' ' + h;
  if (w === VB.w && h === VB.h && c.getAttribute('viewBox') === bounds) return false;
  VB.w = w; VB.h = h; VB.cx = w / 2; VB.cy = h / 2;
  c.setAttribute('viewBox', bounds);
  return true;                        // rings follow from render(), which has the zoom
}

/* ---------- chart geometry & zoom ---------- */
var rafId = null, wheelSaveT = null;
function chartScaleBase() {
  // fit the alarm zone into the shorter axis (0.41 of it, as the old fixed
  // 330-of-800 did) whatever shape the panel now is
  return clamp(Math.min(comparingCharts ? VB.w * 2 : VB.w, VB.h) * 0.41 / (cfg.radius * 1.15), 1.2, 14);
}
function clampChartZoom(zoom) {
  var base = chartScaleBase(), ref = centerRef();
  // Use the same Mercator reference as the canvas and the chart annotations.
  // Clamp the stored zoom as well as the drawn scale so + works immediately at the floor.
  var minPpm = 256 * Math.pow(2, CHART_MIN_TILE_ZOOM) / projectedWorldMetres(ref ? ref.lat : 0);
  return clamp(zoom, minPpm / base, Math.min(ZOOM_MAX, CHART_MAX_PPM / base));
}
function chartPpm() { return chartScaleBase() * clampChartZoom(cfg.zoom); }
/* scheduleRender(true) redraws only the map half. Pinching or dragging used to
 * rebuild every gauge, chart and trend on the page at 60 Hz for no reason,
 * which is most of why zooming felt heavy. A full render still wins if one is
 * also pending. */
var pendingFull = false;
function scheduleRender(mapOnly) {
  if (!mapOnly) pendingFull = true;
  if (!rafId) rafId = requestAnimationFrame(function () {
    rafId = null;
    var full = pendingFull; pendingFull = false;
    render(!full);
  });
}
function applyZoom(f) {
  cfg.zoom = clampChartZoom(clampChartZoom(cfg.zoom) * f);
  scheduleRender();
}

/* Project all objects from the existing anchor/GPS reference. Keep the
 * browsed camera fixed geographically while that reference moves with Paloma. */
var view = { mx: 0, my: 0, browse: null, follow: null };
var measure = createRuler(), measureDrag = null, measureReturnToChart = false;
var resourcePreview = null, measureGlyph = '';
function freezeCamera() {
  var a = centerRef();
  if (a) {
    var p = viewCenter(a);
    view.browse = { lon: clamp(p.lon, -180, 180), lat: clamp(p.lat, -85.05112878, 85.05112878) };
    view.follow = false;
  }
}
function liveCameraPosition() {
  // lastFixT is advanced by the display tick; posSrc disappears when source
  // freshness expires. Keep cached position for browsing, never for follow.
  return S.posSrc && (S.posSrc !== 'SK' || S.sockState === 'OPEN') && S.cur &&
    Number.isFinite(S.cur.lat) && Number.isFinite(S.cur.lon) &&
    Math.abs(S.cur.lat) <= 90 && Math.abs(S.cur.lon) <= 180 ? S.cur : null;
}
function followBoat() {
  if (!liveCameraPosition() || !centerRef()) return;
  view.browse = null; view.follow = true; resourcePreview = null;
  updateCamera(centerRef());
  scheduleRender(true);
}
function updateCamera(ref) {
  if (!ref) return;
  var p = view.browse || (view.follow && liveCameraPosition());
  // Hold the last projected position on fix loss; never show a fictitious fix.
  if (view.follow && !p) return;
  var offset = p ? toXY(p.lat, p.lon, ref) : { x: 0, y: 0 };
  view.mx = offset.x; view.my = offset.y;
}
function renderNavChrome(a, ppm) {
  var fresh = liveCameraPosition();
  var follows = !!fresh && (view.follow === true || (view.follow == null && !cfg.anchorSet));
  el.ctrBtn.setAttribute('aria-pressed', String(follows));
  var followLabel = follows ? 'Following boat' : 'Center on boat';
  var visibleLabel = follows ? (chartPhone.matches ? 'Following' : 'Follow') : 'Center';
  var cameraLabel = el.ctrBtn.querySelector('.camera-label');
  if (cameraLabel) { if (cameraLabel.textContent !== visibleLabel) cameraLabel.textContent = visibleLabel; }
  else if (el.ctrBtn.textContent !== visibleLabel) el.ctrBtn.textContent = visibleLabel;
  el.ctrBtn.setAttribute('aria-label', followLabel);
  el.ctrBtn.disabled = !fresh;
  el.ctrBtn.title = !fresh ? 'Waiting for a live position' : follows ? 'Following vessel'
    : view.browse ? 'Browsing chart · return to vessel' : 'Center the chart on vessel';
  var course = currentCourse();
  var status = $('activeLegBadge'), next = courseNext(), active = course && course.activeRoute;
  var route = active && RES.routes[hrefId(active.href)];
  var label = next && (route && route.name || 'Active destination');
  var nextRange = fresh && next ? PalomaAIS.relative(fresh.lat, fresh.lon, next.lat, next.lon) : null;
  var info = label ? label + (nextRange ? ' · ' + fmtDist(nextRange.metres) + ' to next point' : '') : '';
  if (status.textContent !== info) status.textContent = info;
  status.hidden = !info || measure.on;
  // The status bar carries the same leg as one line: "WP2 · 2.3 nm".
  if (el.sbNext) {
    var leg = label ? label + (nextRange ? ' · ' + fmtDist(nextRange.metres) : '') : '—';
    if (el.sbNext.textContent !== leg) el.sbNext.textContent = leg;
  }
  $('measurePanel').hidden = !measure.on;
  var summary = measure.replace ? 'Choose the new ' + (measure.replace === 'a' ? 'start' : 'end') + ' point.' :
    !measure.a ? 'Choose the starting point.' : !measure.b ? 'Choose the end point.' : measureText(measure.a, measure.b);
  $('measureStart').disabled = !measure.a;
  $('measureEnd').disabled = !measure.b;
  $('measureReset').disabled = !measure.a && !measure.b;
  $('measureStart').setAttribute('aria-pressed', String(measure.replace === 'a'));
  $('measureEnd').setAttribute('aria-pressed', String(measure.replace === 'b'));
  if ($('measureResult').textContent !== summary) $('measureResult').textContent = summary;
  var glyph = '';
  if (a && measure.on && measure.a) {
    var p1 = measureDrag && measureDrag.key === 'a' ? measureDrag.preview : measure.a;
    var p2 = measureDrag && measureDrag.key === 'b' ? measureDrag.preview : measure.b;
    var first = chartOffset(p1, a), second = p2 && chartOffset(p2, a);
    var x1 = VB.cx + first.x * ppm, y1 = VB.cy - first.y * ppm;
    if (second) {
      var x2 = VB.cx + second.x * ppm, y2 = VB.cy - second.y * ppm;
      glyph += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
      glyph += '<circle cx="' + x2 + '" cy="' + y2 + '" r="5"/>';
    }
    glyph += '<circle cx="' + x1 + '" cy="' + y1 + '" r="5"/>';
  }
  var overlay = $('measureG');
  if (measureGlyph !== glyph) { measureGlyph = glyph; overlay.innerHTML = glyph; }
}
function measureText(a, b) {
  // Great-circle distance and initial true bearing, not boat heading or magnetic.
  var p = a.lat * D2R, q = b.lat * D2R, dl = (b.lon - a.lon) * D2R, dp = q - p;
  var h = Math.sin(dp / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(dl / 2) ** 2;
  var d = 12742008.8 * Math.asin(Math.sqrt(clamp(h, 0, 1)));
  if (d < 0.5) return '0 m · bearing unavailable';
  var theta = Math.atan2(Math.sin(dl) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(dl));
  return fmtDist(d) + ' · ' + compass(Math.round((theta * R2D + 360) % 360) % 360) + ' true';
}
function chartPoint(v) {
  var ref = centerRef();
  if (!ref || v.x < 0 || v.x > VB.w || v.y < 0 || v.y > VB.h) return null;
  var m = vbToM(v), p = fromXY(m.x, m.y, ref);
  p.lon = ((p.lon + 180) % 360 + 360) % 360 - 180;
  return validPoint(p) ? p : null;
}
function pickMeasurePoint(e) {
  if (measure.place(chartPoint(evToVb(e.clientX, e.clientY)))) scheduleRender(true);
}
function chartOffset(point, ref) {
  var relative = ((point.lon-ref.lon+180)%360+360)%360-180;
  return toXY(point.lat,ref.lon+relative,ref);
}
function chartPixel(point, ref) {
  var metres = chartOffset(point, ref), ppm = chartPpm();
  return { x: VB.cx + (metres.x-view.mx)*ppm, y: VB.cy - (metres.y-view.my)*ppm };
}
function measureEndpointHit(e) {
  var v = evToVb(e.clientX, e.clientY), ref = centerRef(), hit = null, best = e.pointerType === 'touch' ? 22 : 12;
  if (!ref || measure.replace || !measure.b) return null;
  ['a','b'].forEach(function (key) {
    var p = chartPixel(measure[key], ref), d = Math.hypot(p.x-v.x,p.y-v.y);
    if (d <= best) { best = d; hit = key; }
  });
  return hit;
}
function finishMeasure() {
  closeChartSurface(!measureReturnToChart);
  if (measureReturnToChart) chart.focus({preventScroll:true});
}
function viewCenter(a) { return (view.mx || view.my) ? fromXY(view.mx, view.my, a) : a; }

/* The SVG raster engine remains available on devices without WebGL2. */
var TILE_MARGIN = 0.12;   // fetch this far beyond the viewport, so a pan has cover
var TILE_UNDER = 2;       // levels below the target kept loaded as the fill layer
var TILE_QMS = 140;       // how often the wanted-tile queue is rebuilt while moving

/* --- Web Mercator XYZ grid --- */
var MERC_C = 20037508.342789244;
function idealTileZ(lat, ppm) {
  return Math.log2(projectedWorldMetres(lat) * ppm / 256);
}
function lat2ty(lat, z) {
  var s = Math.sin(clamp(lat, -85.05112878, 85.05112878) * D2R);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * Math.pow(2, z);
}
function ty2lat(y, z) { return R2D * Math.atan(Math.sinh(Math.PI * (1 - 2 * y / Math.pow(2, z)))); }
// the tile's own bbox in EPSG:3857, which is what the WMS is asked for
function tile3857(z, x, y) {
  var s = 2 * MERC_C / Math.pow(2, z);
  return [(x * s - MERC_C), (MERC_C - (y + 1) * s), ((x + 1) * s - MERC_C), (MERC_C - y * s)];
}

/* CHS uses the Pi cache when available, or the same WMS as before.
 * Beyond z19 MapLibre overzooms, rather than fetching redundant ENC detail. */
var wmsLayer = {
  cls: 'wms', ready: true, min: 4, max: 19, conc: 4,
  url: function (z, x, y) {
    // Through the pi's cache when it is there, straight to CHS when it is not.
    // The ?g= is the plugin's cache generation: the tiles it serves are marked permanently
    // cacheable, and bumping that number is what makes every browser aboard
    // fetch them again after CHS reissues the charts.
    if (chartCache) return skUrl(CACHE_TILES + z + '/' + x + '/' + y + '?g=' + chartCache.generation);
    return WMS_BASE + '?service=WMS&version=1.3.0&request=GetMap&layers=' + WMS_LAYERS +
      '&styles=&crs=EPSG:3857&bbox=' + tile3857(z, x, y).map(function (v) { return v.toFixed(3); }).join(',') +
      '&width=256&height=256&format=image/png&transparent=true';
  }
};
var locLayer = {
  cls: 'tile', min: 0, max: 15, conc: 6,
  url: function (z, x, y) {
    return PalomaChartSources.tileURL(locLayer.source, z, x, y);
  }
};

var comparingCharts = false;
var comparisonLayer = {
  cls: 'tile', min: 0, max: 15,
  url: function (z, x, y) { return PalomaChartSources.tileURL(comparisonLayer.source, z, x, y); }
};
// MapLibre is the only chart renderer. SVG is an annotation and input layer.
function createPane(id) {
  var host = $(id);
  var changed = function () { scheduleRender(true); };
  return { host: host, style: window.PalomaStyle && PalomaStyle.create(host, changed),
    renderer: window.PalomaRaster && PalomaRaster.create(host, changed) };
}
var chart3D = null, chart3DComparison = false;
var primaryRaster = createPane('primaryRaster'), secondaryRaster = createPane('comparisonRaster');
function suspendPane(pane) {
  if (pane === primaryRaster && chart3D) stopChart3D(false);
  if (pane.style) pane.style.suspend();
  pane.kind = null;
  if (pane.renderer) pane.renderer.suspend();
  pane.host.hidden = true;
  delete pane.host.dataset.coverage;
}
function renderPane(pane, layer, a, ppm) {
  if (!a || !layer.ready || curPage !== 0 || document.hidden) {
    suspendPane(pane);
    return '';
  }
  if (layer === wmsLayer) {
    var cacheKey = chartCache ? 'pi-' + chartCache.generation : 'direct';
    if (layer.cacheKey !== undefined && layer.cacheKey !== cacheKey) resetTileLayer(layer);
    layer.cacheKey = cacheKey;
  }
  var center = viewCenter(a), key = layer.cls + '/' + layer.generation;
  pane.host.classList.toggle('chs-raster', layer === wmsLayer);
  var tileZoom = idealTileZ(a.lat, ppm), coverage;
  var kind = layer.source && layer.source.kind === 'style' ? 'style' : 'raster';
  if (pane.kind !== kind) { suspendPane(pane); pane.kind = kind; }
  var camera = { lon: center.lon, lat: clamp(center.lat, -85.05112878, 85.05112878), zoom: tileZoom - 1 };
  if (kind === 'style') coverage = pane.style ? pane.style.update(layer.source.url, camera) : 'webgl';
  else coverage = pane.renderer ? pane.renderer.update(
    { key: key, min: layer.min, max: layer.max, paintMax: layer.paintMax, bounds: layer.bounds, url: layer.url }, camera
  ) : 'webgl';
  // A raster with no tiles is not a chart: leave a plain surface for the
  // "No chart available" notice, but keep the pane laid out so the renderer
  // keeps a live size and can recover when tiles return.
  pane.host.hidden = coverage === 'webgl';
  var bounds = layer.bounds || [-180, -85.05112878, 180, 85.05112878];
  var sw = fromXY(view.mx - VB.cx / ppm, view.my - VB.cy / ppm, a);
  var ne = fromXY(view.mx + VB.cx / ppm, view.my + VB.cy / ppm, a);
  if (pane === primaryRaster && chart3D) {
    var map = chart3D.map, visible = map.getBounds(), c = map.getCenter();
    center = {lon:c.lng,lat:c.lat};
    sw = {lon:visible.getWest(),lat:visible.getSouth()};
    ne = {lon:visible.getEast(),lat:visible.getNorth()};
  }
  if (coverage !== 'webgl' && (center.lon < bounds[0] || center.lat < bounds[1] || center.lon > bounds[2] || center.lat > bounds[3])) coverage = 'outside';
  else if (coverage !== 'failed' && coverage !== 'webgl' && (sw.lon < bounds[0] || sw.lat < bounds[1] || ne.lon > bounds[2] || ne.lat > bounds[3])) coverage = 'partial';
  pane.host.dataset.coverage = coverage;
  return coverage;
}
document.addEventListener('visibilitychange', function () {
  if (document.hidden) {
    suspendPane(primaryRaster);
    suspendPane(secondaryRaster);
  } else scheduleRender(true);
});

function setComparison(enabled) {
  if (enabled && chart3D) return;
  comparingCharts = enabled;
  $('chartStage').classList.toggle('comparing', enabled);
  $('primaryPane').setAttribute('width', enabled ? '50%' : '100%');
  $('comparisonPane').setAttribute('display', enabled ? 'inline' : 'none');
  $('compareCharts').setAttribute('aria-pressed', String(enabled));
  $('comparisonLabels').hidden = !enabled;
  if (!enabled) {
    suspendPane(secondaryRaster);
    resetTileLayer(comparisonLayer);
    comparisonLayer.source = null;
  }
  scheduleRender();
}
$('compareCharts').addEventListener('click', function () {
  if (chart3D) return;
  if (!comparingCharts && !mapCharts.pair.includes(mapCharts.selected)) {
    mapCharts.selected = mapCharts.pair[0];
    saveChartCatalogue();
    activateMapChart();
  }
  setComparison(!comparingCharts);
  refreshChartPair();
});

/* SignalK catalogue and explicit source selection. The rendering engine below
 * remains the same for each source; only its URL/coverage metadata changes. */
var mapCharts = { server: '', rows: [], selected: null, offline: false, loading: false, signature: '', pair: ['navionics-sonar','satellite-esri-world-imagery-online'] };
function chartStoreKey() { return 'aw.shared.charts.' + skUrl(''); }
function saveChartCatalogue() {
  LS.set(chartStoreKey(), { selected: mapCharts.selected, pair:mapCharts.pair, charts: PalomaChartSources.persistable(mapCharts.rows) });
}
function resetTileLayer(L) {
  L.generation = (L.generation || 0) + 1;
}
function selectedMapChart() {
  return mapCharts.rows.find(function (c) { return c.id === mapCharts.selected; });
}
function sendChartCacheRules() {
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return;
  navigator.serviceWorker.controller.postMessage({ type: 'paloma-chart-sources',
    charts: PalomaChartSources.persistable(mapCharts.rows), server: mapCharts.server });
}
function refreshChartPicker() {
  var picker = $('chartSource');
  picker.replaceChildren();
  mapCharts.rows.forEach(function (c) {
    var option = document.createElement('option');
    option.value = c.id; option.disabled = !c.available;
    option.textContent = c.name + (c.available ? '' : ' — ' + c.reason);
    picker.appendChild(option);
  });
  var chs = document.createElement('option');
  chs.value = '__chs__'; chs.textContent = 'CHS Canada · fallback'; picker.appendChild(chs);
  if (mapCharts.selected && mapCharts.selected !== '__chs__' && !selectedMapChart()) {
    var missing = document.createElement('option'); missing.value = mapCharts.selected;
    missing.disabled = true; missing.textContent = 'Selected chart unavailable'; picker.appendChild(missing);
  }
  picker.value = mapCharts.selected || '';
  refreshChartPair();
}
function activateMapChart() {
  var chart = selectedMapChart(), chs = mapCharts.selected === '__chs__';
  var signature = mapCharts.server + '/' + mapCharts.selected + '/' + JSON.stringify(chart || null);
  if (signature !== mapCharts.signature) {
    if (chart3D) stopChart3D();
    mapCharts.signature = signature;
    resetTileLayer(locLayer); resetTileLayer(wmsLayer);
    locLayer.source = chart; locLayer.ready = !!(chart && chart.available);
    if (locLayer.ready) {
      locLayer.min = chart.minzoom; locLayer.max = chart.maxzoom;
      locLayer.paintMax = chart.paintMax === undefined ? chart.maxzoom : chart.paintMax;
      locLayer.bounds = chart.bounds;
      locLayer.cors = new URL(chart.url).origin !== location.origin;
    }
    wmsLayer.ready = chs;
  }
  $('exploreChart').hidden = !window.PalomaStyle;
  refreshChartPicker(); sendChartCacheRules(); scheduleRender();
}
/* Keep the quick-switch pair grounded in charted water: a saved pair can name
 * charts the catalogue no longer offers, or an online imagery service that
 * answers an unlicensed tile with a hatched, watermarked preview. The adapter
 * resolves it against the served charts (see PalomaChartSources.resolvePair). */
function resolveChartPair() {
  mapCharts.pair = PalomaChartSources.resolvePair(mapCharts.rows, mapCharts.pair, mapCharts.selected);
}
/* The tile zoom this view actually needs. A chart whose deepest real level is
 * far below it would paint a blurred blow-up, so the catalogue prefers one that
 * can paint the view. */
function chartZoomNeed() {
  var a = centerRef();
  return a ? idealTileZ(a.lat, chartPpm()) : 0;
}
function chartPaintDepth(chart) {
  if (!chart || chart.kind === 'style') return -1;
  return chart.paintMax === undefined ? chart.maxzoom : chart.paintMax;
}
/* The proxied, server-cached charts are the boat's own chart set; an online
 * imagery service can be deeper but it is not a chart, so it never wins here.
 * A chart also has to prove it paints: some served entries cover the world on
 * paper but hand back a blank tile where the boat is. */
function chartTileAt(chart, z) {
  var a = centerRef();
  if (!a) return null;
  var n = Math.pow(2, z), x = Math.floor((a.lon + 180) / 360 * n);
  var s = Math.sin(clamp(a.lat, -85.05112878, 85.05112878) * D2R);
  var y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n);
  return PalomaChartSources.tileURL(chart, z, x, y);
}
function chartPaints(chart) {
  var z = Math.round(Math.min(chartPaintDepth(chart), Math.max(chartZoomNeed(), chart.minzoom)));
  var url = chartTileAt(chart, z);
  if (!url) return Promise.resolve(false);
  return fetch(url, { mode: 'cors' }).then(function (r) { return r.ok ? r.blob() : null; })
    .then(function (blob) { return blob && blob.size > 200 ? createImageBitmap(blob) : null; })
    .then(function (image) {
      if (!image) return false;
      var canvas = document.createElement('canvas'); canvas.width = 24; canvas.height = 24;
      var context = canvas.getContext('2d'); context.drawImage(image, 0, 0, 24, 24);
      var data = context.getImageData(0, 0, 24, 24).data, colours = Object.create(null), opaque = 0;
      for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 32) opaque++;
        colours[(data[i] >> 4) + ',' + (data[i + 1] >> 4) + ',' + (data[i + 2] >> 4)] = 1;
      }
      // A blank or single-colour tile is not a chart; real chart line work and
      // depth shading always resolves several colours at this size.
      return opaque > 24 * 24 / 2 && Object.keys(colours).length >= 6;
    })
    .catch(function () { return false; });
}
function deepestChart() {
  var charts = mapCharts.rows.filter(function (c) { return c.available && c.kind !== 'style' && c.serverCached; });
  if (!charts.length) charts = mapCharts.rows.filter(function (c) { return c.available && c.kind !== 'style'; });
  var candidates = charts.slice().sort(function (a, b) { return chartPaintDepth(b) - chartPaintDepth(a); });
  var need = chartZoomNeed(), index = 0;
  function next(acceptShallow) {
    while (index < candidates.length) {
      var chart = candidates[index++];
      if (!acceptShallow && chartPaintDepth(chart) < need - 2) return Promise.resolve(null);
      var depthOk = chartPaintDepth(chart) >= need - 2;
      var decision = chartPaints(chart);
      return decision.then(function (paints) {
        if (paints) return chart;
        return next(acceptShallow || !depthOk);
      });
    }
    return Promise.resolve(null);
  }
  return next(false);
}
function restoreChartCatalogue() {
  mapCharts.server = skUrl(''); mapCharts.signature = ''; mapCharts.offline = true;
  var saved = LS.get(chartStoreKey(), {}), resources = Object.create(null);
  if (Array.isArray(saved.charts)) saved.charts.forEach(function (c) { if (c && typeof c.id === 'string') resources[c.id] = c; });
  mapCharts.rows = PalomaChartSources.catalogue(resources, mapCharts.server); mapCharts.zoomChecked = false;
  mapCharts.pair=Array.isArray(saved.pair)&&saved.pair.length===2&&saved.pair.every(function(id){return typeof id==='string';})?saved.pair:['navionics-sonar','satellite-esri-world-imagery-online'];
  mapCharts.selected = typeof saved.selected === 'string' ? saved.selected : null;
  if (!mapCharts.selected && mapCharts.rows.length) mapCharts.selected = mapCharts.rows[0].id;
  // Resolve the pair after the selection, so a hole in a stale pair is filled
  // with the chart the helm is actually showing rather than a blind first row.
  resolveChartPair();
  activateMapChart();
}
function loadChartLayer() {
  var server = skUrl('');
  if (mapCharts.server !== server) restoreChartCatalogue();
  if (mapCharts.loading) return;
  mapCharts.loading = true;
  wxFetch(server + '/signalk/v2/api/resources/charts', { cache: 'no-store' }).then(function (j) {
    if (server !== skUrl('')) return;
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Invalid chart catalogue');
    mapCharts.rows = PalomaChartSources.catalogue(j, server);
    mapCharts.offline = false; mapCharts.zoomChecked = false;
    // The served catalogue decides the default: a saved id that is gone or
    // cannot be requested is replaced by the quick pair, then by any chart the
    // server actually offers.
    if (!mapCharts.rows.some(function (c) { return c.id === mapCharts.selected && c.available; })) {
      var first = mapCharts.rows.find(function(c){return c.id===mapCharts.pair[0]&&c.available;}) || mapCharts.rows.find(function (c) { return c.available; });
      mapCharts.selected = first ? first.id : '__chs__';
    }
    // A chart that cannot paint this view's zoom would only show a blurred
    // blow-up of a shallower level; the once-per-load choice in render() picks
    // the deepest chart that actually paints here.
    resolveChartPair();
    saveChartCatalogue(); activateMapChart();
  }).catch(function () {
    if (server !== skUrl('')) return;
    mapCharts.offline = true;
    if (!mapCharts.selected) mapCharts.selected = '__chs__';
    activateMapChart();
  }).then(function () { if (server === skUrl('')) { mapCharts.loading = false; scheduleRender(); } });
}
function renderChartStatus(a, covered) {
  var chart = selectedMapChart(), status = $('chartSourceStatus'), text;
  var warning = '';
  $('exploreChart').disabled = !chart3D && (!a || !activePrimaryMap() || ED.on || !!manualAnchor.draft);
  if (mapCharts.selected === '__chs__') text = 'CHS Canada · ' + (chartCache ? 'Pi cache' : 'direct') + ' + device cache';
  else if (chart && chart.available && chart.kind === 'style') text = 'Styled chart · offline regions unavailable';
  else if (chart && chart.available) text = (chart.serverCached ? 'Pi tiles' : 'Direct source') + (chart.cacheable ? ' + device cache' : ' · session only');
  else {
    text = chart ? chart.reason : mapCharts.loading ? 'Loading SignalK charts…' : 'Selected chart unavailable';
    if (!mapCharts.loading) warning = text;
  }
  if (mapCharts.offline && mapCharts.selected !== '__chs__') text += ' · saved catalogue';
  if (covered === 'outside') { warning = 'Outside chart coverage'; text += ' · outside chart coverage'; }
  if (covered === 'webgl') { text += ' · WebGL unavailable'; }
  if (covered === 'failed') { warning = 'Chart tiles unavailable'; text += ' · tiles unavailable'; }
  if (covered === 'partial') { warning = 'Incomplete chart coverage'; text += ' · incomplete coverage'; }
  if (covered === 'loading') text += ' · loading tiles';
  if (!a) text += ' · waiting for position';
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) text += ' · device cache not ready';
  if (!liveCameraPosition() && !S.posLost) {
    var positionWarning = S.hadFix ? 'Position stale' : 'Waiting for position';
    warning = warning ? warning + ' · ' + positionWarning : positionWarning;
  }
  if (status.textContent !== text) status.textContent = text;
  var alert = $('chartWarning');
  if (alert.textContent !== warning) alert.textContent = warning;
  alert.hidden = !warning;
}
function refreshChartPair(){
  ['chartPairA','chartPairB'].forEach(function(id,index){var select=$(id),value=mapCharts.pair[index];select.replaceChildren();
    mapCharts.rows.forEach(function(chart){var option=document.createElement('option');option.value=chart.id;option.textContent=chart.name+(chart.available?'':' · unavailable');option.disabled=!chart.available;select.appendChild(option);});
    if(!mapCharts.rows.some(function(c){return c.id===value;})){var missing=document.createElement('option');missing.value=value;missing.textContent=value+' · unavailable';select.appendChild(missing);}select.value=value;
  });
  var target=mapCharts.selected===mapCharts.pair[0]?mapCharts.pair[1]:mapCharts.pair[0],chart=mapCharts.rows.find(function(c){return c.id===target;});
  var pairReady = mapCharts.pair[0] !== mapCharts.pair[1] && mapCharts.pair.every(function (id) {
    return mapCharts.rows.some(function (row) { return row.id === id && row.available; });
  });
  $('compareCharts').disabled = !!chart3D || !pairReady;
  if (comparingCharts && (!pairReady || !mapCharts.pair.includes(mapCharts.selected))) setComparison(false);
  if (comparingCharts && comparisonLayer.source !== chart) {
    resetTileLayer(comparisonLayer);
    Object.assign(comparisonLayer, { source: chart, ready: true, min: chart.minzoom, max: chart.maxzoom,
      paintMax: chart.paintMax === undefined ? chart.maxzoom : chart.paintMax, bounds: chart.bounds });
  }
  if (comparingCharts) {
    $('primarySourceLabel').textContent = selectedMapChart().name;
    $('comparisonSourceLabel').textContent = chart.name;
  }
  var button=$('chartToggle');button.disabled=!!chart3D||!chart||!chart.available;
  var toggleLabel=!chart||!chart.available?'PAIR UNAVAILABLE':target==='navionics-sonar'?'SONAR':target==='satellite-esri-world-imagery-online'?'SATELLITE':chart.name;
  var toggleHtml=icon('chart-sources',20)+'<span class="ic-t">'+escXml(toggleLabel)+'</span>';
  if(button.dataset.toggle!==toggleLabel){button.dataset.toggle=toggleLabel;button.innerHTML=toggleHtml;}
  button.title=chart&&chart.available?'Switch to '+chart.name:chart?chart.reason:'Configured quick chart is absent; choose the pair in Setup';button.setAttribute('aria-label',button.title);
}
$('chartToggle').addEventListener('click',function(){if(chart3D)return;var target=mapCharts.selected===mapCharts.pair[0]?mapCharts.pair[1]:mapCharts.pair[0],chart=mapCharts.rows.find(function(c){return c.id===target;});if(!chart||!chart.available)return;mapCharts.selected=target;saveChartCatalogue();activateMapChart();});
$('chartSource').addEventListener('change', function () {
  if (chart3D) { this.value = mapCharts.selected; return; }
  mapCharts.selected = $('chartSource').value;
  saveChartCatalogue(); activateMapChart();
});
function activePrimaryMap() {
  return (primaryRaster.kind === 'style' ? primaryRaster.style : primaryRaster.renderer)?.activeMap();
}
function stopChart3D(remember = true) {
  if (!chart3D) return;
  var session = chart3D; chart3D = null;
  var camera;
  try { camera = session.clear(); }
  catch (_) {
    // If GL teardown prevents resetting the camera, retire the pane rather than
    // expose a possibly pitched map beneath the 2D editing overlay.
    try { primaryRaster.style?.suspend(); } catch (_) {}
    try { primaryRaster.renderer?.suspend(); } catch (_) {}
    primaryRaster.host.hidden = true;
  }
  if (remember && camera) {
    var start = camera.start, end = camera.end;
    if (Math.abs(start.lon - end.lon) > 1e-7 || Math.abs(start.lat - end.lat) > 1e-7 ||
        Math.abs(start.zoom - end.zoom) > 1e-7) {
      view.browse = { lon: clamp(end.lon, -180, 180), lat: clamp(end.lat, -85.05112878, 85.05112878) };
      view.follow = false;
      var ref = centerRef();
      if (ref) cfg.zoom = clampChartZoom(256 * Math.pow(2, end.zoom + 1) / projectedWorldMetres(ref.lat) / chartScaleBase());
      updateCamera(centerRef());
    }
  }
  $('sceneControls').hidden = true;
  $('chartStage').removeAttribute('data-chart-3d');
  $('chart').inert = false;
  primaryRaster.host.setAttribute('aria-hidden','true');
  $('exploreChart').setAttribute('aria-pressed','false');
  $('exploreChart').textContent = '3D';
  $('chartSource').disabled = false;
  if (chart3DComparison) { chart3DComparison = false; setComparison(true); }
  refreshChartPair();
  scheduleRender(true);
}
$('exploreChart').addEventListener('click', function () {
  if (chart3D) { stopChart3D(); return; }
  var map = activePrimaryMap();
  if (!map || !centerRef() || ED.on || manualAnchor.draft || !window.PalomaStyle) return;
  cancelChartGesture(); closeMenu(); closeAis(false);
  if (measure.on) finishMeasure();
  closeChartSurface(false);
  chart3DComparison = comparingCharts;
  if (comparingCharts) setComparison(false);
  $('chartStage').setAttribute('data-chart-3d','true');
  try { chart3D = PalomaStyle.mountRelief(map, measureText, function () { scheduleRender(true); }, CHART_MIN_TILE_ZOOM - 1); }
  catch {
    $('chartStage').removeAttribute('data-chart-3d');
    if (chart3DComparison) { chart3DComparison = false; setComparison(true); refreshChartPair(); }
    return;
  }
  $('chart').inert = true;
  primaryRaster.host.removeAttribute('aria-hidden');
  $('chartSource').disabled = true;
  $('compareCharts').disabled = true;
  $('chartToggle').disabled = true;
  $('sceneControls').hidden = false;
  $('exploreChart').setAttribute('aria-pressed','true');
  $('exploreChart').textContent = '2D';
  scheduleRender(true);
});
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', sendChartCacheRules);

/* Is the chart cache plugin running on the pi? Asked once at startup and again
 * whenever the stream reconnects, because "the pi came back" and "the plugin
 * came back" are usually the same event.
 *
 * Four in flight was chosen for CHS: it is HTTP/1.1, half a second a tile, and
 * the browser will not run more than six to one host anyway. Through the cache
 * the requests go to the pi instead, which is on the boat's own network and
 * answers from a local disk — so it gets the same six the local tile layer
 * does. */
function probeChartCache() {
  wxFetch(skUrl(CACHE_TILES + 'stats')).then(function (j) {
    if (!j || !j.ok) throw new Error('not there');
    chartCache = j;
    wmsLayer.conc = 6;
    LS.set('aw.shared.cc', { generation: j.generation });
  }).catch(function () {
    if (chartCache) { chartCache = null; wmsLayer.conc = 4; }
    LS.del('aw.shared.cc');
  });
}

/* ---------- track freshness gradient (old → new over the shown window) ----------
 * High-contrast ramp: vivid blue (oldest) → violet → bright amber (newest) */
var TRK_BUCKETS = 24;
var TRK_RAMP = {
  night: [[64, 140, 255, 0.9], [186, 85, 235, 0.95], [255, 176, 46, 1]],
  day:   [[37, 99, 235, 0.9], [168, 60, 214, 0.95], [217, 126, 11, 1]]
};
function trkColor(f, night) {
  var st = TRK_RAMP[night ? 'night' : 'day'];
  var x = f * (st.length - 1), i = Math.min(st.length - 2, x | 0), u = x - i;
  var o = st[i], w = st[i + 1];
  return 'rgba(' + Math.round(o[0] + (w[0] - o[0]) * u) + ',' + Math.round(o[1] + (w[1] - o[1]) * u) + ',' +
    Math.round(o[2] + (w[2] - o[2]) * u) + ',' + (o[3] + (w[3] - o[3]) * u).toFixed(3) + ')';
}

/* ---------- formatting ---------- */
function fmtWin(m) {
  if (m < 60) return Math.round(m) + ' MIN';
  if (m < 2880) return (m / 60).toFixed(m < 600 ? 1 : 0) + ' H';
  return (m / 1440).toFixed(1) + ' D';
}
function winFromSlider(v) { return WIN_MIN_MIN * Math.pow(WIN_MAX_MIN / WIN_MIN_MIN, v / 100); }
function sliderFromWin(m) { return Math.round(100 * Math.log(m / WIN_MIN_MIN) / Math.log(WIN_MAX_MIN / WIN_MIN_MIN)); }
function fmtAge(t) {
  if (!t) return '—';
  var s = (Date.now() - t) / 1000 | 0;
  if (s < 60) return s + 's';
  var m = s / 60 | 0;
  if (m < 60) return m + 'm ' + (s % 60) + 's';
  return (m / 60 | 0) + 'h ' + (m % 60) + 'm';
}
function fmtVal(v) {
  if (v == null) return '—';
  if (typeof v === 'number') return Math.abs(v) >= 100 ? v.toFixed(1) : +v.toFixed(4) + '';
  if (typeof v === 'object') {
    if (v.latitude != null) return v.latitude.toFixed(5) + ', ' + v.longitude.toFixed(5);
    return JSON.stringify(v).slice(0, 36);
  }
  return String(v).slice(0, 36);
}
function txt(id, v) { $(id).textContent = v; }

/* ---------- performance instrumentation ----------
 * The dashboard had no way to answer "why is it stuttering", so this measures
 * the things that could plausibly cause it: how long each renderer takes, how
 * much is being kept in the DOM and in localStorage, and how hard the stream is
 * pushing. The frame sampler only runs while the debug tab is open — a
 * permanent rAF loop would itself be a battery cost on an iPad left on watch.
 */
var PERF = {
  t0: Date.now(), timers: {}, frames: [], sampling: false, rafId: null,
  deltas: 0, values: 0, dRate: 0, vRate: 0, rateT: 0, rateD: 0, rateV: 0,
  longtasks: 0, stores: 0, storeMs: 0
};
function perfMark(name, ms) {
  var e = PERF.timers[name] || (PERF.timers[name] = { n: 0, sum: 0, max: 0, last: 0 });
  e.n++; e.sum += ms; e.last = ms; if (ms > e.max) e.max = ms;
}
function timed(name, fn) {
  var a = performance.now(); fn(); perfMark(name, performance.now() - a);
}
function perfFrameLoop() {
  if (!PERF.sampling) return;
  var now = performance.now();
  if (PERF.lastFrame) {
    PERF.frames.push(now - PERF.lastFrame);
    if (PERF.frames.length > 240) PERF.frames.shift();
  }
  PERF.lastFrame = now;
  PERF.rafId = requestAnimationFrame(perfFrameLoop);
}
function perfSampling(on) {
  PERF.sampling = on;
  if (on) { PERF.lastFrame = 0; PERF.rafId = requestAnimationFrame(perfFrameLoop); }
  else if (PERF.rafId) { cancelAnimationFrame(PERF.rafId); PERF.rafId = null; }
}
if (typeof PerformanceObserver === 'function') {
  try {
    new PerformanceObserver(function (l) { PERF.longtasks += l.getEntries().length; })
      .observe({ entryTypes: ['longtask'] });
  } catch (e) { /* Safari has no longtask observer; the other numbers still tell the story */ }
}
function pctl(arr, p) {
  if (!arr.length) return null;
  var s = arr.slice().sort(function (a, b) { return a - b; });
  return s[clamp(Math.floor(s.length * p), 0, s.length - 1)];
}
function lsBytes() {
  var out = [], total = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k.indexOf('aw.shared.') !== 0) continue;
      var n = (localStorage.getItem(k) || '').length;
      out.push([k, n]); total += n;
    }
  } catch (e) { /* private mode */ }
  out.sort(function (a, b) { return b[1] - a[1]; });
  return { rows: out, total: total };
}
function fmtKB(n) { return n < 1024 ? n + ' B' : (n / 1024).toFixed(n < 1048576 ? 1 : 0) + ' KB'; }

/* ---------- render ---------- */
var el = {};
['app','clock','themeBtn','connChip','gpsChip','chartLbl','trackLbl','zoneF','zoneL','trkG','ancG','boatG',
 'panG','aisG','ctrBtn',
 'distNum','distUnit','radLbl','winLbl','alarmChip','alarmBtns','muteBtn','ancBtn','menuBtn','menuWrap',
 'anchorBand','abWatch','abWatchLbl','abFrom','abBoundary','abBearing','abDrift','abDepth','abSwing','abMax',
 'abSince','abReason','abRadiusBtn','abDisarmBtn','abRadiusRow','abRadiusRange','abRadiusOut','abRadiusApply','abRadiusNote','abRadiusDone',
 'modeBtn','gaugeBtn','gaugesCol','markG','llG','ringG','predG',
 'ctlAnchor','ctlUnderway','resG','resLabG','ctlEdit','edName','edInfo','edHint','edDelPt','edSave','uwSog','uwCog','uwTws','uwMarkGrp',
 'edCtx','edCtxNum','edCtxName','edMove','edInsert','edWaypoint','edUndoMove','edUndo','edRedo','edCancel','edLive','edSnap',
 'uwDtw','uwBrg','uwEta','uwDepth','uwSea','uwClearMark','uwAncBtn',
 'wmPanel','genPanel','wmSessionTxt','genSessionTxt','wmSessionLabel','genSessionLabel',
 'fuelRemainingTxt','fuelPercentTxt','fuelEstimateNote','fuelLevelBar',
 'wmToggle','wmNote','wmHoursTxt','wmLitresTxt','genStatus','genHoursTxt','genFuelTxt',
 'tidePanel',
 'trSolDay','trSolHr','trBatt','trCabin','trHumidity','histAge','histRefresh','tw24h','tw3d','tw7d',
 'sbMode','sbNext'
].forEach(function (k) { el[k] = $(k); });

/* ---------- helm mode: Plan / Sail / Anchor ----------
 * The segmented control is the shell's primary navigation and, until this
 * handler existed, it was inert markup. It sets the chart view mode
 * (cfg.mapMode), mirrors it on <body data-mode> for anything that keys off the
 * planning/sailing/at-anchor distinction, and announces it on the event the
 * weather layer already listens to so the field default follows the mode
 * (sail/plan -> wind, anchor -> swell). Remembered for the session, not the
 * device: a newly opened helm starts where the boat is. */
var HELM_MODES = ['plan', 'sail', 'anchor'];
var lastMapModeEmit = null;
function helmModeFromCfg(mode) { return mode === 'underway' ? 'sail' : 'anchor'; }
/** One place that writes the chart view mode and tells the layers about it. */
function emitMapMode(mapMode) {
  document.documentElement.dataset.mapMode = mapMode;
  if (lastMapModeEmit === mapMode) return;
  lastMapModeEmit = mapMode;
  window.dispatchEvent(new CustomEvent('paloma-map-mode', { detail: mapMode }));
}
function setHelmMode(mode, opts) {
  if (HELM_MODES.indexOf(mode) < 0) mode = helmModeFromCfg(cfg.mapMode);
  opts = opts || {};
  var mapMode = mode === 'anchor' ? 'anchor' : 'underway';
  document.body.dataset.mode = mode;
  if (cfg.mapMode !== mapMode) {
    cfg.mapMode = mapMode;
    if (opts.save !== false) saveCfg();
  }
  emitMapMode(mapMode);
  try { sessionStorage.setItem('paloma-helm-mode', mode); } catch (e) {}
  var options = document.querySelectorAll('.mode-opt');
  for (var i = 0; i < options.length; i++) {
    var on = options[i].dataset.setMode === mode;
    options[i].classList.toggle('on', on);
    options[i].setAttribute('aria-pressed', String(on));
  }
  if (el.sbMode) el.sbMode.textContent = mode.toUpperCase();
  if (opts.render !== false) render();
}
(function initHelmMode() {
  var saved = null;
  try { saved = sessionStorage.getItem('paloma-helm-mode'); } catch (e) {}
  setHelmMode(HELM_MODES.indexOf(saved) >= 0 ? saved : helmModeFromCfg(cfg.mapMode), { render: false, save: false });
})();

/* Recorded history rides the same live state, chart camera and rail as the
 * live view. Its data comes only from the Signal K history API. */
var history = window.PalomaHistory ? PalomaHistory.create({
  baseUrl: function () { return skUrl(''); },
  headers: function () { return skHeaders(false); },
  pathFor: pathFor,
  toXY: toXY,
  ref: centerRef,
  ppm: chartPpm,
  vb: function () { return VB; },
  panG: function () { return el.panG; },
  boatG: function () { return el.boatG; },
  aisG: function () { return el.aisG; },
  livePos: function () { return S.cur; },
  chartWrap: function () { return $('chartWrap'); },
  header: function () { return document.querySelector('header'); },
  headerAnchor: function () { return document.querySelector('header .hdrctl'); },
  els: function () { return el; },
  scheduleRender: function () { scheduleRender(); }
}) : null;
if (history) window.__palomaHistory = history;   // integration/debug handle for the shared axis
if (history && $('historyBtn')) $('historyBtn').addEventListener('click', function () {
  var open = !$('chartWrap').classList.contains('axis-open');
  // History is a mode, not a drawer: close the tool palette so the amber
  // banner sits over the chart instead of over an open panel.
  if (open && chartSurface) closeChartSurface(false);
  $('chartWrap').classList.toggle('axis-open', open);
  this.setAttribute('aria-pressed', open ? 'true' : 'false');
  if (open) history.open(); else { history.close(); }
});
function render(mapOnly) {
  var _r0 = performance.now();
  var t = Date.now();

  // theme
  var th = cfg.theme, h = S.now.getHours();
  var night = th === 'night' || (th === 'auto' && (h >= 19 || h < 7));
  el.app.classList.toggle('night', night);   // not className: .mapfs also lives here
  iconLabel(el.themeBtn, night ? 'night' : 'day', th.toUpperCase());
  el.clock.textContent = pad(S.now.getHours()) + ':' + pad(S.now.getMinutes());

  // status chips
  var live = t - S.lastDelta < 10000;
  iconLabel(el.connChip, live ? 'status-live' : (S.sockState === 'CLOSED' ? 'status-offline' : 'status-wait'), 'SIGNAL K');
  el.connChip.className = 'chip' + (live ? ' live' : S.sockState === 'CLOSED' ? ' warn' : '');
  // GPS chip shows the selected source's health; tap it to toggle iPad <-> boat
  var gtxt, gcls = 'chip';
  if (cfg.posSrc === 'sk') {
    if (S.skPos && t - S.skPos.t < FIX_FRESH_MS) { gtxt = 'BOAT GPS'; gcls = 'chip live'; }
    else if (S.skPos) { gtxt = 'BOAT GPS STALE'; gcls = 'chip warn'; }
    else { gtxt = 'BOAT GPS …'; gcls = 'chip warn'; }
  }
  else if (S.gps && t - S.gps.t < GPS_FRESH_MS) { gtxt = 'IPAD GPS ±' + Math.round(S.gps.acc) + 'M'; gcls = 'chip live'; }
  else if (S.gps) { gtxt = 'IPAD GPS STALE'; gcls = 'chip warn'; }
  else if (!window.isSecureContext && location.hostname !== 'localhost') { gtxt = 'IPAD GPS: NEEDS HTTPS'; gcls = 'chip warn'; }
  else if (S.gpsErr && S.gpsErr.indexOf('denied') === 0) { gtxt = 'IPAD GPS DENIED'; gcls = 'chip warn'; }
  else if (S.gpsErr) { gtxt = 'IPAD GPS: NO FIX'; gcls = 'chip warn'; }
  else gtxt = 'IPAD GPS …';
  iconLabel(el.gpsChip, 'fix', gtxt); el.gpsChip.className = gcls;

  // chart
  syncVB();
  var a = centerRef();
  updateCamera(a);
  var ppm = chartPpm();
  // Once per load, with a real view height in hand: a chart whose deepest real
  // level is far below what this view needs would only paint a blurred blow-up,
  // so use the deepest chart that actually paints here. Chosen once, not on
  // every zoom, so the helm never swaps charts under the crew while they pan.
  if (!mapCharts.zoomChecked && a && mapCharts.rows.length && mapCharts.selected !== '__chs__') {
    mapCharts.zoomChecked = true;
    var zoomChart = selectedMapChart(), zoomNeed = idealTileZ(a.lat, ppm);
    if (zoomChart && zoomChart.kind !== 'style' && zoomNeed - (chartPaintDepth(zoomChart) + 1) > 2) {
      deepestChart().then(function (deep) {
        if (!deep || deep.id === mapCharts.selected) return;
        mapCharts.selected = deep.id; mapCharts.signature = '';
        saveChartCatalogue(); activateMapChart(); scheduleRender();
      });
    }
  }
  renderNavChrome(a, ppm);
  renderRings(ppm);
  var loadingFirstTrack=!recordedTracks.loadedAt&&!recordedTracks.error;
  locLayer.conc=loadingFirstTrack?2:6;wmsLayer.conc=loadingFirstTrack?2:chartCache?6:4;
  var activeLayer = mapCharts.selected === '__chs__' ? wmsLayer : locLayer;
  if (window.PalomaRaster) PalomaRaster.setConcurrency(activeLayer.conc);
  var covered = renderPane(primaryRaster, activeLayer, a, ppm);
  renderChartStatus(a, covered);
  el.panG.setAttribute('transform', 'translate(' + (-view.mx * ppm).toFixed(1) + ' ' + (view.my * ppm).toFixed(1) + ')');
  var comparisonCovered = comparingCharts ? renderPane(secondaryRaster, comparisonLayer, a, ppm) : '';
  var blocked = covered === 'webgl';
  var comparisonBlocked = comparisonCovered === 'webgl';
  // No chart chosen, none available, or none of its tiles loaded: say so on a
  // plain surface instead of letting a blank (or a provider's watermark
  // placeholder) read as charted water. The overlays stay live either way.
  var publicChart = mapCharts.selected === '__chs__' ? null : selectedMapChart();
  var missingChart = mapCharts.selected === '__chs__' ? (covered === 'failed' ? 'failed' : '') :
    !mapCharts.rows.length && mapCharts.loading ? '' :
    !publicChart || !publicChart.available ? 'none' :
    covered === 'failed' ? 'failed' : '';
  var chartNotice = blocked ? 'webgl' : a ? missingChart : '';
  var primaryNotice = $('primaryChartUnavailable');
  primaryNotice.hidden = !chartNotice;
  primaryNotice.classList.toggle('notice', !!chartNotice && chartNotice !== 'webgl');
  if (chartNotice) {
    var noticeTitle = chartNotice === 'webgl' ? 'Chart unavailable' : 'No chart available';
    var noticeText = chartNotice === 'webgl'
      ? 'This chart needs WebGL. Try reloading or a WebGL-enabled browser.'
      : chartNotice === 'failed'
        ? 'No tiles of this chart loaded. Boat, AIS, route and range rings stay live.'
        : publicChart ? publicChart.reason : 'Signal K served no usable chart.';
    $('primaryChartUnavailableTitle').textContent = noticeTitle;
    $('primaryChartUnavailableText').textContent = noticeText;
  }
  $('comparisonChartUnavailable').hidden = !comparisonBlocked;
  var stage = $('chartStage');
  var newlyBlocked = (blocked && !stage.classList.contains('chart-blocked')) ||
    (comparisonBlocked && !stage.classList.contains('comparison-blocked'));
  stage.classList.toggle('chart-blocked', blocked);
  stage.classList.toggle('chart-plain', !!chartNotice && chartNotice !== 'webgl');
  var coordinateToolsUnavailable = blocked || !a;
  $('chartMeasureBtn').disabled = coordinateToolsUnavailable || !!chart3D;
  $('chartWeatherBtn').disabled = coordinateToolsUnavailable;
  ['zoomIn','zoomOut'].forEach(function(id) { $(id).disabled = coordinateToolsUnavailable; });
  if (chart3D) { var cam3d = el.ctrBtn.querySelector('.camera-label'); if (cam3d) cam3d.textContent = 'Center'; else el.ctrBtn.textContent = 'Center'; el.ctrBtn.setAttribute('aria-label','Center on boat'); el.ctrBtn.setAttribute('aria-pressed','false'); }
  $('rteBtn').disabled = !!chart3D;
  if (blocked) {
    if (chart3D) stopChart3D(false);
    if (measure.on) finishMeasure();
    window.PalomaWeather?.close(false);
  }
  stage.classList.toggle('comparison-blocked', comparisonBlocked);
  $('chart').inert = blocked || !!chart3D;
  if (newlyBlocked) {
    cancelChartGesture();
    closeMenu();
    if (aisSelection) closeAis(false);
  }
  if (comparingCharts) {
    var sourceLabel = comparisonLayer.source.name + (comparisonBlocked ? ' · WebGL unavailable' : comparisonCovered === 'failed' ? ' · tiles unavailable' : comparisonCovered === 'complete' ? '' : comparisonCovered === 'outside' ? ' · outside coverage' : comparisonCovered === 'loading' ? ' · loading' : ' · incomplete coverage');
    if ($('comparisonSourceLabel').textContent !== sourceLabel) $('comparisonSourceLabel').textContent = sourceLabel;
    $('comparisonPan').setAttribute('transform', el.panG.getAttribute('transform'));
  }
  var PX = function (xy) { return (VB.cx + xy.x * ppm).toFixed(1) + ',' + (VB.cy - xy.y * ppm).toFixed(1); };

  renderWatchZone(ppm);
  renderAnchorPreview(a, ppm);
  var n = renderRecordedTracks(t, a, PX, night);

  // boat marker only with a real position
  var fresh = t - S.lastFixT < GPS_FRESH_MS;
  if (a && S.cur && fresh && PalomaAIS.coordinate(S.cur.lat, S.cur.lon)) {
    var b = toXY(S.cur.lat, S.cur.lon, a);
    el.boatG.removeAttribute('display');
    // Marker orientation uses fresh true heading only; COG is not the bow,
    // and magnetic heading without valid variation is not a true heading.
    var trueHeading = D.hdg && t - D.hdg.t < 10000 ? numOr(D.hdg.v) : null;
    var magnetic = D.hdgM && t - D.hdgM.t < 10000 ? numOr(D.hdgM.v) : null;
    var variation = D.magVar && t - D.magVar.t < 600000 ? numOr(D.magVar.v) : null;
    if (trueHeading != null && (trueHeading < 0 || trueHeading > 2 * Math.PI)) trueHeading = null;
    if (trueHeading == null && magnetic != null && magnetic >= 0 && magnetic <= 2 * Math.PI &&
        variation != null && Math.abs(variation) <= Math.PI) trueHeading = magnetic + variation;
    var markerFixLive = S.posSrc && (S.posSrc !== 'SK' || S.sockState === 'OPEN');
    var bow = !markerFixLive || S.sockState !== 'OPEN' || trueHeading == null ? null : Math.round(PalomaAIS.norm(trueHeading * R2D)) % 360;
    el.boatG.setAttribute('data-heading', bow == null ? 'unknown' : 'known');
    el.boatG.setAttribute('data-position', markerFixLive ? 'fresh' : 'stale');
    el.boatG.setAttribute('aria-label', !markerFixLive ? 'Your boat, stale GPS position'
      : bow == null ? 'Your boat, heading unavailable' : 'Your boat, ' + bow + ' degrees true heading');
    el.boatG.setAttribute('transform', 'translate(' + (VB.cx + b.x * ppm).toFixed(1) + ' ' + (VB.cy - b.y * ppm).toFixed(1) + ')' + (bow == null ? '' : ' rotate(' + bow + ')'));
  } else el.boatG.setAttribute('display', 'none');

  // Recorded track and ghost boat sit above the chart, below the live tools.
  if (history) history.renderChart();

  timed('resources', function () { renderResources(a, ppm); });

  // mark to steer to (drawn in both modes — it is where you are going either way)
  if (cfg.mark && a) {
    var mk = toXY(cfg.mark.lat, cfg.mark.lon, a);
    el.markG.removeAttribute('display');
    el.markG.setAttribute('transform', 'translate(' + (VB.cx + mk.x * ppm).toFixed(1) + ' ' + (VB.cy - mk.y * ppm).toFixed(1) + ')');
  } else el.markG.setAttribute('display', 'none');

  // labels
  var underway = cfg.mapMode === 'underway';
  var src = fresh && S.posSrc ? S.posSrc : 'NONE';
  var anchorState = anchorWatch.snapshot;
  var zoneLabel = anchorState.zone && anchorState.zone.type === 'circle' ? cfg.radius + ' M RADIUS' : anchorState.zone ? anchorState.zone.type.toUpperCase() + ' ZONE' : 'ZONE UNKNOWN';
  el.chartLbl.textContent = (underway ? 'UNDERWAY' : anchorState.on === null ? 'ANCHOR STATE UNKNOWN'
    : cfg.anchorSet ? 'ANCHOR WATCH · ' + zoneLabel : 'ANCHOR UP') + ' · POS ' + src;
  el.trackLbl.textContent = 'TRACK ' + fmtWin(cfg.windowMin) + ' · ' + n + ' PTS';
  renderServerNavigation(t);
  syncMapFs();
  if(!mapOnly){observeAnchorInputs();updateOwnWeather(t);}
  anchorMapUI.render(overlayCurrent(),{underway:underway,ppm:ppm,depth:depthsM().bow,tide:overlayTideRange(),project:a?function(p){var q=toXY(p.lat,p.lon,a);return {x:VB.cx+q.x*ppm,y:VB.cy-q.y*ppm};}:null});

  // distance
  if (cfg.anchorSet && S.dist != null) {
    var big = S.dist >= 1000;
    el.distNum.firstChild.nodeValue = big ? (S.dist / 1000).toFixed(2) : S.dist.toFixed(1);
    el.distUnit.textContent = big ? ' km' : ' m';
    var pct = S.dist / cfg.radius;
    el.distNum.className = 'dnum ' + (S.posLost ? 'warn' : pct > 1 ? 'bad' : pct > .8 ? 'warn' : 'ok');
  } else {
    el.distNum.firstChild.nodeValue = '—';
    el.distUnit.textContent = ' m';
    el.distNum.className = 'dnum ok';
  }


  renderWatchSummary(underway, anchorState, fresh);

  // mode: anchor keeps the sliders and the alarm, underway swaps in the data
  // strip. The anchor alarm itself keeps running either way — raising the
  // anchor is what turns it off, not looking at a different panel. The icon
  // markup is rewritten only when the mode changes: this runs on every frame,
  // and replacing two SVG nodes per frame costs a style pass over the chart.
  var modeName = underway ? 'underway' : 'anchor';
  if (el.modeBtn.dataset.mode !== modeName) {
    el.modeBtn.dataset.mode = modeName;
    emitMapMode(modeName);
    el.modeBtn.innerHTML = underway ? icon('route-passage', 20) + '<span class="ic-t">UNDERWAY</span>'
      : icon('anchor', 20) + '<span class="ic-t">ANCHOR</span>';
  }
  el.modeBtn.className = 'tbtn tab' + (underway ? '' : ' on');
  syncChartReadings();
  if (underway && !routeEditorActive()) renderUnderway(t, a);

  timed('laylines', function () { renderLaylines(a, ppm); });
  timed('predictor', function () { renderPredictor(a, ppm, t); });
  timed('ais', function () { renderAis(a, ppm, t); });

  // Everything below is instruments, not map. Mid-gesture there is no point
  // redrawing any of it — none of it has changed since the last 1 Hz tick.
  if (mapOnly) { perfMark('render:map', performance.now() - _r0); return; }

  // The page-0 gauge cards, and only those: when the column is collapsed to a
  // rail none of them are on screen. The other pages' renderers below still
  // run — they have their own page guards.
  if (cfg.gaugesOpen || curPage === PAGE_BATT) renderBattery(t);
  // The POWER card projects tonight from the record, so the rail needs the
  // history the energy page used to be the only consumer of. One attempt a
  // minute at most: when the endpoint is missing, a per-tick retry would keep
  // the connection busy forever.
  if (cfg.gaugesOpen && !HIST.busy && !HIST.loadedAt && t - histKickAt > 60000) { histKickAt = t; histFetch(); }
  if (cfg.gaugesOpen) timed('gaugeCards', function () { renderGaugeCards(t); });

  timed('tideGauge', renderTideGauge);
  timed('bank', function () { renderBank(t); });
  timed('trends', function () { renderTrends(t); });
  if (history) history.renderRail();

  if (!$('scrim').hidden && dbgOn) renderDebug();
  perfMark('render:full', performance.now() - _r0);
}

function reading(key, value) {
  // `seconds` is how old the source's last report is, which is the age the rail
  // prints ("3 s"), and `age` is the coarse stale tier that colours it. A clock
  // that reports the future is clamped, not trusted.
  var d = D[key];
  return { value: value, age: staleLevel(key),
    seconds: d && d.t ? Math.max(0, Math.round((Date.now() - d.t) / 1000)) : null };
}
function numeric(key) { return reading(key, numOr(dVal(key))); }
function renderBattery(t) {
  window.PalomaInstruments.battery({
    soc: reading('soc', bankSoc()), secondary: reading('epochSoc', Paloma.epochSoc(D, t)),
    volts: numeric('volt'), amps: numeric('amps'), power: numeric('power')
  });
  // The POWER card's projections, both from the boat's own record: tonight's
  // draw is the typical night's consumption at the bank's present voltage, and
  // the sunrise SOC is that same night's learned SOC drop taken off now.
  var avg = HIST.analysis && HIST.analysis.averages ? HIST.analysis.averages.one : null;
  var volts = numOr(dVal('volt'));
  var nightKWh = avg && numOr(avg.nightKWh);
  var ah = nightKWh != null && nightKWh > 0 && volts != null && volts > 1 ? nightKWh * 1000 / volts : null;
  var drop = HIST.loadedAt ? PalomaEnergy.nightSocDrop(HIST.series, t) : null;
  var soc = bankSoc();
  var sunrise = drop != null && soc != null ? Math.max(0, Math.min(1, soc - drop)) : null;
  // Paloma reports no per-circuit load, so the fridge draw stays an em dash
  // until one is wired; it is never inferred from the total DC load.
  window.PalomaInstruments.overnight({ ah: ah, sunrise: sunrise, fridge: null });
}
function renderGaugeCards(t) {
  // wind
  var wkn = windKn(), wdg = windDeg();
  // The dial is north-up. Apparent angle is relative to the bow, so it
  // needs a fresh true heading before it can be drawn on this compass.
  var heading = numOr(dVal('hdg'));
  wdg = wdg == null || heading == null || isStale('hdg') ? null : (wdg + heading * R2D + 360) % 360;
  var tws = numOr(dVal('trueWind')), twd = numOr(dVal('trueWindDirection'));
  twd = twd == null ? null : (twd * R2D % 360 + 360) % 360;
  var gauges = window.PalomaInstruments;
  // "gust" is a short peak, not the session: the highest apparent wind of the
  // last ten minutes, which is what a gust reading means on the rail.
  var gustKn = gustPeak10m(Date.now());
  var awaRad = numOr(dVal('windAng'));
  gauges.wind({
    apparent: reading('windSpd', wkn), direction: { value: wdg, age: Math.max(staleLevel('windAng'), staleLevel('hdg')) },
    apparentAngle: reading('windAng', awaRad == null ? null : awaRad * R2D),
    trueSpeed: reading('trueWind', tws == null ? null : tws * KN), trueDirection: reading('trueWindDirection', twd),
    gust: gustKn
  });

  var depths = depthsM(), keelNow = depthM(), nowTick = Date.now();
  // "min 1 h": the shallowest sounding of the last hour, sampled as the rail
  // renders and dropped as it ages out. A stale sounder contributes nothing,
  // and the 24 h line beside it is the hourly mean from the shared history.
  if (keelNow != null && staleLevel('depth') === 0) depthHour.push([nowTick, keelNow]);
  while (depthHour.length && nowTick - depthHour[0][0] > 3600000) depthHour.shift();
  var min1h = null;
  depthHour.forEach(function (row) { if (min1h == null || row[1] < min1h) min1h = row[1]; });
  window.PalomaDepth.update({
    belowKeel: keelNow, waterline: depths.wl, keel: depths.keel, bow: depths.bow,
    waterCelsius: tempC('wtemp'), depthAge: staleLevel('depth'), temperatureAge: staleLevel('wtemp'),
    min1h: keelNow == null ? null : min1h,
    seconds: D.depth && D.depth.t ? Math.max(0, Math.round((nowTick - D.depth.t) / 1000)) : null
  });

  // The primary SOC and electrical bank can have independent sources.


  // Keep the system total and per-controller readings independent.
  var yields = [], states = [];
  var arrays = Paloma.solar.map(function (controller, i) {
    var n = i + 1, key = 's' + n, state = dVal(key + 'st');
    yields.push(isStale('y' + n) ? null : yieldWh('y' + n));
    if (state && !isStale(key + 'st')) states.push(controller.label + ' ' + state);
    return { watts: numeric(key), amps: numeric(key + 'a') };
  });
  gauges.solar({ watts: numeric('solarW'), amps: numeric('solarA'), yieldWh: Paloma.sumComplete(yields), states: states, arrays: arrays });

  gauges.climate({
    // CLIMATE shows the ambient three: outside air temperature (the cabin
    // sensor stands in when no outside probe reports), sea-water temperature,
    // and relative humidity. Inside temperature is a comfort reading, not a
    // helm one, and the design does not put it on the rail.
    air: D.otemp ? reading('otemp', tempC('otemp')) : reading('itemp', tempC('itemp')),
    water: reading('wtemp', tempC('wtemp')),
    humidity: D.ohum ? reading('ohum', ratio01('ohum')) : reading('hum', ratio01('hum')),
    status: !D.itemp && !D.otemp ? 'Sensors not reporting' : isStale('itemp') || isStale('otemp') ? 'Some readings stale' : 'Sensors live'
  });

  // NEXT WAYPOINT: the same target the underway strip and the status bar use, so
  // the rail, the strip and the bar can never point at different places.
  var cogRad = numOr(dVal('cog')), sogMs = numOr(dVal('sog'));
  var sogKn = sogMs == null ? null : sogMs * KN;
  var target = courseNext() || cfg.mark;
  var have = !!(target && S.cur);
  var wpDist = have ? distM(S.cur.lat, S.cur.lon, target.lat, target.lon) : null;
  gauges.waypoint({
    name: '', distance: wpDist, bearing: have ? bearingTo(S.cur, target) : null,
    // ETA only means something while actually closing on the mark.
    eta: wpDist != null && sogKn != null && sogKn > 0.3 ? Date.now() + wpDist / 1852 / sogKn * 3600000 : null,
    following: have ? courseFollowing() : null,
    age: have ? Math.max(staleLevel('pos'), staleLevel('cog')) : 1,
    seconds: have && S.lastFixT ? Math.max(0, Math.round((Date.now() - S.lastFixT) / 1000)) : null
  });

  // COURSE — course over ground, and what it is worth: SOG, and VMG toward the
  // mark being steered to. With no mark, VMG is the component along the true
  // wind angle, which is what "are we getting upwind" means under sail.
  var cogDeg = cogRad == null ? null : ((cogRad * R2D) % 360 + 360) % 360;
  var vmg = null;
  if (sogKn != null && cogDeg != null) {
    if (target && S.cur) vmg = sogKn * Math.cos((bearingTo(S.cur, target) - cogDeg) * D2R);
    else { var windNow = trueWind(); if (windNow && windNow.twa != null) vmg = sogKn * Math.cos(windNow.twa * D2R); }
  }
  gauges.course({
    cog: reading('cog', cogDeg), sog: reading('sog', sogKn),
    vmg: { value: vmg, age: Math.max(staleLevel('cog'), staleLevel('sog')), seconds: null }
  });

  var nowMs = Date.now();
  if (nowMs - hourChartsAt > 15000) {
    hourChartsAt = nowMs;
    gauges.history(hb, nowMs);
    window.PalomaDepth.history(hb, nowMs);
  }
}
var hourChartsAt = 0;
// [epoch ms, below-keel metres] for the last hour, for the rail's "min 1 h".
var depthHour = [];
// [epoch ms, apparent wind kn] for the last ten minutes, for the rail's "gust".
var gustWindow = [];
function gustPeak10m(nowMs) {
  while (gustWindow.length && nowMs - gustWindow[0][0] > 600000) gustWindow.shift();
  var peak = null;
  gustWindow.forEach(function (row) { if (peak == null || row[1] > peak) peak = row[1]; });
  return peak;
}

/* ---------- laylines ----------
 * Wind FROM twd, so close-hauled headings are twd +/- theta. With my TWA sign
 * (+ = wind on starboard), heading twd+theta gives twa = -theta, i.e. PORT
 * tack; twd-theta is STARBOARD. The mark's laylines are those same two
 * directions drawn back downwind from the mark: cross one and you can lay the
 * mark on that tack. The tack point is where the course you are actually
 * sailing meets the other one.
 */
/* ---------- routes + waypoints overlay ---------- */
var resHtml = null, resLabHtml = null;
/* ---------- our nameplates: route and waypoint names ----------
 * These are OUR overlays, not charted features, and they must read that way.
 * Each one is a single 12 px line (never wrapped, truncated with an ellipsis)
 * on a near-solid plate, so it stays legible over deep water, over the yellow
 * shoal and over the chart's own type. The chart raster's place names and
 * soundings are left exactly as the source draws them.
 *
 * Declutter: ranks matter before positions. Preview first, then the active
 * course, then everything else — and inside a rank, nearest the boat. The
 * first candidate slot that touches neither an accepted plate nor the tool
 * rail wins; the rest are dropped, because a route keeps its line and its
 * points, so dropping only the name costs the pilot nothing but clutter.
 * The phone keeps one nameplate: at 390 px there is no room to tell four
 * labels apart, and the route lines still show where they run.
 */
var LABEL_PX = 12, LABEL_PAD_X = 5, LABEL_TOP = 12, LABEL_BOTTOM = 4, LABEL_GAP = 3;
var LABEL_SLOTS = [
  { side: 'right', dy: -5 }, { side: 'right', dy: 21 },
  { side: 'left', dy: -5 }, { side: 'left', dy: 21 },
  { side: 'center', dy: -14 }, { side: 'center', dy: 27 }
];
var labelCtx = null, labelFontStack = null;
function labelWidth(text) {
  if (!labelCtx) labelCtx = document.createElement('canvas').getContext('2d');
  if (labelFontStack == null) {
    labelFontStack = (getComputedStyle(document.documentElement).getPropertyValue('--font-ui') || '').trim() || 'sans-serif';
  }
  labelCtx.font = '600 ' + LABEL_PX + 'px ' + labelFontStack;
  return labelCtx.measureText(text).width;
}
// One line, ellipsis — a clamped name is better than a second line that
// grows the plate over the soundings it is meant to sit above.
function fitLabel(name, maxW) {
  var t = String(name);
  if (labelWidth(t) <= maxW) return t;
  while (t.length > 1 && labelWidth(t + '…') > maxW) t = t.slice(0, -1);
  return t.replace(/[\s·,–-]+$/, '') + '…';
}
function boxesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
/* Anything of ours that floats over the map — the tool rail, the basemap/Sonar
 * chips, the scale bar, the shared camera — is an occluder: a nameplate that
 * lands under one is unreadable and looks truncated. Their rects are viewport
 * CSS px, the plates are in panG units, so convert against the stage's origin. */
var LABEL_OCCLUDERS = '#chartToolRail,.map-sources,#chartScale,#comparisonLabels,#activeLegBadge,#watchSummary';
function labelOccluders(left, top) {
  var stage = document.getElementById('chartStage');
  if (!stage) return [];
  var origin = stage.getBoundingClientRect(), boxes = [];
  var nodes = document.querySelectorAll(LABEL_OCCLUDERS);
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i], r = node.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    if (node.hidden || getComputedStyle(node).display === 'none') continue;
    boxes.push({ left: left + r.left - origin.left - LABEL_GAP,
      right: left + r.right - origin.left + LABEL_GAP,
      top: top + r.top - origin.top - LABEL_GAP,
      bottom: top + r.bottom - origin.top + LABEL_GAP });
  }
  return boxes;
}
function resourceLabels(labels, ppm) {
  if (!labels.length) return '';
  var out = '', placed = 0;
  var left = view.mx * ppm, top = -view.my * ppm;
  // The breakpoint is the VIEWPORT, not the chart pane: the helm at 1024 keeps a
  // 609 px chart beside the instrument column and still has room for four names.
  var maxLabels = document.documentElement.clientWidth < 720 ? 1 : 4;
  var frame = { left: left + 4, right: left + VB.w - 4, top: top + 4, bottom: top + VB.h - 4 };
  var occluders = labelOccluders(left, top);
  var boat = { x: left + VB.cx, y: top + VB.cy };
  var occupied = [];
  labels.sort(function (a, b) {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return Math.hypot(a.point.x - boat.x, a.point.y - boat.y) -
           Math.hypot(b.point.x - boat.x, b.point.y - boat.y);
  });
  for (var n = 0; n < labels.length && placed < maxLabels; n++) {
    var label = labels[n];
    // leave room for the plate, the rail and the viewport edge before measuring
    var maxW = Math.min(170, VB.w - 40);
    var text = fitLabel(label.name, maxW);
    var width = labelWidth(text);
    var slot, box, x, y, ok;
    for (var s = 0; s < LABEL_SLOTS.length; s++) {
      slot = LABEL_SLOTS[s];
      y = label.point.y - top + slot.dy;
      x = slot.side === 'right' ? label.point.x - left + 10
        : slot.side === 'left' ? label.point.x - left - 10 - width
        : label.point.x - left - width / 2;
      // The collision box is the plate plus the gap we want around it, so two
      // names never sit flush against each other either.
      box = { left: x - LABEL_PAD_X - LABEL_GAP + left, right: x + width + LABEL_PAD_X + LABEL_GAP + left,
        top: y - LABEL_TOP - LABEL_GAP + top, bottom: y + LABEL_BOTTOM + LABEL_GAP + top };
      ok = box.left >= frame.left && box.right <= frame.right &&
           box.top >= frame.top && box.bottom <= frame.bottom;
      if (ok) for (var q = 0; q < occluders.length; q++) {
        if (boxesOverlap(box, occluders[q])) { ok = false; break; }
      }
      if (ok) for (var o = 0; o < occupied.length; o++) {
        if (boxesOverlap(box, occupied[o])) { ok = false; break; }
      }
      if (ok) break;
    }
    if (!ok) continue;          // no free slot: the line and points still show
    occupied.push(box);
    placed++;
    out += '<g class="reslab' + (label.priority ? ' on' : '') + '">' +
      '<rect class="resplate" x="' + (x - LABEL_PAD_X).toFixed(1) + '" y="' + (y - LABEL_TOP).toFixed(1) +
        '" width="' + (width + LABEL_PAD_X * 2).toFixed(1) + '" height="' + (LABEL_TOP + LABEL_BOTTOM) +
        '" rx="3"/>' +
      '<text class="restxt" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '">' + escXml(text) + '</text></g>';
  }
  return out;
}
function renderResources(a, ppm) {
  var out = '';
  if (!a) {
    if (out !== resHtml) { resHtml = out; el.resG.innerHTML = out; }
    if (out !== resLabHtml) { resLabHtml = out; el.resLabG.innerHTML = out; }
    return;
  }
  var PX = function (p) { var q = toXY(p.lat, p.lon, a);
    return { x: VB.cx + q.x * ppm, y: VB.cy - q.y * ppm }; };
  var onScreen = function (p) {
    var x = p.x - view.mx * ppm, y = p.y + view.my * ppm;
    return x >= 0 && x <= VB.w && y >= 0 && y <= VB.h;
  };
  var course = currentCourse();
  var activeRouteId = course && course.activeRoute ? hrefId(course.activeRoute.href) : null;
  var destId = course && course.nextPoint && course.nextPoint.href
    ? hrefId(course.nextPoint.href) : null;
  var k, i;

  var labels = [], highlighted = '';
  if (wxOverlays.route) for (k in RES.routes) {
    var pts = featPts(RES.routes[k]);
    if (pts.length < 2) continue;
    var editing = ED.on && ED.id === k;
    if (editing) continue;                     // the editor draws its own copy
    var scr = pts.map(PX);
    var labelPoint = scr.find(onScreen);
    if (!labelPoint) {
      for (i = 1; i < scr.length && !labelPoint; i++) {
        labelPoint = predLabelAt(scr[i - 1].x, scr[i - 1].y, scr[i].x, scr[i].y, ppm);
      }
    }
    if (!labelPoint) continue;
    var on = k === activeRouteId, selected = resourcePreview === 'routes:' + k;
    var coordinates = scr.map(function (s) { return s.x.toFixed(1) + ',' + s.y.toFixed(1); }).join(' ');
    var line = on || selected ? '<polyline class="rte-casing" points="' + coordinates + '"/>' : '';
    line += '<polyline class="rte' + (on ? ' on' : '') + (selected ? ' route-preview' : '') + '" points="' + coordinates + '"/>';
    for (i = 0; i < scr.length; i++) {
      if (!onScreen(scr[i])) continue;
      line += '<circle class="rtept' + (on ? ' rteptOn' : '') + '" cx="' + scr[i].x.toFixed(1) +
        '" cy="' + scr[i].y.toFixed(1) + '" r="' + (on || selected ? 4 : 2.5) + '"/>';
    }
    if (on || selected) highlighted += line;
    else out += line;
    labels.push({ point: labelPoint, name: RES.routes[k].name || 'Route', priority: selected ? 2 : on ? 1 : 0 });
  }

  if (wxOverlays.route) out += highlighted;
  if (wxOverlays.waypoints) for (k in RES.waypoints) {
    var wp = featPts(RES.waypoints[k])[0];
    if (!wp) continue;
    var s = PX(wp);
    if (!onScreen(s)) continue;
    var isDest = k === destId, preview = resourcePreview === 'waypoints:' + k;
    out += '<path class="wpt' + (isDest ? ' on' : '') + (preview ? ' wpt-preview' : '') + '" transform="translate(' + s.x.toFixed(1) + ' ' +
      s.y.toFixed(1) + ')" d="M0 -8 L8 0 L0 8 L-8 0 Z"/>';
    labels.push({ point: s, name: RES.waypoints[k].name || 'Waypoint', priority: preview ? 2 : isDest ? 1 : 0 });
  }

  // the leg being sailed, straight from the server's course
  var np = courseNext(), pp = coursePrev();
  if (wxOverlays.route && np && pp) {
    var a1 = PX(pp), b1 = PX(np);
    out += '<polyline class="rte on active-leg" points="' +
      a1.x.toFixed(1) + ',' + a1.y.toFixed(1) + ' ' + b1.x.toFixed(1) + ',' + b1.y.toFixed(1) + '"/>';
  }

  var lab = resourceLabels(labels, ppm);
  if (lab !== resLabHtml) { resLabHtml = lab; el.resLabG.innerHTML = lab; }

  // whatever is being edited, drawn live
  if (ED.on) {
    var es = ED.pts.map(PX);
    // the ghost of where a dragged point started
    if (ED.drag && ED.drag.moved && ED.drag.from) {
      var gh = PX(ED.drag.from);
      out += '<circle class="edghost" cx="' + gh.x.toFixed(1) + '" cy="' + gh.y.toFixed(1) + '" r="16"/>';
    }
    // a saved waypoint within snapping range
    if (ED.snap) {
      var sn = PX(ED.snap);
      out += '<circle class="edsnap" cx="' + sn.x.toFixed(1) + '" cy="' + sn.y.toFixed(1) + '" r="26"/>';
    }
    if (es.length > 1) {
      var edge = es.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
      out += '<polyline class="edln-casing" points="' + edge + '"/><polyline class="edln" points="' + edge + '"/>';
      // insert affordances: a tap anywhere on the leg inserts, the cross marks it
      for (i = 1; i < es.length; i++) {
        if (Math.hypot(es[i].x - es[i - 1].x, es[i].y - es[i - 1].y) < 44) continue;
        var mx = (es[i - 1].x + es[i].x) / 2, my = (es[i - 1].y + es[i].y) / 2;
        out += '<g class="edins" transform="translate(' + mx.toFixed(1) + ' ' + my.toFixed(1) + ')">' +
          '<circle r="11"/><path d="M-4.5 0h9M0 -4.5v9"/></g>';
      }
    }
    for (i = 0; i < es.length; i++) {
      var on = i === ED.sel;
      out += '<circle class="edpt' + (on ? ' sel' : '') + '" cx="' + es[i].x.toFixed(1) + '" cy="' + es[i].y.toFixed(1) +
        '" r="' + (on ? 10 : 7) + '"/>' +
        '<text class="ednum" x="' + es[i].x.toFixed(1) + '" y="' + (es[i].y + 3.5).toFixed(1) +
        '" text-anchor="middle">' + (i + 1) + '</text>';
    }
  }
  if (out !== resHtml) { resHtml = out; el.resG.innerHTML = out; }
}

var LAYLINE_MIN_TWS = 3;   // kn; below this the true-wind direction is mostly noise
var llHtml = null;
function bearingVec(deg) { var r = deg * D2R; return { x: Math.sin(r), y: Math.cos(r) }; }
/* Intersection of ray p+s*d1 with line q+u*d2; null if parallel. */
function rayMeet(p, d1, q, d2) {
  var det = d2.x * d1.y - d1.x * d2.y;
  if (Math.abs(det) < 1e-9) return null;
  var rx = q.x - p.x, ry = q.y - p.y;
  var s = (d2.x * ry - rx * d2.y) / det;
  return { s: s, x: p.x + s * d1.x, y: p.y + s * d1.y };
}
function angDiff(a, b) { return Math.abs(((a - b + 540) % 360) - 180); }

function renderLaylines(a, ppm) {
  var out = '';
  var tw = cfg.mark && S.cur && a ? trueWind() : null;
  // Below about 3 kn the true-wind direction is mostly noise, and a layline
  // drawn from noise is worse than none at all.
  if (tw && tw.tws >= LAYLINE_MIN_TWS) {
    var brg = bearingTo(S.cur, cfg.mark);
    var ta = tackAngle(tw.tws), th = ta.deg;
    // only meaningful when the mark is genuinely upwind — otherwise you just
    // sail straight at it and laylines say nothing
    if (angDiff(brg, tw.twd) < th + 5) {
      var B = toXY(S.cur.lat, S.cur.lon, a), M = toXY(cfg.mark.lat, cfg.mark.lon, a);
      var dPort = bearingVec(tw.twd + th), dStbd = bearingVec(tw.twd - th);
      var dist = Math.hypot(M.x - B.x, M.y - B.y);
      var L = clamp(dist * 2.2, 300, 60000);
      var PX = function (p) { return (VB.cx + p.x * ppm).toFixed(1) + ',' + (VB.cy - p.y * ppm).toFixed(1); };
      var ray = function (p, d, len) { return { x: p.x - d.x * len, y: p.y - d.y * len }; };

      // the two laylines, drawn downwind from the mark
      var pEnd = ray(M, dPort, L), sEnd = ray(M, dStbd, L);
      out += '<polyline class="llP" points="' + PX(M) + ' ' + PX(pEnd) + '"/>' +
             '<polyline class="llS" points="' + PX(M) + ' ' + PX(sEnd) + '"/>' +
             '<text class="lltxt" fill="var(--am)" x="' + (VB.cx + pEnd.x * ppm).toFixed(1) +
               '" y="' + (VB.cy - pEnd.y * ppm - 6).toFixed(1) + '" text-anchor="middle">PORT</text>' +
             '<text class="lltxt" fill="var(--cy)" x="' + (VB.cx + sEnd.x * ppm).toFixed(1) +
               '" y="' + (VB.cy - sEnd.y * ppm - 6).toFixed(1) + '" text-anchor="middle">STBD</text>';

      // the tack: sail the current board until it meets the other layline
      var onPort = tw.twa != null && tw.twa < 0;
      var myDir = onPort ? dPort : dStbd;
      var other = onPort ? dStbd : dPort;
      var hit = rayMeet(B, myDir, M, other);
      if (hit && hit.s > 0 && hit.s < L * 3) {
        out += '<polyline class="' + (onPort ? 'llP' : 'llS') + ' llNow" points="' + PX(B) + ' ' + PX(hit) + '"/>' +
               '<circle class="llPt" cx="' + (VB.cx + hit.x * ppm).toFixed(1) +
                 '" cy="' + (VB.cy - hit.y * ppm).toFixed(1) + '" r="6"/>' +
               '<text class="lltxt" fill="var(--ink)" x="' + (VB.cx + hit.x * ppm).toFixed(1) +
                 '" y="' + (VB.cy - hit.y * ppm - 11).toFixed(1) + '" text-anchor="middle">TACK ' +
                 fmtDist(hit.s) + '</text>';
      }
      // say which angle this is drawn at, and whether it was learned or assumed
      out += '<text class="lltxt" fill="var(--sub)" x="' + (VB.cx + M.x * ppm).toFixed(1) +
        '" y="' + (VB.cy - M.y * ppm + 26).toFixed(1) + '" text-anchor="middle">' +
        th + '° ' + (ta.learned ? 'LEARNED' : 'ASSUMED') + '</text>';
    }
  }
  if (out !== llHtml) { llHtml = out; el.llG.innerHTML = out; }
}

/* ---------- COG predictor ----------
 * Where she ends up in PRED_MIN minutes at the present speed and course over
 * ground: the same construction as the one-minute leaders on the AIS targets,
 * drawn ten times longer because our own course is known far better than
 * theirs. Dead reckoning, not a forecast — it assumes nothing changes.
 *
 * COG and not heading, deliberately. The question this line answers is where
 * the water is taking her, which in any tide is a different line from where the
 * bow points, and the difference between them is the whole reason to draw it.
 *
 * Below PRED_MIN_SOG a GPS course is noise, and a ten-minute vector built from
 * noise sweeps the screen like a searchlight. */
var PRED_MIN = 10;          // minutes projected ahead
var PRED_MIN_SOG = 0.4;     // kn; under this there is no course to speak of
// Deliberately not staleLevel(): the shared rule greys these at 45 s, which is
// fine for a readout and far too old for a line you steer by.
var PRED_MAX_AGE = 10000;   // ms
var predHtml = null;
/* Where to put the label, and which way to offset it from there.
 *
 * Ten minutes of travel is routinely several screens long — at the default zoom
 * it is nine of them — so a label pinned to the tip gets drawn far outside the
 * viewport, and the feature reads as an unexplained ray running off the edge.
 * Label the tip when the tip can be seen, otherwise label the line just inside
 * the edge it leaves by.
 *
 * These are panG coordinates, which the pan offsets, so the visible box is the
 * viewport shifted by it. Note the boat herself is often outside that box —
 * dragging the chart moves the view off her — so this is a full Liang-Barsky
 * clip of the segment and not just its exit half.
 *
 * Returns { x, y, s }: the anchor point, and the direction to offset from it —
 * +1 outward past the tip, -1 back inward from the edge. null when the line
 * never crosses the view, where there is nothing worth labelling. */
function predLabelAt(bx, by, ex, ey, ppm) {
  var x0 = view.mx * ppm, y0 = -view.my * ppm, x1 = x0 + VB.w, y1 = y0 + VB.h;
  if (ex >= x0 && ex <= x1 && ey >= y0 && ey <= y1) return { x: ex, y: ey, s: 1 };
  var dx = ex - bx, dy = ey - by, t0 = 0, t1 = 1;
  var lim = [[-dx, bx - x0], [dx, x1 - bx], [-dy, by - y0], [dy, y1 - by]];
  for (var i = 0; i < 4; i++) {
    var p = lim[i][0], q = lim[i][1];
    if (p === 0) { if (q < 0) return null; continue; }   // parallel to this edge, and outside it
    var r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return t1 > t0 ? { x: bx + dx * t1, y: by + dy * t1, s: -1 } : null;
}
function renderPredictor(a, ppm, t) {
  var out = '';
  var sog = D.sog && t - D.sog.t < PRED_MAX_AGE ? numOr(D.sog.v) : null;
  var cogR = D.cog && t - D.cog.t < PRED_MAX_AGE ? numOr(D.cog.v) : null;
  var cog = cogR == null ? null : ((cogR * R2D) % 360 + 360) % 360;
  // The iPad's own GPS carries both, and is the only source for either when the
  // dash is open on a phone with the boat's instruments off.
  if ((sog == null || cog == null) && S.gps && t - S.gps.t < GPS_FRESH_MS) {
    if (sog == null) sog = numOr(S.gps.sog);
    if (cog == null) cog = numOr(S.gps.cog);
  }

  if (a && S.cur && t - S.lastFixT < GPS_FRESH_MS &&
      sog != null && cog != null && sog * KN >= PRED_MIN_SOG) {
    var B = toXY(S.cur.lat, S.cur.lon, a), d = bearingVec(cog);
    var dist = sog * PRED_MIN * 60;
    var bx = VB.cx + B.x * ppm, by = VB.cy - B.y * ppm;
    var ex = bx + d.x * dist * ppm, ey = by - d.y * dist * ppm;
    var len = Math.hypot(ex - bx, ey - by);
    // Zoomed far out, ten minutes is a few pixels: shorter than the boat marker
    // itself, and the label would sit on top of it. Nothing useful to draw.
    if (len > 14) {
      var ux = (ex - bx) / len, uy = (ey - by) / len;
      var nx = -uy, ny = ux;                            // perpendicular, screen px
      var tick = function (fx, fy, h) {
        return '<line class="predT" x1="' + (fx + nx * h).toFixed(1) + '" y1="' + (fy + ny * h).toFixed(1) +
               '" x2="' + (fx - nx * h).toFixed(1) + '" y2="' + (fy - ny * h).toFixed(1) + '"/>';
      };
      out = '<polyline class="pred" points="' + bx.toFixed(1) + ',' + by.toFixed(1) + ' ' +
            ex.toFixed(1) + ',' + ey.toFixed(1) + '"/>';
      // A tick every other minute turns the line into a scale rather than just
      // a direction: "will I clear that in two minutes" is the actual question.
      // Dropped once they crowd, which happens well before the line gets short.
      if (len > 90) for (var k = 2; k < PRED_MIN; k += 2)
        out += tick(bx + (ex - bx) * k / PRED_MIN, by + (ey - by) * k / PRED_MIN, 4);
      // Label the tip where it can be seen, otherwise the line just inside the
      // edge it leaves by. One sign flip does both: outward past the tip, or
      // back inward from the edge, and the text-anchor follows it so the label
      // always falls on the side with room for it.
      var lab = predLabelAt(bx, by, ex, ey, ppm);
      if (lab && lab.s > 0) out += tick(ex, ey, 7);   // an end cap nobody can see is just cost
      if (lab) out += '<text class="legtxt" fill="var(--cy)" x="' + (lab.x + ux * 13 * lab.s).toFixed(1) +
        '" y="' + (lab.y + uy * 13 * lab.s + 4).toFixed(1) + '" text-anchor="' +
        (ux * lab.s > 0.25 ? 'start' : ux * lab.s < -0.25 ? 'end' : 'middle') + '">' +
        PRED_MIN + ' MIN · ' + fmtDist(dist) + '</text>';
    }
  }
  if (out !== predHtml) { predHtml = out; el.predG.innerHTML = out; }
}

/* ---------- route editor ----------
 * An explicit edit mode: tap water to append, tap a leg to insert, drag a point
 * to move it. Points are held locally while editing and written back as one
 * resource on save — to the route that was opened, so an edit never forks a
 * second route. Every mutation is undoable, and the draft autosaves. */
var ED = { on: false, id: null, name: 'Route', pts: [], sel: -1, valid: null, pairedToken: null,
  undo: [], redo: [], moves: [], drag: null, snap: null, moving: -1, insertAt: -1,
  draftAt: 0, restored: false };
var ED_DRAFT_KEY = 'aw.route.draft';
var ED_SNAP_PX = 40;       // release a point this close to a saved waypoint and it snaps
var ED_GRAB_PX = 22;       // 44 px diameter target around every point
var ED_LEG_PX = 20;        // a tap this close to a leg inserts a point on it
function routeEditorActive() { return ED.on && !chartSurface; }
function edCopyPts(pts) {
  return (pts || []).map(function (p) { return { lat: p.lat, lon: p.lon }; });
}
function edSnapshot() { return { pts: edCopyPts(ED.pts), sel: ED.sel }; }
function edApply(s) { ED.pts = edCopyPts(s.pts); ED.sel = s.sel; }
function edPush(before) {
  ED.undo.push(before || edSnapshot());
  if (ED.undo.length > 80) ED.undo.shift();
  ED.redo.length = 0;
}
/* One place that autosaves the draft and repaints. */
function edCommit(mapOnly) {
  ED.sel = Math.min(ED.sel, ED.pts.length - 1);
  edDraftSave();
  renderEditUI();
  if (mapOnly) scheduleRender(true); else render();
}
function edUndo() {
  if (!ED.undo.length) return;
  ED.redo.push(edSnapshot()); edApply(ED.undo.pop());
  ED.moving = -1; ED.insertAt = -1; edLive(null); edCommit();
}
function edRedo() {
  if (!ED.redo.length) return;
  ED.undo.push(edSnapshot()); edApply(ED.redo.pop());
  ED.moving = -1; ED.insertAt = -1; edLive(null); edCommit();
}
function edDraftSave() {
  if (!ED.on) return;
  ED.draftAt = Date.now();
  LS.set(ED_DRAFT_KEY, { id: ED.id, name: ED.name, pts: edCopyPts(ED.pts), at: ED.draftAt });
}
function edDraftRead(id) {
  var d = LS.get(ED_DRAFT_KEY, null);
  return d && Array.isArray(d.pts) && d.id === (id || null) &&
    d.pts.length && d.pts.every(function (p) {
      return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
        Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
    }) ? d : null;
}
function edDraftClear() { LS.del(ED_DRAFT_KEY); }
/* Editing a saved route starts with the whole route on screen; otherwise the
 * first drag happens outside the view and reads as "nothing responds". */
function edFit(pts) {
  if (!pts || pts.length < 2) return;
  var minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  pts.forEach(function (p) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
  });
  var focus = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
  if (maxLon - minLon > 180) focus = pts[0];
  if (pts.length > 1 && maxLon - minLon <= 180) {
    var edge = toXY(maxLat, maxLon, { lat: minLat, lon: minLon });
    var px = Math.min((VB.w - 80) / Math.max(Math.abs(edge.x), 1), (VB.h - 80) / Math.max(Math.abs(edge.y), 1));
    cfg.zoom = clampChartZoom(px / chartScaleBase());
  }
  var ref = centerRef();
  if (ref) {
    var c = toXY(focus.lat, focus.lon, ref);
    view.mx = c.x; view.my = c.y;   // put the route in the middle of the view
  }
  view.browse = focus; view.follow = false;
}
function edStart(id) {
  if (ED.on) return;
  var r = id ? RES.routes[id] : null;
  ED.on = true; ED.id = id || null; ED.valid = readNavContext(); ED.pairedToken = cfg.token;
  ED.undo = []; ED.redo = []; ED.moves = []; ED.drag = null; ED.snap = null;
  ED.moving = -1; ED.insertAt = -1;
  var draft = edDraftRead(id);
  if (draft) {
    ED.name = draft.name || (r ? (r.name || 'Route') : 'Route ' + (Object.keys(RES.routes).length + 1));
    ED.pts = edCopyPts(draft.pts); ED.draftAt = draft.at; ED.restored = true;
  } else {
    ED.name = r ? (r.name || 'Route') : 'Route ' + (Object.keys(RES.routes).length + 1);
    ED.pts = r ? featPts(r) : []; ED.restored = false;
  }
  ED.sel = -1;
  closeRoutes();
  edFit(ED.pts);
  renderEditUI();
  render();
}
function edStop(keepDraft) {
  if (!keepDraft) edDraftClear();
  ED.on = false; ED.id = null; ED.pts = []; ED.sel = -1;
  ED.undo = []; ED.redo = []; ED.moves = []; ED.drag = null; ED.snap = null;
  ED.moving = -1; ED.insertAt = -1; ED.restored = false;
  edLive(null);
  renderEditUI(); render();
}
/* Append at the end unless `at` names an insert position. */
function edAdd(lat, lon, at) {
  var before = edSnapshot();
  var i = at == null ? ED.pts.length : clamp(at, 0, ED.pts.length);
  ED.pts.splice(i, 0, { lat: lat, lon: lon });
  ED.sel = i;
  ED.moving = -1; ED.insertAt = -1;
  edPush(before); edCommit();
}
function edMovePoint(i, lat, lon) {
  if (i < 0 || i >= ED.pts.length) return;
  var before = edSnapshot();
  ED.pts[i] = { lat: lat, lon: lon };
  ED.moves.push({ i: i, before: before.pts[i] });
  ED.moving = -1; ED.insertAt = -1;
  edPush(before); edCommit();
}
function edUndoMove() {
  var m = ED.moves.pop();
  if (!m || m.i < 0 || m.i >= ED.pts.length) { renderEditUI(); return; }
  var before = edSnapshot();
  ED.pts[m.i] = { lat: m.before.lat, lon: m.before.lon };
  ED.sel = m.i;
  edPush(before); edCommit();
}
function edDeleteSel() {
  if (ED.sel < 0) return;
  var before = edSnapshot();
  ED.pts.splice(ED.sel, 1);
  ED.sel = Math.min(ED.sel, ED.pts.length - 1);
  ED.moves = []; ED.moving = -1; ED.insertAt = -1;
  edPush(before); edCommit();
}
/* Nearest editable point to a viewBox coordinate, within grab range. */
function edHit(v, a, ppm) {
  if (!ED.on || !a) return -1;
  var best = -1, bd = ED_GRAB_PX * ED_GRAB_PX;
  for (var i = 0; i < ED.pts.length; i++) {
    var q = toXY(ED.pts[i].lat, ED.pts[i].lon, a);
    var dx = (VB.cx + q.x * ppm) - view.mx * ppm - v.x;
    var dy = (VB.cy - q.y * ppm) + view.my * ppm - v.y;
    var d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = i; }
  }
  return best;
}
/* Nearest draft leg to a viewBox coordinate: the index the new point goes
 * after, or -1. */
function edLegAt(v, a) {
  if (!a || ED.pts.length < 2) return -1;
  var best = -1, bd = ED_LEG_PX;
  var scr = ED.pts.map(function (p) { return chartPixel(p, a); });
  for (var i = 1; i < scr.length; i++) {
    var hit = segmentHit(v, scr[i - 1], scr[i]);
    if (hit.distance <= bd) { bd = hit.distance; best = i - 1; }
  }
  return best;
}
/* Nearest saved waypoint to a screen point, for the snap ring. */
function edSnapAt(x, y, a) {
  var best = null, bd = ED_SNAP_PX;
  if (!a) return null;
  Object.keys(RES.waypoints).forEach(function (id) {
    var p = featPts(RES.waypoints[id])[0];
    if (!p) return;
    var s = chartPixel(p, a), d = Math.hypot(s.x - x, s.y - y);
    if (d <= bd) {
      bd = d;
      best = { id: id, name: RES.waypoints[id].name || 'Waypoint', lat: p.lat, lon: p.lon };
    }
  });
  return best;
}
/* Live distance and bearing for the leg the moved point belongs to, drawn next
 * to the point. Nothing about the rest of the screen moves. */
function edLive(pt, i) {
  var box = el.edLive; if (!box) return;
  var label = el.edSnap;
  if (!pt || i == null || i < 0) {
    box.hidden = true;
    if (label) label.hidden = true;
    return;
  }
  var a = centerRef();
  var other = i > 0 ? ED.pts[i - 1] : ED.pts[i + 1];
  var s = a ? chartPixel(pt, a) : null;
  if (other && s) {
    var dist = distM(other.lat, other.lon, pt.lat, pt.lon);
    var brg = i > 0 ? bearingTo(other, pt) : bearingTo(pt, other);
    var sogMps = numOr(dVal('sog'));
    var sogKn = sogMps == null ? null : sogMps * KN;
    var eta = sogKn != null && sogKn > 0.3 ? dist / 1852 / sogKn : null;
    box.innerHTML = '<div class="l1">' + fmtDist(dist) + '</div><div class="l2">' +
      compass(Math.round(brg) % 360) + (eta == null ? '' :
        ' · ETA ' + (eta < 1 ? Math.round(eta * 60) + ' min' : fmtClock24(Date.now() + eta * 3600000))) +
      '</div>';
    box.hidden = false;
    box.style.left = Math.round(Math.min(Math.max(s.x + 18, 6), VB.w - 150)) + 'px';
    box.style.top = Math.round(Math.max(s.y - 58, 6)) + 'px';
  } else {
    box.hidden = true;
  }
  if (label) {
    if (!ED.snap) { label.hidden = true; }
    else {
      label.textContent = 'Snap · ' + ED.snap.name;
      label.hidden = false;
      var q = a ? chartPixel(ED.snap, a) : null;
      if (q) {
        label.style.left = Math.round(Math.max(q.x - 60, 4)) + 'px';
        label.style.top = Math.round(Math.max(q.y + 30, 4)) + 'px';
      }
    }
  }
}
function edHideLive() { edLive(null); }
function renderEditUI() {
  el.ctlEdit.hidden = !routeEditorActive();
  if (!ED.on) { edHideLive(); return; }
  el.edName.textContent = ED.name;
  el.edInfo.textContent = ED.pts.length + (ED.pts.length > 1 ? ' · ' + fmtDist(routeLength(ED.pts)) : '');
  var sel = ED.sel;
  el.edCtx.classList.toggle('idle', sel < 0);
  if (sel >= 0) {
    el.edCtxNum.textContent = sel + 1;
    el.edCtxName.textContent = 'Point ' + (sel + 1) + ' selected';
  } else {
    el.edCtxNum.textContent = '·';
    el.edCtxName.textContent = 'No point selected';
  }
  el.edMove.disabled = sel < 0;
  el.edInsert.disabled = sel < 0;
  el.edWaypoint.disabled = sel < 0 || !cfg.token;
  el.edUndoMove.disabled = sel < 0 || !ED.moves.length;
  el.edDelPt.disabled = sel < 0;
  el.edUndo.disabled = !ED.undo.length;
  el.edRedo.disabled = !ED.redo.length;
  el.edSave.disabled = ED.pts.length < 2 || !cfg.token || !ED.valid?.() || cfg.token !== ED.pairedToken;
  var hint;
  if (!cfg.token) hint = 'Not paired — editing works but SAVE needs write access (SETUP → PAIR WITH SIGNALK).';
  else if (ED.moving >= 0) hint = 'Tap the chart to place point ' + (ED.moving + 1) + '.';
  else if (ED.insertAt >= 0) hint = 'Tap the chart to insert a point after ' + (ED.insertAt + 1) + '.';
  else if (ED.pts.length < 2) hint = 'Tap the water to add points. A route needs at least two.';
  else hint = 'Tap water to add · tap a leg to insert · drag a point to move.';
  if (ED.restored && ED.draftAt) hint += ' Draft restored.';
  else if (ED.draftAt) hint += ' Draft saved ' + fmtClock24(ED.draftAt) + '.';
  el.edHint.textContent = hint;
}

/* ---------- routes sheet ---------- */
function openRoutes() {
  if (chartSurface === 'routes') { closeRoutes(); return; }
  showChartSurface('routes');
  loadResources().catch(function () {});
  renderRouteList();
}
function closeRoutes() { closeChartSurface(true); }
function previewResource(kind, id) {
  var res = (kind === 'routes' ? RES.routes : RES.waypoints)[id];
  var points = featPts(res);
  if (!points.length) return;
  var minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  points.forEach(function (p) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
  });
  var focus = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
  if (maxLon - minLon > 180) focus = points[0]; // renderer does not wrap tiles across the date line
  if (points.length > 1 && maxLon - minLon <= 180) {
    var edge = toXY(maxLat, maxLon, { lat: minLat, lon: minLon });
    var px = Math.min((VB.w - 60) / Math.max(Math.abs(edge.x), 1), (VB.h - 60) / Math.max(Math.abs(edge.y), 1));
    cfg.zoom = clampChartZoom(px / chartScaleBase());
  }
  view.browse = focus; view.follow = false; resourcePreview = kind + ':' + id;
  closeRoutes();
  scheduleRender(true);
}
function renderRouteList() {
  var course = currentCourse();
  var activeRouteId = course && course.activeRoute ? hrefId(course.activeRoute.href) : null;
  var destId = course && course.nextPoint && course.nextPoint.href
    ? hrefId(course.nextPoint.href) : null;
  $('rteAuth').textContent = ED.on ? 'Close Routes to continue your draft. Save or cancel it before starting another route.' : cfg.token
    ? 'Paired. Routes and waypoints are stored in SignalK, so Freeboard and the plotter see the same ones.'
    : 'Browse saved routes and waypoints. Pair in Setup to change the active course or edit resources.';
  $('rteStopNav').hidden = !cfg.token || !(course && (course.activeRoute || course.nextPoint));
  var tools = $('rteTools').open && cfg.token;
  $('rteNew').disabled = ED.on || !cfg.token;
  $('wptFromMark').disabled = !cfg.token;
  var rows = '', k;
  for (k in RES.routes) {
    var r = RES.routes[k], n = featPts(r).length;
    rows += '<div class="rowline resrow" data-kind="routes" data-id="' + escXml(k) + '">' +
      '<span class="col" style="min-width:0">' +
        '<span class="mono fs14 fw6' + (k === activeRouteId ? ' chg' : '') + '">' + escXml(r.name || 'Route') + '</span>' +
        '<span class="lbl">' + n + ' PTS · ' + fmtDist(r.distance || routeLength(featPts(r))) +
          (k === activeRouteId ? ' · ACTIVE' : '') + '</span></span>' +
      '<span class="fx ac gap8">' +
        '<button class="tbtn" data-act="preview">Show</button>' +
        (tools ? '<button class="tbtn" data-act="edit"' + (ED.on ? ' disabled' : '') + '>Edit</button>' +
          '<button class="tbtn" data-act="more" aria-label="More actions" aria-expanded="false">···</button>' +
          '<span class="moreact">' +
            (cfg.token ? '<button class="tbtn" data-act="go">' + (k === activeRouteId ? 'Restart' : 'Activate') + '</button>' : '') +
            '<button class="tbtn" data-act="rev">Reverse</button>' +
            '<button class="tbtn" data-act="del">Delete</button>' +
          '</span>' : (cfg.token ? '<button class="tbtn" data-act="go">' + (k === activeRouteId ? 'Restart' : 'Activate') + '</button>' : '')) +
        '</span></div>';
  }
  for (k in RES.waypoints) {
    var w = RES.waypoints[k], p = featPts(w)[0];
    if (!p) continue;
    var dd = S.cur ? ' · ' + fmtDist(distM(S.cur.lat, S.cur.lon, p.lat, p.lon)) : '';
    rows += '<div class="rowline resrow" data-kind="waypoints" data-id="' + escXml(k) + '">' +
      '<span class="col" style="min-width:0">' +
        '<span class="mono fs14 fw6' + (k === destId ? ' chg' : '') + '">' + icon('waypoint', 20) + ' ' + escXml(w.name || 'Waypoint') + '</span>' +
        '<span class="lbl">WAYPOINT' + dd + (k === destId ? ' · DESTINATION' : '') + '</span></span>' +
      '<span class="fx ac gap8">' +
        '<button class="tbtn" data-act="preview">Show</button>' +
        (tools ? '<button class="tbtn" data-act="more" aria-label="More actions" aria-expanded="false">···</button>' +
          '<span class="moreact">' +
            (cfg.token ? '<button class="tbtn" data-act="go">Activate</button>' : '') +
            '<button class="tbtn" data-act="del">Delete</button>' +
          '</span>' : (cfg.token ? '<button class="tbtn" data-act="go">Activate</button>' : '')) + '</span></div>';
  }
  $('rteList').innerHTML = rows || '<div class="note m0">No routes or waypoints on the server yet.</div>';
}

/* ---------- underway data strip ---------- */
function compass(deg) { return ('00' + Math.round(deg)).slice(-3) + '°'; }
function renderUnderway(t, a) {
  var sog = numOr(dVal('sog')), cog = numOr(dVal('cog'));
  var sogKn = sog == null ? null : sog * KN;
  el.uwSog.textContent = sogKn == null ? '—' : sogKn.toFixed(1);
  stCls(el.uwSog, staleLevel('sog'));
  el.uwCog.textContent = cog == null ? '—' : compass(((cog * R2D) % 360 + 360) % 360);
  stCls(el.uwCog, staleLevel('cog'));

  var tw = trueWind();
  el.uwTws.textContent = tw ? tw.tws.toFixed(1) : '—';

  // Where we are going: the server's active course wins over a local mark, so
  // a route started in Freeboard or on the plotter drives this strip too.
  var tgt = courseNext() || cfg.mark;
  var have = !!(tgt && S.cur);
  el.uwMarkGrp.style.opacity = have ? '' : '.45';
  el.uwClearMark.hidden = !cfg.mark && !courseNext();
  el.uwClearMark.textContent = courseNext() ? 'STOP NAV' : 'CLEAR MARK';
  if (have) {
    var d = distM(S.cur.lat, S.cur.lon, tgt.lat, tgt.lon);
    var brg = bearingTo(S.cur, tgt);
    el.uwDtw.textContent = fmtDist(d);
    el.uwBrg.textContent = compass(brg);
    // ETA only means something while actually closing on it
    var eta = (sogKn != null && sogKn > 0.3) ? d / 1852 / sogKn : null;
    el.uwEta.textContent = eta == null ? '—' : eta < 1 ? Math.round(eta * 60) + ' min'
      : eta < 24 ? eta.toFixed(1) + ' h' : '—';
  } else {
    el.uwDtw.textContent = '—'; el.uwBrg.textContent = '—';
    el.uwEta.textContent = '—';
  }

  var dft = depthM(), wtc = tempC('wtemp');
  el.uwDepth.textContent = dft == null ? '—' : dft.toFixed(1);
  stCls(el.uwDepth, staleLevel('depth'));
  el.uwSea.textContent = wtc == null ? '—' : wtc.toFixed(1);
  stCls(el.uwSea, staleLevel('wtemp'));
}

/* ---------- collapsed gauge rail ---------- */
/* ---------- AIS overlay (string-built like the trend charts) ---------- */
var aisHtml = null;
function escXml(s) {
  return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
var aisSig = null, aisAt = 0;
function renderAis(a, ppm, t) {
  var connected = S.sockState === 'OPEN';
  renderAisInspect(t, connected);
  var sig = aisRev + '|' + ppm.toFixed(4) + '|' + view.mx.toFixed(1) + '|' + view.my.toFixed(1) +
            '|' + VB.w + '|' + VB.h + '|' + (cfg.ais && wxOverlays.ais ? 1 : 0) + '|' + (a && a.lat + ',' + a.lon) +
            '|' + connected + '|' + aisSelection;
  if (sig === aisSig && t - aisAt < 1000) return;
  aisSig = sig; aisAt = t;
  var out = '', hits = [];
  if (cfg.ais && wxOverlays.ais && a) {
    var list = [], k;
    for (k in AIS) {
      var v = AIS[k], state = PalomaAIS.state(v, t, connected);
      if (!state) continue;
      var xy = toXY(v.lat, v.lon, a);
      var px = VB.cx + xy.x * ppm, py = VB.cy - xy.y * ppm;
      var sx = px - view.mx * ppm, sy = py + view.my * ppm;
      if (sx < -40 || sx > VB.w + 40 || sy < -40 || sy > VB.h + 40) continue;
      list.push({ id:k, v:v, state:state, x:px, y:py, sx:sx, sy:sy, d:Math.hypot(sx - VB.cx, sy - VB.cy) });
    }
    list.sort(function (m, n) { return m.d - n.d; });
    list = list.slice(0, 40);
    list.forEach(function (it) {
      var status = it.state.status, v = it.v, selected = aisSelection === it.id;
      var angle = status === 'moving' ? Math.round(it.state.cog) % 360 : 0;
      var leader = status === 'moving' ? Math.min(300, it.state.sog * 60 * ppm) : 0;
      var name = v.name || v.label || 'AIS target';
      var label = selected ? name : '';
      if (label.length > 20) label = label.slice(0, 19) + '…';
      var path = 'M0 -9 9 0 0 9 -9 0Z';
      if (status === 'moving') path = 'M0 -13.86 8.82 10.08 0 6.3 -8.82 10.08Z';
      if (status === 'stale') path = 'M-8 -8 8 8 M8 -8 -8 8';
      var symbol = '<path class="ais-rim" d="' + path + '"/><path class="aisT" d="' + path + '"/>';
      var line = ' x1="0" y1="-12" x2="0" y2="' + (-12 - leader).toFixed(0) + '"/>';
      out += '<g class="ais-target" tabindex="0" role="button" aria-label="' + escXml(name + ', ' + status) +
        '" aria-pressed="' + selected + '" data-ais="' + escXml(it.id) + '" data-status="' + status +
        '" transform="translate(' + it.x.toFixed(1) + ' ' + it.y.toFixed(1) + ')">' +
        '<circle class="ais-hit" r="23"/><g transform="rotate(' + angle + ')">' +
        (leader >= 8 ? '<line class="ais-vector-halo"' + line + '<line class="aisV"' + line : '') +
        symbol + '</g><path class="ais-halo" d="M-15 -9V-15H-9 M9 -15H15V-9 M15 9V15H9 M-9 15H-15V9"/>' +
        (label ? '<text class="aisL" x="19" y="4">' + escXml(label) + '</text>' : '') + '</g>';
      hits.push(it);
    });
  }
  aisHits = hits;
  if (out !== aisHtml) {
    var focused = document.activeElement && document.activeElement.getAttribute('data-ais');
    aisHtml = out; el.aisG.innerHTML = out;
    if (focused) {
      var restored = aisNode(focused);
      if (restored) restored.focus({ preventScroll:true });
    }
  }
}
function aisNode(id) {
  return Array.from(el.aisG.children).find(function (e) { return e.getAttribute('data-ais') === id; });
}
function hitAis(clientX, clientY) {
  if (ED.on || (typeof measure !== 'undefined' && measure.on)) return null;
  var p = evToVb(clientX, clientY), id = null, limit = 23 / p.sc;
  aisHits.forEach(function (target) {
    var d = Math.hypot(target.sx - p.x, target.sy - p.y);
    if (d < limit) { limit = d; id = target.id; }
  });
  return id;
}
function aisFormatAge(ms) {
  var seconds = Math.floor(ms / 1000);
  return seconds < 60 ? seconds + 's ago' : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's ago';
}
function renderAisInspect(t, connected) {
  var pane = $('aisInspect');
  if (!aisSelection || pane.hidden) return;
  var v = AIS[aisSelection], state = v && PalomaAIS.state(v, t, connected);
  var title = v ? v.name || v.label || 'AIS target' : 'AIS target';
  var statusLabel = { moving:'Moving', stationary:'Stationary', stale:'Stale position', unknown:'Motion unknown' };
  var meta = state
    ? (v.type ? v.type + ' · ' : '') + 'Last position ' + aisFormatAge(state.age) + ' · ' + statusLabel[state.status]
    : 'Target no longer available on this stream';
  // Relative distance is from the dashboard's fresh selected boat fix, never
  // the chart centre. Bearing is true north and not invented when coincident.
  var rel = state && state.status !== 'stale' && S.cur && S.posSrc && t - S.lastFixT < GPS_FRESH_MS
    ? PalomaAIS.relative(S.cur.lat, S.cur.lon, v.lat, v.lon) : null;
  window.PalomaInstruments.ais({
    title: title, meta: meta, range: rel ? fmtDist(rel.metres) : null, bearing: rel?.bearing ?? null,
    speedKn: state?.sog != null ? state.sog * PalomaAIS.KN : null, course: state?.cog ?? null
  });
}
function selectAis(id, focus) {
  if (!AIS[id]) return;
  if (chartSurface) closeChartSurface(false);
  aisSelection = id;
  $('aisInspect').hidden = false;
  renderAisInspect(Date.now(), S.sockState === 'OPEN');
  if (focus) $('aisInspectClose').focus({ preventScroll:true });
  scheduleRender(true);
}
function closeAis(focus) {
  var id = aisSelection;
  aisSelection = null;
  $('aisInspect').hidden = true;
  if (focus) {
    var marker = id && aisNode(id);
    if (marker) marker.focus({ preventScroll:true });
    else if (el.ctrBtn && !el.ctrBtn.hidden) el.ctrBtn.focus({ preventScroll:true });
  }
  scheduleRender(true);
}
$('aisInspectClose').addEventListener('click', function () { closeAis(true); });
$('aisInspect').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeAis(true); } });
el.aisG.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  var target = e.target.closest('[data-ais]');
  if (!target) return;
  e.preventDefault();
  selectAis(target.getAttribute('data-ais'), true);
});


/* ---------- tide gauge on the anchor chart ----------
 * Vertical depth envelope along the left edge: the live below-keel depth
 * shifted by the predicted tide over the next 24 h — MAX at the highest coming
 * high water, MIN at the lowest coming low, each with its time. Tide
 * differences only, so chart datum cancels. */
var tidePanelHtml = null;
function updateTidePanel(html) {
  if(html === tidePanelHtml)return;
  var panel=el.tidePanel,details=panel.querySelector('details'),open=details&&details.open,scroll=panel.scrollTop;
  panel.innerHTML=html;tidePanelHtml=html;
  details=panel.querySelector('details');if(details)details.open=!!open;
  panel.scrollTop=scroll;
}
/* Only the provider's validated timeline supplies predictions. */
function tideSeriesFor(td, now) {
  var p=wxPos(),series=td&&td.series;
  if(!td||td.provider!=='openwaters'||!p||!td.station||distM(p.lat,p.lon,td.station.lat,td.station.lon)>100000||!Array.isArray(series)||now<td.fetchedAt-60000||now-td.fetchedAt>72*3600000||now<series[0][0]||now+24*3600000>td.coverageEnd)return null;
  return series;
}
function tideLive() {
  // interpolate the cached prediction series at render time — WX.tide.hNow/rate
  // are snapshots from the last refresh and drift as the tide moves
  var td = WX.tide, now = Date.now();
  if (!td) return null;
  var ser = tideSeriesFor(td, now);
  if (!ser) return null;
  var h=seriesAt(ser,now),before=seriesAt(ser,now-1800000),after=seriesAt(ser,now+1800000);
  if(h===null||before===null||after===null)return null;
  var heights=[h,seriesAt(ser,now+24*3600000)];
  ser.forEach(function(p){if(p[0]>=now&&p[0]<=now+24*3600000)heights.push(p[1]);});
  (td.events||[]).forEach(function(e){if(e.t>=now&&e.t<=now+24*3600000)heights.push(e.h);});
  return {hNow:h,rate:after-before,series:ser,hMin:Math.min.apply(null,heights),hMax:Math.max.apply(null,heights)};
}
function renderTideGauge() {
  var panel = el.tidePanel, btn = $('tideToggle');
  panel.hidden = !cfg.tideVisible || cfg.mapMode === 'underway';
  btn.setAttribute('aria-pressed', String(!!cfg.tideVisible));
  if(panel.hidden) return;
  var td=WX.tide, live=tideLive(), depth=depthM(), now=Date.now();
  if(!live || depth==null) {
    updateTidePanel('<div class="lbl">TIDE 24H</div><p class="tide-value">—</p><div class="sensor-note">'+(WX.err && WX.err.tide?'Tide unavailable':'Awaiting tide / depth')+'</div>');return;
  }
  var hi=null,lo=null;
  (td.events||[]).forEach(function(e){
    if(e.t<=now || e.t>now+86400000)return;
    if(e.kind==='HW' && (!hi||e.h>hi.h))hi=e;
    if(e.kind==='LW' && (!lo||e.h<lo.h))lo=e;
  });
  function block(label,value,event){return '<div class="tide-reading"><span class="lbl">'+label+'</span><b>'+value.toFixed(1)+'<small> m</small></b>'+(event?'<time>'+PalomaTides.formatTime(event.t,td.timezone,false)+'</time>':'')+'</div>';}
  var stale=!D.depth||now-D.depth.t>=60000;
  updateTidePanel('<div class="lbl">TIDE 24H<br>BELOW KEEL</div>'+block('MAX',depth+(hi?hi.h:live.hMax)-live.hNow,hi)+
    '<div class="tide-now'+(stale?' stale':'')+'">'+block('NOW',depth,null)+'</div>'+block('MIN',depth+(lo?lo.h:live.hMin)-live.hNow,lo)+
    '<div class="tide-provenance">'+(stale?'Depth '+fmtAge(D.depth.t)+' old<br>':'')+escXml(td.station.name)+'<br>Updated '+fmtAge(td.fetchedAt)+' ago</div>'+
    '<details class="tide-attribution"><summary>Source</summary><span>Open Waters · '+escXml(td.datum||'LAT')+' · '+escXml(td.station.attribution||td.attribution||'')+'</span></details>');
}
$('tideToggle').addEventListener('click',function(){cfg.tideVisible=!cfg.tideVisible;saveCfg();renderTideGauge();});

/* ---------- combined house energy page ---------- */
var energyChartKey = null, energyAnalysisKey = null;
function refreshEnergyAnalysis(now) {
  if (!HIST.loadedAt || HIST.err) return;
  // Controller day counters reset near 22:00 Panama, not Panama midnight.
  // Calendar comparisons use the same timestamped power history for both bars.
  var key = [HIST.rev, PalomaEnergy.dayStart(now)].join('/');
  if (key === energyAnalysisKey) return;
  energyAnalysisKey = key; energyChartKey = null;
  HIST.analysis = PalomaEnergy.analyse({ from: HIST.from, to: HIST.to, resolutionMs: 300000,
    production: HIST.series.solarW, consumption: HIST.series.houseLoadW, batteryPower:HIST.series.power, soc:HIST.series.soc, engineCharging: HIST.series.engineChargeW, generatorCharging: PalomaEnergy.chargingSeries(HIST.series),
    }, now);
}
function renderTrends(t) {
  if (curPage !== PAGE_BATT) return;
  el.histAge.textContent = HIST.busy ? 'LOADING…' : HIST.err ? 'HISTORY OFFLINE' : HIST.loadedAt ? 'UPDATED ' + fmtAge(HIST.loadedAt) : 'NO HISTORY';
  refreshEnergyAnalysis(t);
  var analysis = HIST.analysis;
  var watts = numOr(dVal('solarW')), dc=D.loadW, inv=D.inverterW;
  var load = dc && inv && Math.abs(dc.t-inv.t)<=15000 && t-dc.t<60000 && t-inv.t<60000 ? PalomaEnergy.totalConsumption(dc.v,inv.v) : null;
  window.PalomaInstruments.energy({
    solar: reading('solarW', watts), load: { value: load, age: Math.max(staleLevel('loadW'), staleLevel('inverterW')) },
    analysis: analysis || null, busy: HIST.busy
  });
  var key = HIST.rev + '/' + HIST.win + '/' + el.trBatt.clientWidth + '/' + el.trBatt.clientHeight;
  if (key === energyChartKey) return;
  energyChartKey = key;
  var from = Math.max(HIST.from || t - HIST_WINS[HIST.win], (HIST.to || t) - HIST_WINS[HIST.win]);
  var to = HIST.to || t, series = HIST.series;
  function points(key, convert) { return (series[key] || []).map(function (p) { return [p[0], p[1] == null ? null : convert ? convert(p[1]) : p[1]]; }); }
  function line(svg, items) { PalomaCharts.line(svg, { from: from, to: to, resolutionMs: 300000,
    series: items, nightRanges: PalomaEnergy.nightRanges(from, to), timeZone: PalomaEnergy.timeZone }); }
  PalomaCharts.bars(el.trSolDay, { days: analysis ? analysis.days.slice(-7) : [], timeZone: PalomaEnergy.timeZone });
  line(el.trSolHr, [
    { name: 'Solar', unit: 'W', points: points('solarW'), color: 'var(--cy)' },
    { name: 'House consumption', unit: 'W', points: points('houseLoadW'), color: 'var(--am)' }
  ]);
  line(el.trBatt, [
    { name: 'Primary SOC', unit: '%', points: points('soc', function (v) { return v >= 0 && v <= 1 ? v * 100 : null; }), color: 'var(--cy)' },
    { name: 'Secondary SOC', unit: '%', points: points('epochSoc', function (v) { return v >= 0 && v <= 1 ? v * 100 : null; }), color: 'var(--sub)' },
    { name: 'Bank voltage', unit: 'V', points: points('volt'), color: 'var(--am)', axis: 'right', minSpan: .4 }
  ]);
  line(el.trCabin, [
    { name: 'Inside', unit: '°C', points: points('itemp', function (v) { return v - 273.15; }), color: 'var(--cy)' },
    { name: 'Outside', unit: '°C', points: points('otemp', function (v) { return v - 273.15; }), color: 'var(--am)' },
    { name: 'Water', unit: '°C', points: points('wtemp', function (v) { return v - 273.15; }), color: 'var(--sub)' }
  ]);
  line(el.trHumidity, [
    { name: 'Inside', unit: '%', points: points('hum', function (v) { return v * 100; }), color: 'var(--cy)' },
    { name: 'Outside', unit: '%', points: points('ohum', function (v) { return v * 100; }), color: 'var(--am)' }
  ]);
}




/* small inclinometer: ±40° tick arc + needle rotating about a low pivot */
/* ---------- Battery and equipment ---------- */
function renderBank(t) {
  if (curPage !== PAGE_BATT) return;
  var wm = dVal('wmState'), wmFresh = D.wmState && t - D.wmState.t < 30000;
  el.wmToggle.textContent = !wmFresh ? 'UNKNOWN' : wm === 'running' ? 'ON' : wm === 'stopped' ? 'OFF' : 'UNKNOWN';
  el.wmToggle.classList.toggle('on', wmFresh && wm === 'running');
  el.wmPanel.classList.toggle('running', wmFresh && wm === 'running');
  var genFresh = D.genState && t - D.genState.t < 30000;
  el.genPanel.classList.toggle('running', genFresh && dVal('genState') === 'running');
  el.wmNote.textContent = wmFresh ? 'Reported tracking state' : 'Waiting for fresh state';
  el.genStatus.textContent = !genFresh ? 'UNKNOWN' : String(dVal('genState') || 'unknown').toUpperCase();
  [['wmHours','wmHoursTxt',' h'],['wmLitres','wmLitresTxt',' L'],['genHours','genHoursTxt',' h'],['genFuel','genFuelTxt',' L est.']].forEach(function (item) {
    var value = numOr(dVal(item[0])); el[item[1]].textContent = value == null ? '—' : value.toFixed(1) + item[2];
    stCls(el[item[1]], staleLevel(item[0]));
  });
  [['wmSession','wmSessionTxt','wmSessionLabel','water'],['genSession','genSessionTxt','genSessionLabel','fuel']].forEach(function (item) {
    var session = dVal(item[0]), amount = session && numOr(session.amountLitres);
    el[item[1]].textContent = session && session.complete && amount != null && amount >= 0 ? amount.toFixed(1) + (item[3] === 'fuel' ? ' L est.' : ' L') : session && session.running ? 'Start unknown' : '—';
    el[item[2]].textContent = (session && session.running ? 'This session ' : 'Last session ') + item[3];
    stCls(el[item[1]], !D[item[0]] || t - D[item[0]].t >= 30000);
  });
  var estimate = dVal('fuelEstimate'), remaining = estimate && numOr(estimate.remaining), capacity = estimate && numOr(estimate.capacity);
  var valid = estimate && estimate.available !== false && remaining != null && capacity > 0 && remaining >= 0 && remaining <= capacity;
  var fuelFresh = D.fuelEstimate && t - D.fuelEstimate.t < 30000;
  el.fuelRemainingTxt.textContent = valid ? remaining.toFixed(1) + ' L' : '—';
  el.fuelPercentTxt.textContent = valid ? (remaining / capacity * 100).toFixed(1) + '%' : '—';
  el.fuelLevelBar.style.width = valid ? (remaining / capacity * 100) + '%' : '0%';
  el.fuelEstimateNote.textContent = (fuelFresh ? '' : 'Shared tracker unavailable or stale. ') + (estimate && estimate.warning || (valid ? 'Estimated remaining' : 'Awaiting fuel estimate'));
  stCls(el.fuelRemainingTxt, !fuelFresh); stCls(el.fuelPercentTxt, !fuelFresh);
}
function renderBoatInfo(tree) {
  var name = typeof tree.name === 'string' ? tree.name : 'Vessel';
  $('boatName').textContent = name;
  var draft = dVal('draft'), length = dVal('length');
  window.PalomaInstruments.vessel({
    name: name, mmsi: tree.mmsi || null, type: tree.design?.aisShipType?.value?.name || null,
    callsign: typeof tree.communication?.callsignVhf === 'string' ? tree.communication.callsignVhf : null,
    length: numOr(length?.overall), waterline: numOr(length?.waterline), beam: numOr(dVal('beam')),
    draft: numOr(draft && (draft.current !== undefined ? draft.current : draft.maximum)),
    airDraft: numOr(dVal('airHeight')), bow: numOr(dVal('bowHeight')), chain: numOr(dVal('chainLength'))
  });
}

var vesselProfile = LS.get('aw.shared.vesselProfile', {});
['Make','Model','Year'].forEach(function(k){$('vessel'+k).value=vesselProfile[k.toLowerCase()]||'';});
$('vesselProfile').addEventListener('submit',function(e){
  e.preventDefault();if(!this.reportValidity())return;
  ['Make','Model','Year'].forEach(function(k){vesselProfile[k.toLowerCase()]=$('vessel'+k).value.trim();});
  LS.set('aw.shared.vesselProfile',vesselProfile);$('vesselProfileNote').textContent='Owner details saved on this device.';
});
function btnBusy(btn, promise, doneTxt) {
  if (btn.dataset.busy) return;
  var label = btn.dataset.label || btn.textContent;
  btn.dataset.label = label;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.classList.add('spin');
  btn.innerHTML = icon('refresh', 20) + '<span class="ic-t">…</span>';
  var finish = function (ok) {
    btn.classList.remove('spin');
    btn.disabled = false;
    delete btn.dataset.busy;
    btn.textContent = ok ? (doneTxt || 'UPDATED') : 'FAILED';
    btn.classList.toggle('bad', !ok);
    setTimeout(function () { btn.textContent = label; btn.classList.remove('bad'); }, 1600);
  };
  Promise.resolve(promise).then(function () { finish(true); }, function () { finish(false); });
}


/* ---------- anchor actions ---------- */
function freshFix() {
  var t = Date.now();
  var ipad = S.gps && t - S.gps.t < GPS_FRESH_MS ? { lat: S.gps.lat, lon: S.gps.lon } : null;
  var sk = S.skPos && t - S.skPos.t < FIX_FRESH_MS ? { lat: S.skPos.lat, lon: S.skPos.lon } : null;
  return cfg.posSrc === 'sk' ? (sk || ipad) : (ipad || sk);
}
function dropAnchor() {
  var here = boatFix();
  if (here) return placeServerAnchor(here);
}
function raiseAnchor() { return anchorCommand('raise'); }

function setMark(lat, lon) {
  cfg.mark = { lat: lat, lon: lon };
  saveCfg();
}

/* ---------- chart interactions: drag pan, pinch/wheel focal zoom, long-press menu ---------- */
var chart = $('chart'), chartWrap = $('chartWrap'), menuBtn = $('menuBtn'), menuWrap = $('menuWrap');

// client px -> viewBox coords. The viewBox now matches the element's pixel size
// 1:1, so this is a plain offset and the scale is always 1.
function evToVb(clientX, clientY) {
  var r = chart.getBoundingClientRect();
  var x = clientX - r.left;
  if (comparingCharts && x >= r.width / 2) x -= r.width / 2;
  return { x: x, y: clientY - r.top, sc: 1 };
}
function vbToM(v) {   // viewBox point -> meters from centerRef (pan-aware)
  var ppm = chartPpm();
  return { x: view.mx + (v.x - VB.cx) / ppm, y: view.my + (VB.cy - v.y) / ppm };
}
function anchorPreviewPixel(ref, ppm) {
  var p = manualAnchor.draft.position;
  var q = toXY(p.lat, ref.lon + ((p.lon - ref.lon + 540) % 360 - 180), ref);
  return { x: VB.cx + q.x * ppm, y: VB.cy - q.y * ppm };
}
function renderAnchorPreview(ref, ppm, forceFields) {
  var panel = $('anchorPreviewPanel'), group = $('anchorPreviewG'), open = !!manualAnchor.draft;
  var live = open && manualAnchor.check(ref ? previewAuthority() : null);
  panel.hidden = !live;
  $('anchorPreviewBtn').setAttribute('aria-expanded', String(!!live));
  if (!live) {
    anchorPreviewDrag = null;
    if (group.childNodes.length) group.replaceChildren();
    return;
  }
  var draft = manualAnchor.draft, original = manualAnchor.original, p = anchorPreviewPixel(ref, ppm);
  var circle = draft.zone.type === 'circle', r = circle ? draft.zone.radius * ppm : 0;
  var points = PalomaAnchor.zonePoints(draft.zone);
  var boundary = circle ? '<circle class="anchor-preview-path" cx="' + p.x + '" cy="' + p.y + '" r="' + r + '"/>'
    : '<polygon class="anchor-preview-path" points="' + points.map(function(q) { return (p.x + q[0] * ppm) + ',' + (p.y - q[1] * ppm); }).join(' ') + '"/>';
  var markup = boundary + '<g data-anchor-preview-handle="center" transform="translate(' + p.x + ' ' + p.y + ')"><circle class="anchor-preview-handle" r="10"/><path class="anchor-preview-handle" d="M-5 0H5M0 -5V5"/></g>' +
    (circle ? '<rect data-anchor-preview-handle="radius" class="anchor-preview-handle" x="' + (p.x + r - 7) + '" y="' + (p.y - 7) + '" rx="2" width="14" height="14"/>' : '');
  if (group.getAttribute('data-rendered') !== markup || !group.childNodes.length) {
    group.innerHTML = markup;
    group.setAttribute('data-rendered', markup);
  }
  var deltaLon = (draft.position.lon - original.position.lon + 540) % 360 - 180;
  var offset = localMetres(draft.position.lat, original.position.lon + deltaLon, original.position);
  var meters = Math.hypot(offset.x, offset.y).toFixed(1);
  var summary = meters + ' m from live anchor · ' + (circle ? original.zone.radius + ' → ' + draft.zone.radius + ' m radius' : draft.zone.type + ' shape preserved') +
    '. Drag the outlined ' + (circle ? 'center or square radius handle' : 'center') + ', or enter values.';
  if ($('anchorPreviewSummary').textContent !== summary) $('anchorPreviewSummary').textContent = summary;
  $('anchorPreviewRadiusField').hidden = !circle;
  function value(id, v) {
    var field = $(id);
    if ((forceFields || document.activeElement !== field) && field.value !== String(v)) field.value = v;
  }
  value('anchorPreviewLat', Number(draft.position.lat.toFixed(6)));
  value('anchorPreviewLon', Number(draft.position.lon.toFixed(6)));
  if (circle) value('anchorPreviewRadius', draft.zone.radius);
}
function previewPointer(e, paneOffset) {
  var box = chart.getBoundingClientRect();
  return { x: e.clientX - box.left - paneOffset, y: e.clientY - box.top };
}
function cancelAnchorPreviewDrag() {
  var d = anchorPreviewDrag;
  anchorPreviewDrag = null;
  if (!d || !manualAnchor.draft) return;
  manualAnchor.move(d.before.position);
  if (d.before.zone.type === 'circle') manualAnchor.resize(d.before.zone.radius);
  scheduleRender(true);
}
function grabAnchorPreview(e) {
  if (!manualAnchor.draft || !manualAnchor.check(previewAuthority()) || !centerRef()) return false;
  var box = chart.getBoundingClientRect(), ppm = chartPpm(), p = anchorPreviewPixel(centerRef(), ppm);
  var paneOffset = comparingCharts && e.clientX - box.left >= box.width / 2 ? box.width / 2 : 0;
  var at = previewPointer(e, paneOffset), x = p.x - view.mx * ppm, y = p.y + view.my * ppm;
  var circle = manualAnchor.draft.zone.type === 'circle', radius = circle ? manualAnchor.draft.zone.radius * ppm : 0;
  var toCenter = Math.hypot(x - at.x, y - at.y), toRadius = circle ? Math.hypot(x + radius - at.x, y - at.y) : Infinity;
  if (Math.min(toCenter, toRadius) > 23) return false;
  anchorPreviewDrag = { id: e.pointerId, kind: toRadius < toCenter ? 'radius' : 'center', paneOffset: paneOffset,
    width: box.width, split: comparingCharts,
    startX: at.x, startY: at.y, before: JSON.parse(JSON.stringify(manualAnchor.draft)) };
  try { chart.setPointerCapture(e.pointerId); } catch (_) {}
  return true;
}
function moveAnchorPreview(e) {
  var d = anchorPreviewDrag;
  if (!d || d.id !== e.pointerId) return false;
  var ref = centerRef(), box = chart.getBoundingClientRect();
  if (!ref || !manualAnchor.check(previewAuthority()) || d.width !== box.width || d.split !== comparingCharts) {
    cancelAnchorPreviewDrag(); scheduleRender(true); return true;
  }
  var at = previewPointer(e, d.paneOffset), ppm = chartPpm();
  // Keep the source pane fixed; crossing the seam must never teleport the draft.
  var paneWidth = comparingCharts ? box.width / 2 : box.width;
  if (at.x < 0 || at.x > paneWidth || at.y < 0 || at.y > box.height) return true;
  var dx = (at.x - d.startX) / ppm, dy = (at.y - d.startY) / ppm;
  if (d.kind === 'radius') {
    // Drag from the perimeter along any bearing; at 12 o'clock the same
    // distance gives the same radius as at the original east-side handle.
    manualAnchor.resize(Math.max(0.1, Math.round(Math.hypot(d.before.zone.radius + dx, dy) * 10) / 10));
  } else {
    var start = d.before.position, q = toXY(start.lat, ref.lon + ((start.lon - ref.lon + 540) % 360 - 180), ref);
    var p = fromXY(q.x + dx, q.y - dy, ref);
    p.lon = ((p.lon % 360 + 540) % 360) - 180;
    manualAnchor.move(p);
  }
  scheduleRender(true);
  return true;
}
function glueTo(m, v) {   // pan so meter point m sits under viewBox point v
  var ppm = chartPpm();
  view.mx = m.x - (v.x - VB.cx) / ppm;
  view.my = m.y + (v.y - VB.cy) / ppm;
  freezeCamera();
}

function mapTargets(v, ref) {
  var hits = [], draft = routeEditorActive(), tolerance = 18;
  function route(points, id, name, kind) {
    var screen = points.map(function(p) { return chartPixel(p, ref); });
    var nearest = null;
    screen.forEach(function (p,i) {
      if (!i || Math.hypot(p.x-screen[i-1].x,p.y-screen[i-1].y) < 1) return;
      var hit = segmentHit(v, screen[i-1], p);
      if (hit.distance <= tolerance && (!nearest || hit.distance < nearest.distance)) {
        nearest = { kind:kind, id:id, name:name, before:i-1, points:points, distance:hit.distance };
      }
    });
    if (nearest) hits.push(nearest);
  }
  if (draft) route(ED.pts.slice(), ED.id, ED.name, 'draft');
  else {
    Object.keys(RES.waypoints).forEach(function (id) {
      var w = RES.waypoints[id], p = featPts(w)[0];
      if (!p) return;
      var xy = chartPixel(p,ref), distance = Math.hypot(xy.x-v.x,xy.y-v.y);
      if (distance <= tolerance) hits.push({kind:'waypoints',id:id,name:w.name || 'Waypoint',point:p,distance:distance});
    });
    Object.keys(RES.routes).forEach(function (id) {
      var r = RES.routes[id];
      route(featPts(r),id,r.name || 'Route','routes');
    });
  }
  return hits.sort(function(a,b) { return a.distance-b.distance || Number(b.kind === 'waypoints')-Number(a.kind === 'waypoints'); }).slice(0, 12);
}
function openMenu(clientX, clientY, keyboard) {
  if (chartInteractionBlocked(clientX)) return;
  if (ED.on && !routeEditorActive() && !measure.on) return;
  var ref = centerRef(), v = evToVb(clientX, clientY), p = chartPoint(v);
  if (!ref || !p) return;
  var pr = chartWrap.getBoundingClientRect();
  var targets = measure.on ? [] : mapTargets(v, ref);
  S.menu = { p:p, targets:targets, selected:0, valid:readNavContext(),
    x:clientX-pr.left, y:clientY-pr.top, restore:keyboard ? document.activeElement : chart };
  renderMapActions();
  menuWrap.hidden = false;
  menuWrap.style.left = '0px'; menuWrap.style.top = '0px';
  menuWrap.style.left = Math.max(0, Math.min(S.menu.x, pr.width-menuWrap.offsetWidth)) + 'px';
  menuWrap.style.top = Math.max(0, Math.min(S.menu.y, pr.height-menuWrap.offsetHeight)) + 'px';
  menuWrap.focus({ preventScroll:true });
}
function closeMenu(restore) {
  var menu = S.menu;
  S.menu = null; menuWrap.hidden = true;
  if (restore === true && menu && menu.restore) menu.restore.focus({preventScroll:true});
}
function openMeasureAt(a,b) {
  startMeasure.call({id:'chart'});
  if (a) measure.place(a, 'a');
  if (b) measure.place(b, 'b');
  scheduleRender(true);
}
function coordinateLabel(p) {
  return Math.abs(p.lat).toFixed(5) + '° ' + (p.lat < 0 ? 'S' : 'N') + ' · ' +
    Math.abs(p.lon).toFixed(5) + '° ' + (p.lon < 0 ? 'W' : 'E');
}
function renderMapActions() {
  var m = S.menu, target = m.targets[m.selected], draft = routeEditorActive();
  var options = $('mapActionTargets'), buttons = $('mapActionButtons');
  options.replaceChildren(); buttons.replaceChildren();
  $('mapActionTitle').textContent = target ? target.name + (target.points ? ' · leg ' + (target.before+1) : '') : 'Map position';
  $('menuMarkBtn').hidden = !!target || draft || measure.on;
  menuBtn.hidden = $('menuMarkBtn').hidden || !anchorWatch.snapshot.on;
  menuBtn.innerHTML = icon('anchor', 20) + '<span class="ic-t">Preview moving anchor here</span>';
  var coordinates = coordinateLabel(m.p);
  $('mapPosition').textContent = coordinates;
  function invoke(fn) {
    if (S.menu !== m || !m.valid()) { closeMenu(true); return; }
    closeMenu(true); fn();
  }
  function button(host, label, fn) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'cmenub'; btn.textContent = label;
    btn.addEventListener('click', fn);
    host.append(btn);
  }
  function action(label, fn) { button(buttons,label,function() { invoke(fn); }); }
  if (m.targets.length) {
    var select = document.createElement('select');
    select.setAttribute('aria-label','Map target');
    m.targets.concat([null]).forEach(function(t,i) {
      var opt = document.createElement('option');
      opt.value = i; opt.textContent = t ? (t.kind === 'waypoints' ? 'Waypoint: ' : 'Route: ') + t.name : 'Map position';
      select.append(opt);
    });
    select.value = m.selected;
    select.addEventListener('change', function() { m.selected = +select.value; renderMapActions(); options.firstChild.focus(); });
    options.append(select);
  }
  if (measure.on) {
    action('Set start here', function() { measure.place(m.p,'a'); scheduleRender(true); });
    if (measure.a) action('Set end here', function() { measure.place(m.p,'b'); scheduleRender(true); });
  } else if (target && target.points) {
    var a = target.points[target.before], b = target.points[target.before+1];
    action('Measure this leg', function() { openMeasureAt(a,b); });
    if (target.kind === 'draft') action('Insert point in this leg', function() {
      if (!routeEditorActive() || ED.pts[target.before] !== a || ED.pts[target.before+1] !== b) return;
      ED.sel = target.before; edAdd(m.p.lat,m.p.lon);
    });
    else {
      action('Show whole route', function() { previewResource('routes',target.id); });
      if (!ED.on) action('Edit this route', function () {
        edStart(target.id);
      });
    }
  } else if (target) {
    action('Show waypoint', function() { previewResource('waypoints',target.id); });
    action('Measure from waypoint', function() { openMeasureAt(target.point); });
    action('Use waypoint as local mark', function() { setMark(target.point.lat,target.point.lon); scheduleRender(true); });
  } else if (draft) {
    action('Append draft point', function() { ED.sel = -1; edAdd(m.p.lat,m.p.lon); });
  } else {
    action('Measure from here', function() { openMeasureAt(m.p); });
    action('Start route draft here', function() { edStart(null); edAdd(m.p.lat,m.p.lon); });
  }
}
menuBtn.addEventListener('click', function () {
  var m = S.menu;
  if (!m || !m.valid() || !anchorWatch.snapshot.on) { closeMenu(true); return; }
  // Chart context is preview-only. Starting a watch stays in the dedicated controls.
  startAnchorPreview(m.p);
});
$('menuMarkBtn').addEventListener('click', function () {
  var m = S.menu; if (!m || !m.valid()) { closeMenu(true); return; }
  setMark(m.p.lat, m.p.lon);
  closeMenu(true);
  render();
});
$('menuClose').addEventListener('click', function() { closeMenu(true); });
menuWrap.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape') return;
  e.preventDefault(); e.stopPropagation(); closeMenu(true);
});
document.addEventListener('pointerdown', function(e) {
  if (S.menu && !menuWrap.contains(e.target)) closeMenu();
});
chart.addEventListener('keydown', function(e) {
  if (e.target !== chart) return;
  if (routeEditorActive() && (e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) edRedo(); else edUndo();
  } else if (routeEditorActive() && (e.key === 'Delete' || e.key === 'Backspace') && ED.sel >= 0) {
    e.preventDefault(); e.stopPropagation(); edDeleteSel();
  } else if (e.key === 'Escape' && window.PalomaWeather?.cancelPointPick?.()) {
    e.preventDefault(); e.stopPropagation();
  } else if ((e.key === 'Enter' || e.key === ' ') && !measure.on && !ED.on && !manualAnchor.draft && window.PalomaWeather?.pickPoint?.()) {
    e.preventDefault(); e.stopPropagation();
  } else if (e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10') {
    e.preventDefault();
    var r = chart.getBoundingClientRect();
    openMenu(r.left + VB.cx, r.top + VB.cy, true);
  } else if (/^Arrow(Left|Right|Up|Down)$/.test(e.key) && centerRef()) {
    e.preventDefault();
    var shift = (e.shiftKey ? 80 : 24) / chartPpm();
    view.mx += e.key === 'ArrowLeft' ? -shift : e.key === 'ArrowRight' ? shift : 0;
    view.my += e.key === 'ArrowDown' ? -shift : e.key === 'ArrowUp' ? shift : 0;
    freezeCamera(); scheduleRender(true);
  } else if (measure.on && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    if (measure.place(chartPoint({x:VB.cx,y:VB.cy}))) scheduleRender(true);
  }
});

var lpTimer = null, lpStart = null, heldUntil = 0;
var touches = new Map(), pinch = null, panPt = null, edDrag = null;
function chartInteractionBlocked(clientX) {
  var state = $('chartStage').classList, bounds = chart.getBoundingClientRect();
  return !!chart3D || state.contains('chart-blocked') ||
    (state.contains('comparison-blocked') && clientX >= bounds.left + bounds.width / 2);
}
function cancelChartGesture() {
  clearTimeout(lpTimer);
  lpStart = pinch = panPt = aisPress = edDrag = measureDrag = null;
  if (anchorPreviewDrag) cancelAnchorPreviewDrag();
  for (var id of touches.keys()) {
    if (chart.hasPointerCapture(id)) chart.releasePointerCapture(id);
  }
  touches.clear();
}


chart.addEventListener('pointerdown', function (e) {
  if (e.button !== 0 || chartInteractionBlocked(e.clientX)) return;
  heldUntil = 0;
  if (anchorPreviewDrag) { cancelAnchorPreviewDrag(); return; }
  if (!touches.size && grabAnchorPreview(e)) return;
  var target = touches.size || routeEditorActive() ? null : hitAis(e.clientX, e.clientY);
  aisPress = target ? { id: target, pointer: e.pointerId, x:e.clientX, y:e.clientY } : null;
  if (target && e.cancelable) e.preventDefault();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { chart.setPointerCapture(e.pointerId); } catch (err) {}
  if (touches.size === 2) {
    clearTimeout(lpTimer); lpStart = null; panPt = null; aisPress = null; edDrag = null;
    measureDrag = null; closeMenu(); scheduleRender(true);
    var p = Array.from(touches.values());
    var mid = evToVb((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
    pinch = { d0: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), z0: clampChartZoom(cfg.zoom), m: vbToM(mid) };
    return;
  }
  if (touches.size > 1) return;
  if (measure.on) {
    var endpoint = measureEndpointHit(e);
    if (endpoint) {
      measureDrag = { key:endpoint, id:e.pointerId, preview:measure[endpoint], x:e.clientX, y:e.clientY };
      return;
    }
  }
  // editing: grabbing an existing point drags it instead of panning the chart
  if (routeEditorActive()) {
    var edv = evToVb(e.clientX, e.clientY);
    var hitI = edHit(edv, centerRef(), chartPpm());
    if (hitI >= 0) {
      ED.sel = hitI; ED.moving = -1; ED.insertAt = -1;
      edDrag = { id: e.pointerId, i: hitI, x0: edv.x, y0: edv.y, moved: false,
        from: { lat: ED.pts[hitI].lat, lon: ED.pts[hitI].lon }, before: edSnapshot() };
      ED.drag = edDrag;
      renderEditUI(); scheduleRender(true);
      return;
    }
  }
  panPt = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
  lpStart = { x: e.clientX, y: e.clientY };
  clearTimeout(lpTimer);
  if (e.pointerType !== 'mouse' && !routeEditorActive()) lpTimer = setTimeout(function () {
    heldUntil = Date.now() + 1400;
    var target = aisPress && aisPress.id;
    aisPress = null; lpStart = null; panPt = null;
    if (target) selectAis(target, true);
    else openMenu(e.clientX, e.clientY);
  }, 550);
});
chart.addEventListener('pointermove', function (e) {
  if (moveAnchorPreview(e)) return;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (measureDrag && measureDrag.id === e.pointerId) {
    if (Math.hypot(e.clientX-measureDrag.x,e.clientY-measureDrag.y) >= 3 || measureDrag.moved) {
      var point = chartPoint(evToVb(e.clientX,e.clientY));
      if (point) { measureDrag.preview = point; measureDrag.moved = true; scheduleRender(true); }
    }
    return;
  }
  if (edDrag && edDrag.id === e.pointerId && routeEditorActive()) {
    var a2 = centerRef(); if (!a2) return;
    var v2 = evToVb(e.clientX, e.clientY);
    if (!edDrag.moved) {
      if (Math.hypot(v2.x - edDrag.x0, v2.y - edDrag.y0) < 3) return;
      edDrag.moved = true;
      edPush(edDrag.before);          // one undo step per drag, not per frame
    }
    var snap = edSnapAt(v2.x, v2.y, a2);
    ED.snap = snap;
    var p2 = snap ? { lat: snap.lat, lon: snap.lon }
      : fromXY(vbToM(v2).x, vbToM(v2).y, a2);
    ED.pts[edDrag.i] = { lat: p2.lat, lon: p2.lon };
    edLive(p2, edDrag.i);
    renderEditUI(); scheduleRender(true);
    return;
  }
  if (pinch && touches.size === 2) {
    // pinch: zoom about the (moving) midpoint — combined two-finger pan + zoom
    var p = Array.from(touches.values());
    var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    if (pinch.d0 > 0) {
      cfg.zoom = clampChartZoom(pinch.z0 * d / pinch.d0);
      glueTo(pinch.m, evToVb((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2));
      scheduleRender(true);
    }
    return;
  }
  if (panPt && panPt.id === e.pointerId && touches.size === 1) {
    var dx = e.clientX - panPt.x, dy = e.clientY - panPt.y;
    if (!panPt.on && Math.hypot(dx, dy) > 6) {
      panPt.on = true;
      clearTimeout(lpTimer); lpStart = null; closeMenu();
    }
    if (panPt.on) {
      var sc = evToVb(e.clientX, e.clientY).sc, ppm = chartPpm();
      view.mx -= dx / sc / ppm;
      view.my += dy / sc / ppm;
      freezeCamera();
      panPt.x = e.clientX; panPt.y = e.clientY;
      scheduleRender(true);
      return;
    }
  }
  if (lpStart && Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 12) { clearTimeout(lpTimer); lpStart = null; }
});
['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(function (ev) {
  chart.addEventListener(ev, function (e) {
    if (anchorPreviewDrag && anchorPreviewDrag.id === e.pointerId) {
      if (ev === 'pointerup') anchorPreviewDrag = null;
      else cancelAnchorPreviewDrag();
      return;
    }
    if (measureDrag && measureDrag.id === e.pointerId) {
      if (ev === 'pointerup' && measureDrag.moved) measure.place(measureDrag.preview,measureDrag.key);
      measureDrag = null; scheduleRender(true);
    }
    /* Editing: a tap that did not pan adds a point — on the water it appends,
       on a leg it inserts there. No menu, no long press, no selection needed. */
    if (ev === 'pointerup' && routeEditorActive() && !pinch && !edDrag && panPt &&
        panPt.id === e.pointerId && !panPt.on &&
        Math.hypot(e.clientX - panPt.x, e.clientY - panPt.y) <= 6) {
      var tapV = evToVb(e.clientX, e.clientY), tapP = chartPoint(tapV);
      if (tapP) {
        if (ED.moving >= 0) edMovePoint(ED.moving, tapP.lat, tapP.lon);
        else {
          var leg = ED.insertAt >= 0 ? ED.insertAt : edLegAt(tapV, centerRef());
          edAdd(tapP.lat, tapP.lon, leg >= 0 ? leg + 1 : null);
        }
        cancelChartGesture();
        return;
      }
    }
    if (ev === 'pointerup' && Date.now() >= heldUntil && !measure.on && !ED.on && !manualAnchor.draft &&
        !pinch && !edDrag && panPt && panPt.id === e.pointerId && !panPt.on &&
        Math.hypot(e.clientX-panPt.x,e.clientY-panPt.y)<=6 &&
        (!aisPress && (window.PalomaWeather?.pickPoint?.(e.clientX,e.clientY)||window.PalomaWeather?.pickStation?.(e.clientX,e.clientY)))) {
      cancelChartGesture(); return;
    }
    if (measure.on && ev === 'pointerup' && !pinch && !edDrag &&
        panPt && panPt.id === e.pointerId && !panPt.on) pickMeasurePoint(e);
    if (aisPress && aisPress.pointer === e.pointerId) {
      var pressed = aisPress;
      aisPress = null;
      if (!measure.on && ev === 'pointerup' && !pinch && !edDrag && panPt && !panPt.on &&
          Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= 6 &&
          hitAis(e.clientX, e.clientY) === pressed.id) selectAis(pressed.id, true);
    }
    touches.delete(e.pointerId);
    if (pinch && touches.size < 2) {
      pinch = null; saveCfg();
      // Continue the same gesture from the remaining finger's current position.
      // A cancelled gesture must never turn into a new pan or long press.
      if (ev === 'pointerup' && touches.size === 1) {
        var remaining = Array.from(touches.entries())[0];
        panPt = { id: remaining[0], x: remaining[1].x, y: remaining[1].y, on: true };
      }
    }
    if (edDrag && edDrag.id === e.pointerId) {
      if (edDrag.moved) {
        ED.moves.push({ i: edDrag.i, before: edDrag.from });
        edDraftSave();
      }
      edDrag = null; ED.drag = null; ED.snap = null;
      edLive(null);
      renderEditUI(); scheduleRender(true);
    }
    if (panPt && panPt.id === e.pointerId) panPt = null;
    clearTimeout(lpTimer); lpStart = null;
  });
});
chart.addEventListener('lostpointercapture', function (e) {
  if (anchorPreviewDrag && anchorPreviewDrag.id === e.pointerId) cancelAnchorPreviewDrag();
});
chart.addEventListener('wheel', function (e) {
  if (chartInteractionBlocked(e.clientX)) return;
  e.preventDefault();
  if (anchorPreviewDrag) return;
  var v = evToVb(e.clientX, e.clientY);
  var m = vbToM(v);
  cfg.zoom = clampChartZoom(clampChartZoom(cfg.zoom) * Math.exp(-e.deltaY * 0.0018));
  glueTo(m, v);   // zoom about the cursor
  scheduleRender(true);
  clearTimeout(wheelSaveT);
  wheelSaveT = setTimeout(saveCfg, 600);
}, { passive: false });
chart.addEventListener('contextmenu', function (e) {
  e.preventDefault();
  if (!touches.size && Date.now() >= heldUntil) openMenu(e.clientX, e.clientY);
});
window.addEventListener('blur', function() { clearTimeout(lpTimer); lpStart = null; closeMenu(); });


/* ---------- controls ---------- */
$('ancBtn').addEventListener('click', function () { cfg.anchorSet ? raiseAnchor() : dropAnchor(); render(); });
$('uwAncBtn').addEventListener('click', function () { cfg.anchorSet ? raiseAnchor() : dropAnchor(); render(); });
$('uwClearMark').addEventListener('click', function () {
  cfg.mark = null; saveCfg(); render();
});
/* View mode is a device preference and never changes the server watch. */
$('modeBtn').addEventListener('click', function () {
  setHelmMode(cfg.mapMode === 'underway' ? 'anchor' : 'sail');
});
// Do not infer the current view from the last save of the legacy gauges flag:
// the legacy app always persisted it, even when the user never set a view.
var chartPhone = matchMedia('(max-width:600px), (max-height:500px) and (orientation:landscape)');
// From 720 px up the helm keeps one persistent tool rail: every chart tool is a
// visible button, one tap from the chart. Below that the same tools ride in the
// Tools palette, because five labelled buttons do not fit a phone bar.
var chartRail = matchMedia('(min-width:720px)');
function chartRailed() { return !chartPhone.matches && chartRail.matches; }
function placeChartSourceStatus() {
  var status = $('chartSourceStatus');
  if (chartPhone.matches) $('anchorMessage').before(status);
  else $('layerSourceDetails').append(status);
}
var readingsOpen = null;
var chartSurface = null;
var controlsMode = null;
var controlsRailed = null;
var measureOrigin = null;
var quickTools = $('mobileChartTools'), quickToolsBtn = $('mobileChartToolsBtn');
var rail = $('chartToolRail'), chartToolbar = $('chartToolbar');
// The basemap switch only has room on the helm when the chart is tall enough to
// hold the toolbar, its own 44 px box and the camera stack without touching.
// Measured by a ResizeObserver, never per frame: a clientHeight read inside
// render() is a forced layout, and that throttles the scrub.
if (window.ResizeObserver) new ResizeObserver(function (entries) {
  var h = Math.round(entries[0].contentRect.height || 0);
  if (h) $('chartPage').dataset.chromeFit = h >= 380 ? 'on' : 'off';
}).observe(chartWrap);
var routesHome = $('rteScrim').parentElement;
var triggerIds = { tools:'mobileChartToolsBtn', layers:'chartToolsBtn', routes:'rteBtn',
  measure:'chartMeasureBtn', instruments:'chartInstrumentsBtn', readings:'watchSummary' };
function chartLayout() {
  return ['full', 'split', 'compact'].includes(cfg.chartLayout) ? cfg.chartLayout : chartPhone.matches ? 'full' : 'split';
}
function syncChartReadings() {
  var editing = routeEditorActive(), underway = cfg.mapMode === 'underway';
  el.ctlEdit.hidden = !editing;
  el.ctlAnchor.hidden = underway || editing;
  el.ctlUnderway.hidden = !underway || editing;
  var open = editing || (chartPhone.matches
    ? (readingsOpen == null ? chartLayout() === 'split' : readingsOpen)
    : chartSurface === 'readings');
  $('chartReadings').hidden = !open;
  $('chartPanelBtn').setAttribute('aria-expanded', String(open));
  $('watchSummary').setAttribute('aria-expanded', String(chartSurface === 'readings'));
}
function placeChartControls(mode) {
  var railed = mode !== 'phone' && chartRail.matches;
  if (controlsMode === mode && controlsRailed === railed) return;
  var previous = controlsMode;
  var focused = document.activeElement;
  controlsMode = mode;
  controlsRailed = railed;
  placeChartSourceStatus();
  var mobile = mode === 'phone';
  chartWrap.prepend(chartToolbar);
  var group = railed ? rail : quickTools;
  // One rail, five tools plus the history and route tools that used to hide in
  // the palette: Weather, Layers, Measure, Instruments, Gauges, History, Routes.
  group.append($('chartWeatherBtn'), $('chartToolsBtn'), $('chartMeasureBtn'),
    $('chartInstrumentsBtn'), $('historyBtn'), $('rteBtn'), $('anchorPreviewBtn'));
  // Gauges (compact chart) is a rail tool on the helm; on the phone it shares the
  // palette with Readings, which has no other home there.
  if (railed) rail.append($('chartCompactBtn'));
  else quickTools.append($('chartCompactBtn'), $('chartPanelBtn'));
  $('chartMeasureBtn').hidden = false;
  $('chartInstrumentsBtn').hidden = !railed;
  $('chartPanelBtn').hidden = !mobile;
  rail.hidden = !railed;
  quickToolsBtn.hidden = railed;
  quickToolsBtn.textContent = mobile ? 'Tools' : 'Chart tools';
  $('chartPage').dataset.controls = mode;
  $('chartPage').dataset.rail = railed ? 'on' : 'off';
  (mobile ? routesHome : chartWrap).append($('rteScrim'));
  if (chartSurface === 'tools' || (chartSurface === 'instruments' && !railed) ||
      (chartSurface === 'readings' && mobile)) chartSurface = null;
  syncTaskPanels();
  if (previous && focused !== document.body) {
    if (focused.getClientRects().length && document.activeElement !== focused) focused.focus({ preventScroll:true });
    else if (!focused.getClientRects().length) (railed ? $('chartToolsBtn') : quickToolsBtn).focus({ preventScroll:true });
  }
}
var railKey = '';
function syncRailWidth() {
  // The rail hugs its widest label, so the drawers and overlays that clear it
  // take their left edge from the measured rail instead of a fixed 98 px.
  // render() calls this on every frame, so the measurement is keyed on the few
  // things that can change the rail's width: a bare getBoundingClientRect here
  // forces a layout per frame and halves the 1024 px scrub rate on a software
  // renderer (22 fps against a 61 fps idle ceiling).
  var page = $('chartPage');
  if (page.dataset.rail !== 'on') {
    if (railKey) { page.style.removeProperty('--drawer-left'); railKey = ''; }
    return;
  }
  var key = innerWidth + '|' + rail.children.length + '|' + $('chartCompactBtn').textContent;
  if (key === railKey) return;
  var w = Math.round(rail.getBoundingClientRect().width);
  if (!w) return;                       // not laid out yet: retry on the next frame
  railKey = key;
  page.style.setProperty('--drawer-left', (12 + w + 10) + 'px');
}
function syncMapFs() {
  var layout = chartLayout(), full = layout === 'full';
  $('compareCharts').hidden = !full;
  if (comparingCharts && (!full || curPage !== 0)) setComparison(false);
  el.app.classList.toggle('mapfs', full && curPage === 0);
  $('chartPage').dataset.chartLayout = layout;
  placeChartControls(chartPhone.matches ? 'phone' : full ? 'rail' : 'dashboard');
  cfg.gaugesOpen = layout !== 'full' || chartSurface === 'instruments';
  el.gaugesCol.hidden = !cfg.gaugesOpen;
  var button = el.gaugeBtn;
  var mode = (chartPhone.matches ? 'phone-' : 'helm-') + (full ? 'full' : 'split');
  if (button.dataset.mode !== mode) {
    button.dataset.mode = mode;
    var label = full ? 'Gauges' : 'Chart';
    button.innerHTML = icon('full-chart', 24) + '<span>' + label + '</span>';
    button.title = full ? 'Return to gauges' : 'Expand chart';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-controls', 'chartWrap');
    button.removeAttribute('aria-pressed');
    button.setAttribute('aria-expanded', String(full));
  }
  $('chartCompactBtn').textContent = layout === 'compact' ? 'Split view' : chartPhone.matches || chartRailed() ? 'Gauges' : 'Compact gauges';
  $('chartCompactBtn').setAttribute('aria-pressed', String(layout === 'compact'));
  // The status bar's expand button names where it takes you, like the chart's.
  var sbFullToggle = $('sbFull');
  if (sbFullToggle) {
    var sbLabel = full ? 'Gauges' : 'Full chart';
    var sbSpan = sbFullToggle.querySelector('span');
    if (sbSpan && sbSpan.textContent !== sbLabel) sbSpan.textContent = sbLabel;
    // Only write when the label really changed: this runs on every map frame.
    if (sbFullToggle.dataset.full !== String(full)) {
      sbFullToggle.dataset.full = String(full);
      sbFullToggle.setAttribute('aria-label', full ? 'Return to gauges' : 'Expand chart');
    }
  }
  // Measured last: the gauges label can widen the rail, and the drawers follow it.
  syncRailWidth();
}
function setChartLayout(layout) {
  var previous = chartLayout();
  var scale = chartPpm();
  if (layout === 'full' && previous !== 'full') cfg.chartRestore = previous;
  cfg.chartLayout = layout;
  readingsOpen = null;
  syncMapFs();
  syncChartReadings();
  if (layout === 'full') $('chartPage').scrollTop = 0;
  syncVB();
  cfg.zoom = clampChartZoom(scale / chartScaleBase());
  saveCfg();
  scheduleRender();
}
function syncTaskPanels() {
  quickTools.hidden = chartSurface !== 'tools'
  if (chartSurface === 'tools') syncFieldTool();
  $('chartTools').hidden = chartSurface !== 'layers';
  // The layers panel replaces the palette on the phone, where there is no Escape
  // key: the visible Back affordance is the only written route to the palette.
  var toolsBack = $('chartToolsBack');
  if (toolsBack) toolsBack.hidden = !chartPhone.matches;
  $('rteScrim').hidden = chartSurface !== 'routes';
  var instruments = chartSurface === 'instruments';
  $('instrumentsDrawer').hidden = !instruments;
  if (instruments && !el.gaugesCol.closest('#instrumentsDrawer')) $('instrumentsDrawer').append(el.gaugesCol);
  else if (!instruments && el.gaugesCol.closest('#instrumentsDrawer')) $('chartPage').append(el.gaugesCol);
  for (var name of ['tools','layers','routes','instruments'])
    $(triggerIds[name]).setAttribute('aria-expanded', String(chartSurface === name));
  $('chartMeasureBtn').setAttribute('aria-pressed', String(chartSurface === 'measure'));
  syncChartReadings();
}
function showChartSurface(name) {
  if (name) { stopAnchorPreview(false); window.PalomaWeather?.close(false); }
  if (chartSurface === 'measure' && name !== 'measure') {
    measure.on = false; measureDrag = null; measure.clear();
    $('measurePanel').hidden = true;
  }
  chartSurface = name;
  if (name) { closeMenu(); closeAis(false); }
  syncTaskPanels();
  syncMapFs();
  var initial = { tools:'chartToolsBtn', layers:'chartSource', routes:'rteClose', instruments:'instrumentsClose', readings:'modeBtn' }[name];
  if (initial) $(initial).focus({ preventScroll:true });
  scheduleRender(true);
}
$('chartWeatherBtn').addEventListener('click', function () {
  stopAnchorPreview(false);
  closeChartSurface(false);
  window.PalomaWeather?.open($('chartWeatherBtn').getClientRects().length ? $('chartWeatherBtn') : quickToolsBtn);
});
// The phone's Field tool is the one-tap route to the weather layer sheet: the
// chart bar cannot carry another icon button at 390 px (33 px of slack), so the
// second tap lives in the Tools palette instead of a third inside the drawer.
function syncFieldTool() {
  var drawer = $('weatherLayersBtn'), tool = $('mobileFieldBtn');
  if (!drawer || !tool) return;
  tool.setAttribute('aria-expanded', drawer.getAttribute('aria-expanded') || 'false');
}
// The weather pane owns the field name; the palette tool only mirrors it, so it
// always reads the same as the drawer's own button.
window.addEventListener('paloma-weather-field', function (e) {
  var tool = $('mobileFieldBtn');
  if (!tool || !e.detail?.label) return;
  var label = tool.querySelector('.ic-t') || tool;
  if (label.textContent !== e.detail.label) label.textContent = e.detail.label;
  tool.dataset.layer = e.detail.layer;
});
$('mobileFieldBtn').addEventListener('click', function () {
  stopAnchorPreview(false);
  closeChartSurface(false);
  window.PalomaWeather?.fieldSheet(quickToolsBtn);
});
window.addEventListener('paloma-weather-change', function (e) {
  $('chartWeatherBtn').setAttribute('aria-expanded', String(e.detail));
  syncFieldTool();
});
$('watchSummary').addEventListener('click', function () {
  toggleChartSurface('readings');
});

/* ---------- Plan / Sail / Anchor mode switch ----------
   index.html ships the three buttons with data-set-mode, but nothing wired
   them: clicking did nothing, no button showed as selected, and the page had
   no mode at all. The app has two chart states (cfg.mapMode anchor|underway);
   the design has three modes, so plan and sail both mean under way. */
(function () {
  var opts = document.querySelectorAll('[data-set-mode]');
  if (!opts.length) return;
  var VALID = { plan: 1, sail: 1, anchor: 1 };
  function applyMode(mode) {
    if (!VALID[mode]) return;
    cfg.mode = mode;
    document.documentElement.dataset.mode = mode;
    document.documentElement.dataset.mapMode = mode === 'anchor' ? 'anchor' : 'underway';
    Array.prototype.forEach.call(opts, function (b) {
      var on = b.dataset.setMode === mode;
      /* State is aria-pressed now: Tailwind's aria-[pressed=true] variants
         draw the active pill, so there is one source of truth, not two. */
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
    });
    saveCfg();
    window.dispatchEvent(new CustomEvent('paloma-mode', { detail: { mode: mode } }));
  }
  Array.prototype.forEach.call(opts, function (b) {
    b.addEventListener('click', function () { applyMode(b.dataset.setMode); });
  });
  applyMode(VALID[cfg.mode] ? cfg.mode : 'anchor');
})();
function closeChartSurface(restore) {
  var previous = chartSurface;
  showChartSurface(null);
  if (!restore || !previous) return;
  var btn = $(triggerIds[previous]);
  (btn && btn.getClientRects().length ? btn : quickToolsBtn).focus({ preventScroll:true });
}
function toggleChartSurface(name) {
  if (chartSurface === name) closeChartSurface(true);
  else showChartSurface(name);
}
$('gaugeBtn').addEventListener('click', function () {
  setChartLayout(chartLayout() === 'full' ? (cfg.chartRestore || 'split') : 'full');
});
el.gaugeBtn.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && !chartSurface && chartLayout() === 'full') {
    event.preventDefault();
    setChartLayout(cfg.chartRestore || 'split');
    el.gaugeBtn.focus({preventScroll:true});
  }
});
$('chartCompactBtn').addEventListener('click', function () {
  closeChartSurface(true);
  setChartLayout(chartLayout() === 'compact' ? 'split' : 'compact');
});
$('chartPanelBtn').addEventListener('click', function () {
  if (chartPhone.matches) {
    if (!ED.on) readingsOpen = $('chartReadings').hidden;
    closeChartSurface(true);
  } else toggleChartSurface('readings');
});
quickToolsBtn.addEventListener('click', function () {
  // On the phone the Layers panel is shown in place of the palette, so the Tools
  // trigger has to lead back to it rather than close every surface at once.
  if (chartSurface === 'layers' && chartPhone.matches) showChartSurface('tools');
  else toggleChartSurface('tools');
});
$('chartToolsBtn').addEventListener('click', function () { toggleChartSurface('layers'); });
var chartToolsBackBtn = $('chartToolsBack');
if (chartToolsBackBtn) chartToolsBackBtn.addEventListener('click', function () { showChartSurface('tools'); });
$('chartToolsClose').addEventListener('click', function () { closeChartSurface(true); });
$('chartInstrumentsBtn').addEventListener('click', function () { toggleChartSurface('instruments'); });
$('instrumentsClose').addEventListener('click', function () { closeChartSurface(true); });
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape' || !chartSurface || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  if (measure.on) finishMeasure();
  else closeChartSurface(true);
});
document.addEventListener('pointerdown', function (e) {
  if (e.target.closest('#sceneControls,#chartStage[data-chart-3d] .raster-pane,.weather-drawer') || (chartSurface !== 'tools' && chartSurface !== 'layers')) return;
  if (!e.target.closest('#chartToolbar,#chartToolRail,#mobileChartTools,#chartTools')) {
    var panel = chartSurface === 'tools' ? quickTools : $('chartTools');
    closeChartSurface(panel.contains(document.activeElement));
  }
});
if (chartPhone.addEventListener) chartPhone.addEventListener('change', function () {
  syncMapFs();
  syncChartReadings();
  pageX(0);
  scheduleRender();
});
// Crossing 720 px swaps the palette for the rail (and back) without a reload.
if (chartRail.addEventListener) chartRail.addEventListener('change', function () {
  syncMapFs();
  scheduleRender();
});

/* ---------- routes sheet + editor wiring ---------- */
$('rteBtn').addEventListener('click', openRoutes);
$('rteClose').addEventListener('click', closeRoutes);
$('rteScrim').addEventListener('click', function (e) { if (e.target === $('rteScrim')) closeRoutes(); });
$('rteTools').addEventListener('toggle', function () { if (!$('rteScrim').hidden) renderRouteList(); });
function startMeasure() {
  if (!centerRef() || $('chartStage').classList.contains('chart-blocked')) return;
  if (measure.on) { finishMeasure(); return; }
  measureReturnToChart = this.id === 'chart';
  measure.on = true; measure.clear();
  showChartSurface('measure');
  $('measurePanel').hidden = false;
  $('measureDone').focus({ preventScroll:true });
}
$('chartMeasureBtn').addEventListener('click', startMeasure);
$('measureDone').addEventListener('click', finishMeasure);
$('measureReset').addEventListener('click', function() { measure.clear(); measureDrag = null; chart.focus(); scheduleRender(true); });
['a','b'].forEach(function(key,i) {
  $(i ? 'measureEnd' : 'measureStart').addEventListener('click', function() {
    measure.replace = key; chart.focus(); scheduleRender(true);
  });
});
$('measureBtn').addEventListener('click', startMeasure);
$('rteNew').addEventListener('click', function () { if (cfg.token) edStart(null); });
$('rteStopNav').addEventListener('click', function () {
  btnBusy(this, clearCourse().then(renderRouteList), 'STOPPED');
});
$('wptFromMark').addEventListener('click', function () {
  var p = cfg.mark || S.cur;
  if (!p) { this.textContent = 'NO MARK OR FIX'; return; }
  var self = this;
  btnBusy(self, saveWaypoint(null, 'Mark ' + fmtClock24(Date.now()), p)
    .then(loadResources).then(renderRouteList), 'SAVED');
});
/* One delegated handler for the whole list — rows are rebuilt on every change. */
$('rteList').addEventListener('click', function (e) {
  var btn = e.target.closest('button[data-act]'); if (!btn) return;
  var row = btn.closest('.resrow'); if (!row) return;
  var kind = row.dataset.kind, id = row.dataset.id, act = btn.dataset.act;
  if (act === 'preview') { previewResource(kind, id); return; }
  if (act === 'more') {
    var open = row.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
    return;
  }
  if (!cfg.token) return;
  if (act === 'edit') { edStart(id); return; }
  if (act === 'del') {
    if (btn.dataset.armed !== '1') {
      btn.dataset.armed = '1'; btn.textContent = 'SURE?';
      setTimeout(function () { btn.dataset.armed = ''; btn.textContent = 'DEL'; }, 4000);
      return;
    }
    btnBusy(btn, deleteResource(kind, id).then(loadResources).then(renderRouteList), 'GONE');
    return;
  }
  if (act === 'go') {
    btnBusy(btn, (kind === 'routes' ? activateRoute(id, false) : activateWaypoint(id))
      .then(renderRouteList), 'ON');
    return;
  }
  if (act === 'rev') {
    btnBusy(btn, activateRoute(id, true).then(renderRouteList), 'ON');
  }
});

$('edCancel').addEventListener('click', function () { edStop(); });
$('edDelPt').addEventListener('click', edDeleteSel);
$('edUndo').addEventListener('click', edUndo);
$('edRedo').addEventListener('click', edRedo);
$('edUndoMove').addEventListener('click', edUndoMove);
$('edMove').addEventListener('click', function () {
  if (ED.sel < 0) return;
  ED.moving = ED.sel; ED.insertAt = -1;
  renderEditUI(); chart.focus({ preventScroll: true });
});
$('edInsert').addEventListener('click', function () {
  if (ED.sel < 0) return;
  ED.insertAt = ED.sel; ED.moving = -1;
  renderEditUI(); chart.focus({ preventScroll: true });
});
$('edWaypoint').addEventListener('click', function () {
  var p = ED.sel >= 0 ? ED.pts[ED.sel] : null;
  if (!p || !cfg.token) return;
  var self = this, i = ED.sel + 1;
  btnBusy(self, saveWaypoint(null, 'WP ' + i + ' · ' + ED.name, p).then(function () {
    return loadResources();
  }), 'SAVED');
});
$('edSave').addEventListener('click', function () {
  if (!cfg.token || !ED.valid?.() || cfg.token !== ED.pairedToken || ED.pts.length < 2 || this.disabled) return;
  var self = this, id = ED.id;
  // Save back to the route that was opened. Only a new draft posts a resource.
  btnBusy(self, saveRoute(id, ED.name, ED.pts).then(function () {
    return loadResources();
  }).then(function () {
    edStop(false);
  }), 'SAVED');
});

/* ---------- pairing ---------- */
var pairTimer = null;
function showPairState() {
  var s = $('pairState');
  s.textContent = cfg.token ? 'PAIRED' : cfg.pairHref ? 'WAITING FOR APPROVAL' : 'READ-ONLY';
  s.style.color = cfg.token ? 'var(--cy)' : cfg.pairHref ? 'var(--am)' : '';
  $('pairBtn').textContent = cfg.token ? 'UNPAIR' : cfg.pairHref ? 'CHECK APPROVAL' : 'PAIR WITH SIGNALK';
}
function pairNote(st) {
  $('pairNote').textContent =
    st === 'APPROVED' ? 'Paired. Routes and waypoints can now be created, edited and followed.'
  : st === 'PENDING' ? 'Waiting — approve it in the SignalK admin UI under Security → Access Requests. This checks itself every few seconds; no need to tap again.'
  : st === 'GONE' ? 'The server no longer has that request — pending requests are held in memory and a SignalK restart loses them, even if the device was approved. Tap PAIR WITH SIGNALK to ask again, then approve it.'
  : 'Request was ' + st + '. Tap PAIR WITH SIGNALK to ask again.';
}
/* Poll on a timer while the settings sheet is open: approval happens on another
 * device, so requiring a tap at exactly the right moment is a poor design. */
function pairAutoPoll(on) {
  clearInterval(pairTimer); pairTimer = null;
  if (!on) return;
  pairTimer = setInterval(function () {
    if (cfg.token || !cfg.pairHref) return;
    pairPoll().then(function (st) {
      showPairState();
      if (st !== 'PENDING') { pairNote(st); }
      if (st === 'APPROVED') { pairAutoPoll(false); loadResources().catch(function () {}); }
    }).catch(function () {});
  }, 3000);
}
$('pairBtn').addEventListener('click', function () {
  var self = this;
  if (cfg.token) {
    cfg.token = null; saveCfg(); showPairState();
    $('pairNote').textContent = 'Unpaired. Reading and following still work; creating and editing do not.';
    return;
  }
  if (cfg.pairHref) {
    btnBusy(self, pairPoll().then(function (st) {
      showPairState(); pairNote(st);
      if (st !== 'APPROVED' && st !== 'PENDING') throw new Error(st);
    }), 'OK');
    return;
  }
  btnBusy(self, pairRequest().then(function (st) {
    showPairState(); pairNote(st);
    if (st === 'APPROVED') loadResources().catch(function () {});
  }), 'SENT');
});
$('snoozeBtn').addEventListener('click', function () { S.snoozeUntil = Date.now() + 300000; stopSiren(); });
$('muteBtn').addEventListener('click', function () { cfg.muted = !cfg.muted; saveCfg(); render(); });
// The rail has no gust reset any more: the card's "gust" is a rolling ten-minute
// peak and its sparkline peak is read off the 24 h history, so there is nothing
// to reset by hand.
$('themeBtn').addEventListener('click', function () {
  cfg.theme = { day: 'night', night: 'auto', auto: 'day' }[cfg.theme] || 'day';
  saveCfg(); render();
});
/* The helm menu holds Setup, the page tabs, the GPS source and the theme, so it
   must open: prior to this the shell shipped the button and the container with
   no handler, leaving those controls unreachable. */
(function () {
  var btn = document.getElementById('helmMenuBtn'), menu = document.getElementById('helmMenu');
  if (!btn || !menu) return;
  function setOpen(open) {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }
  btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(menu.hidden); });
  document.addEventListener('pointerdown', function (e) {
    if (menu.hidden || menu.contains(e.target) || btn.contains(e.target)) return;
    setOpen(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); }
  });
  menu.addEventListener('click', function (e) {
    if (e.target.closest('button')) setOpen(false);
  });
})();
/* The segmented control was inert markup until this handler: wire it to
   setHelmMode and let Left/Right move through the three modes. */
(function () {
  var group = document.getElementById('modeSwitch');
  if (!group) return;
  group.addEventListener('click', function (e) {
    var opt = e.target.closest('.mode-opt');
    if (opt) setHelmMode(opt.dataset.setMode);
  });
  group.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var opts = [].slice.call(group.querySelectorAll('.mode-opt'));
    var at = opts.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    var next = opts[(at + (e.key === 'ArrowRight' ? 1 : opts.length - 1)) % opts.length];
    next.focus();
    setHelmMode(next.dataset.setMode);
  });
})();
/* The status bar's two actions are the same commands as the chart's own
   Follow and Chart controls, so there is one handler for each decision. */
$('sbCentre').addEventListener('click', function () { $('ctrBtn').click(); });
$('sbFull').addEventListener('click', function () { $('gaugeBtn').click(); });
$('radSlider').addEventListener('input', function (e) { radiusDraft = +e.target.value; cfg.anchorRadiusDefault = radiusDraft; saveCfg(); render(); });
$('anchorApply').addEventListener('click', function () {
  // Dedicated legacy radius action only. Map preview edits never touch radiusDraft.
  if (mayApplyLegacyRadius()) anchorCommand('setZone', {zone:{type:'circle', radius:radiusDraft}});
});
/* Anchor band actions. They live at app level, so the same two buttons work in
   split, full-chart and phone without the chart strip being on screen. */
function setRadiusRow(open) {
  el.abRadiusRow.hidden = !open;
  el.abRadiusBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    renderAnchorRadius();
    el.abRadiusRange.focus({ preventScroll: true });
  } else el.abRadiusBtn.focus({ preventScroll: true });
}
el.abRadiusBtn.addEventListener('click', function () { setRadiusRow(el.abRadiusRow.hidden); });
el.abRadiusRange.addEventListener('input', function (e) {
  radiusDraft = +e.target.value;
  cfg.anchorRadiusDefault = radiusDraft;
  saveCfg();
  el.abRadiusOut.textContent = Math.round(radiusDraft) + ' m';
  renderAnchorRadius();
  render();
});
el.abRadiusApply.addEventListener('click', function () {
  if (mayApplyLegacyRadius()) anchorCommand('setZone', { zone: { type: 'circle', radius: radiusDraft } });
});
el.abRadiusDone.addEventListener('click', function () { setRadiusRow(false); });
el.abDisarmBtn.addEventListener('click', function () { if (!el.abDisarmBtn.disabled) anchorCommand('raise', {}); });
$('anchorPreviewBtn').addEventListener('click', function () { startAnchorPreview(); });
$('anchorPreviewCancel').addEventListener('click', function () { stopAnchorPreview(true); });
['anchorPreviewLat', 'anchorPreviewLon', 'anchorPreviewRadius'].forEach(function (id) {
  $(id).addEventListener('change', function () {
    if (!manualAnchor.check(previewAuthority())) { scheduleRender(true); return; }
    if (this.checkValidity() && Number.isFinite(this.valueAsNumber)) {
      if (id === 'anchorPreviewRadius') manualAnchor.resize(this.valueAsNumber);
      else {
        var p = Object.assign({}, manualAnchor.draft.position);
        p[id === 'anchorPreviewLat' ? 'lat' : 'lon'] = this.valueAsNumber;
        manualAnchor.move(p);
      }
    }
    renderAnchorPreview(centerRef(), chartPpm(), true);
  });
});
document.addEventListener('keydown', function (e) {
  if (manualAnchor.draft && e.key === 'Escape' && !document.querySelector('dialog[open]')) {
    e.preventDefault(); e.stopImmediatePropagation(); stopAnchorPreview(true);
  }
}, true);
document.addEventListener('visibilitychange', function () { if (document.hidden && manualAnchor.draft) stopAnchorPreview(false); });
var trackSliderTimer;
$('winSlider').addEventListener('input', function (e) { cfg.windowMin = winFromSlider(+e.target.value); saveCfg();clearTimeout(trackSliderTimer);trackSliderTimer=setTimeout(fetchRecordedTracks,250);render(); });
$('zoomIn').addEventListener('click', function () { if (chart3D) chart3D.map.zoomIn(); else { applyZoom(1.6); saveCfg(); } });
$('zoomOut').addEventListener('click', function () { if (chart3D) chart3D.map.zoomOut(); else { applyZoom(1 / 1.6); saveCfg(); } });
$('ctrBtn').addEventListener('click', function () {
  if (!chart3D) { followBoat(); return; }
  var position = liveCameraPosition();
  if (position) chart3D.map.jumpTo({center:[position.lon, position.lat]});
});

$('gpsChip').addEventListener('click', function () {
  cfg.posSrc = cfg.posSrc === 'sk' ? 'ipad' : 'sk';
  saveCfg(); render();
});

/* trends page: time-window selector + manual refresh */
function setHistWin(w) {
  HIST.win = w;
  el.tw24h.className = 'tbtn tab' + (w === '24h' ? ' on' : '');
  el.tw3d.className = 'tbtn tab' + (w === '3d' ? ' on' : '');
  el.tw7d.className = 'tbtn tab' + (w === '7d' ? ' on' : '');
  histMaybeFetch(false);
  scheduleRender();
}
el.tw24h.addEventListener('click', function () { setHistWin('24h'); });
el.tw3d.addEventListener('click', function () { setHistWin('3d'); });
el.tw7d.addEventListener('click', function () { setHistWin('7d'); });
el.histRefresh.addEventListener('click', function () { btnBusy(this, histFetch()); });

/* ---------- swipeable pages (anchor watch <-> engine <-> environment) ---------- */
var mainEl = document.querySelector('main'), pagesEl = $('pages');
var pdots = document.querySelectorAll('.pdot');
var PAGE_N = document.querySelectorAll('.page').length;
var curPage = 0, sw = null;

// The pages sit side by side with a CSS gap, so each step is one viewport width
// PLUS that gap. Read it rather than hard-coding 16: a breakpoint that changes
// .pages{gap} would otherwise leave every page progressively more misaligned,
// which looks like a rendering bug rather than a units mismatch.
function pageGap() {
  var g = parseFloat(getComputedStyle(pagesEl).columnGap);
  return isFinite(g) ? g : 16;
}
function pageX(dx) {
  pagesEl.style.transform = 'translateX(' + (-(curPage * (mainEl.clientWidth + pageGap())) + dx) + 'px)';
}
/* The page tabs are a bits-ui component; it only announces intent. */
window.addEventListener('paloma-page', function (e) {
  var want = e.detail, kids = pagesEl.children;
  for (var i = 0; i < kids.length; i++) {
    if (kids[i].id.replace(/Page$/, '') === want) { setPage(i); break; }
  }
});
/* Page tabs (bits-ui): click anywhere on a tab and the pager follows. */
document.addEventListener('click', function (e) {
  var t = e.target && e.target.closest ? e.target.closest('#pageTabs [role=tab]') : null;
  if (!t) return;
  var name = (t.textContent || '').trim().toLowerCase();
  var want = name.indexOf('energy') === 0 ? 1 : name.indexOf('vessel') === 0 ? 2 : 0;
  setPage(want);
  window.dispatchEvent(new CustomEvent('paloma-page-set', { detail: ['chart','energy','vessel'][want] }));
});
function setPage(i, initializing) {
  var next = clamp(i, 0, PAGE_N - 1);
  window.dispatchEvent(new CustomEvent('paloma-page-set', { detail: pagesEl.children[next] ? pagesEl.children[next].id.replace(/Page$/, '') : 'chart' }));
  if (next !== curPage) {
    if (chart3D) stopChart3D();
    stopAnchorPreview(false);
    window.PalomaWeather?.close(false);
    LS.set('aw.shared.page', pagesEl.children[next].id);
    if (chartSurface) closeChartSurface(false);
  }
  curPage = next;
  pagesEl.classList.toggle('drag', initializing === true);
  syncMapFs();               // before pageX: full chart changes the app padding,
  pageX(0);                  // and the step is measured off main's width
  for (var j = 0; j < pdots.length; j++) {
    pdots[j].classList.toggle('on', j === curPage);
    pdots[j].setAttribute('aria-current', j === curPage ? 'page' : 'false');
    pagesEl.children[j].inert = j !== curPage;
  }
  if (curPage === PAGE_BATT) histMaybeFetch(false);   // trends: fetch history on page entry
  hourChartsAt = 0;        // the page's charts are guarded now, so repaint at once
  scheduleRender();
}
for (var pi = 0; pi < pdots.length; pi++) (function (i) {
  pdots[i].addEventListener('click', function () { setPage(i); });
})(pi);

mainEl.addEventListener('pointerdown', function (e) {
  if (e.target.closest && e.target.closest('#chart, [data-interactive-chart], input, button, select, summary, .cmenu, .chart-tools, #rteScrim')) return;
  sw = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
});
mainEl.addEventListener('pointermove', function (e) {
  if (!sw || e.pointerId !== sw.id) return;
  var dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.on) {
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 2) { sw.on = true; pagesEl.classList.add('drag'); }
    else if (Math.abs(dy) > 16) { sw = null; return; }
  }
  if (sw.on) {
    // rubber-band past the first/last page
    var lim = (curPage === 0 && dx > 0) || (curPage === PAGE_N - 1 && dx < 0) ? dx / 3 : dx;
    pageX(lim);
  }
});
function swEnd(e) {
  if (!sw || e.pointerId !== sw.id) return;
  var dx = e.clientX - sw.x;
  var np = sw.on && Math.abs(dx) > 60 ? curPage + (dx < 0 ? 1 : -1) : curPage;
  sw = null;
  setPage(np);
}
mainEl.addEventListener('pointerup', swEnd);
mainEl.addEventListener('pointercancel', swEnd);
// A resize is the reliable viewport signal: the phone media query's change
// event can land before the module subscribed, leaving the chart controls in the
// previous layout (Layers/Routes unreachable). syncMapFs is idempotent.
window.addEventListener('resize', function () { syncMapFs(); setPage(curPage); scheduleRender(); });

/* ---------- settings sheet + debug tab ---------- */
var scrim = $('scrim'), dbgOn = false;

$('perfReset').addEventListener('click', function () {
  PERF.timers = {}; PERF.frames = []; PERF.longtasks = 0;
  PERF.deltas = PERF.values = PERF.rateD = PERF.rateV = 0; PERF.rateT = 0;
  PERF.stores = 0; PERF.storeMs = 0;
  renderDebug();
});

function showTab(dbg) {
  dbgOn = dbg;
  perfSampling(dbg);   // frame sampling costs battery; only while looking at it
  $('tabSet').hidden = dbg;
  $('tabDbg').hidden = !dbg;
  $('tabSetBtn').className = 'tbtn tab' + (dbg ? '' : ' on');
  $('tabDbgBtn').className = 'tbtn tab' + (dbg ? ' on' : '');
  if (dbg) renderDebug();
}
$('tabSetBtn').addEventListener('click', function () { showTab(false); });
$('tabDbgBtn').addEventListener('click', function () { showTab(true); });

$('setBtn').addEventListener('click', function () {
  $('fHost').value = cfg.skHost;
  $('fBoat').value = cfg.boatName;
  $('fTack').value = cfg.tackAngle || 45;
  $('trkInfo').textContent = recordedTracks.segments.reduce(function (n, rows) { return n + rows.length; }, 0) + ' SIGNALK POINTS · DEVICE SNAPSHOT';
  showServerCache();
  showTileCache();
  $('gpsNote').textContent = (!window.isSecureContext && location.hostname !== 'localhost')
    ? 'iPad GPS needs HTTPS: enable SSL in SignalK server settings and open this app via https:// (then wss:// streaming and geolocation both work).'
    : 'The iPad GPS is used as the watch position (with the boat GPS as fallback); nothing is written back to SignalK.';
  showPairState();
  showTab(false);
  scrim.hidden = false;
  pairAutoPoll(true);
});
$('closeSet').addEventListener('click', function () {
  perfSampling(false);
  pairAutoPoll(false);
  var host = $('fHost').value.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  var boat = $('fBoat').value.trim();
  var changedHost = host && host !== cfg.skHost;
  if(!changedHost&&$('chartPairA').value&&$('chartPairB').value&&$('chartPairA').value!==$('chartPairB').value){mapCharts.pair=[$('chartPairA').value,$('chartPairB').value];saveChartCatalogue();refreshChartPair();}
  if (changedHost) { delete cfg.token; delete cfg.pairHref; delete cfg.clientId; }
  if (host) cfg.skHost = host;
  if (boat) cfg.boatName = boat.toUpperCase();
  var ta = parseFloat($('fTack').value);
  if (isFinite(ta)) cfg.tackAngle = clamp(ta, 25, 70);   // anything outside is a typo
  saveCfg();
  $('boatName').textContent = cfg.boatName;
  if (changedHost) { anchorOverlays.reset();resetEquipmentReadings(); selfCtx = null; forgetBoatFix(); recordedTracks.reset(); anchorWatch.reset(); serverZoneSignature = ''; anchorWatch.refresh(); fetchRecordedTracks(); mapCharts.loading = false; restoreChartCatalogue(); loadChartLayer(); HIST.loadedAt = 0; HIST.analysis = null; HIST.series = {}; HIST.rev++; connect(); }
  scrim.hidden = true;
});
document.addEventListener('paloma-feedback-pick',function(){perfSampling(false);pairAutoPoll(false);scrim.hidden=true;});
scrim.addEventListener('click', function (e) { if (e.target === scrim) $('closeSet').click(); });

var polarArmed = false;
$('clrPolar').addEventListener('click', function () {
  var b = $('clrPolar');
  if (!polarArmed) {
    polarArmed = true; b.textContent = 'TAP AGAIN';
    setTimeout(function () { polarArmed = false; b.textContent = 'RESET'; }, 4000);
    return;
  }
  polar = { h: [[], [], [], []], n: [0, 0, 0, 0] };
  for (var i = 0; i < 4; i++) for (var j = 0; j < TACK_BINS; j++) polar.h[i][j] = 0;
  savePolar();
  polarArmed = false; b.textContent = 'RESET';
  renderDebug();
});

/* Two chart caches, and the difference matters when something looks wrong.
 *
 * The one on the pi is the real store: every tile ever fetched, kept forever,
 * shared by every device aboard, and seedable in advance. The one on this
 * device is the service worker's (see sw.js) — smaller, and there for the case
 * the pi cannot answer at all, which is to say whenever the iPad is off the
 * boat. */
mountRegions(function () {
  var ref = centerRef(), bounds = null, ppm = chartPpm();
  if (ref) {
    var sw = fromXY(view.mx - VB.cx / ppm, view.my - VB.cy / ppm, ref);
    var ne = fromXY(view.mx + VB.cx / ppm, view.my + VB.cy / ppm, ref);
    bounds = [sw.lon, sw.lat, ne.lon, ne.lat];
  }
  return { server: skUrl(''), rows: mapCharts.rows, selected: mapCharts.selected, bounds: bounds, zoom: ref && idealTileZ(ref.lat, ppm) };
}, PalomaChartSources.tileURL, skHeaders);
function showServerCache() {
  var out = $('srvTileInfo');
  var chart = selectedMapChart();
  if (mapCharts.selected !== '__chs__') {
    out.textContent = chart && chart.serverCached ? 'SIGNALK CHARTS' : 'DIRECT SOURCE';
    $('srvTileNote').textContent = chart && chart.serverCached
      ? 'The selected chart uses SignalK’s local tile endpoint. Its configured proxy keeps fetched tiles in the Pi’s existing MBTiles cache. Manage downloads in SignalK Charts.'
      : 'This source does not advertise a SignalK tile proxy. Only successful tiles readable by the browser can be saved on this device.';
    return;
  }
  if (!chartCache) {
    out.textContent = 'CHS DIRECT';
    $('srvTileNote').textContent = 'CHS fallback uses the direct Canadian service. Select a SignalK chart on the map to use its local/proxied tiles.';
    return;
  }
  wxFetch(skUrl(CACHE_TILES + 'stats')).then(function (j) {
    chartCache = j;
    var mb = j.bytes / 1048576;
    var txt = j.charted.toLocaleString() + ' TILES · ' + mb.toFixed(mb >= 100 ? 0 : 1) + ' MB';
    if (j.savedPct) txt += ' · ' + j.savedPct + '% SAVED';
    if (j.upstream && j.upstream !== 'closed') txt += ' · CHS UNREACHABLE';
    out.textContent = txt;
  }).catch(function (error) { out.textContent = 'SERVER CACHE STATS ERROR: ' + error.message; });
}

var TILE_CACHE = 'paloma-dashboard:' + new URL('.', import.meta.url).href + '|tiles:v1';
var deviceCache = PalomaDeviceCache.create({ navigator: navigator, secure: window.isSecureContext,
  onChange: function (status) {
    $('deviceCacheStatus').textContent = status.detail;
    $('deviceCacheStatus').dataset.state = status.state;
    scheduleRender();
  } });
$('retryDeviceCache').addEventListener('click', function () { deviceCache.start().then(showTileCache); });
function showTileCache() {
  $('deviceCacheStatus').textContent = deviceCache.status().detail;
  var out = $('tileInfo');
  if (!window.caches) { out.textContent = 'STORAGE NOT AVAILABLE'; return; }
  caches.open(TILE_CACHE).then(function (c) { return c.keys(); }).then(function (keys) {
    var txt = keys.length + ' VISITED TILES';
    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().then(function (s) {
        out.textContent = txt + ' · ' + (s.usage / 1048576).toFixed(1) + ' MB ORIGIN STORAGE';
      }, function () { out.textContent = txt; });
    }
    out.textContent = txt;
  }).catch(function (error) { out.textContent = 'STORAGE ERROR: ' + error.message; });
}
var tilesArmed = false;
$('clrTiles').addEventListener('click', function () {
  var b = $('clrTiles');
  if (!tilesArmed) {
    tilesArmed = true; b.textContent = 'TAP AGAIN TO CLEAR';
    setTimeout(function () { tilesArmed = false; b.textContent = 'CLEAR VISITED TILES'; }, 4000);
    return;
  }
  tilesArmed = false; b.textContent = 'CLEAR VISITED TILES';
  if (!window.caches) return;
  caches.delete(TILE_CACHE).then(function () { showTileCache(); }, function () {});
});

var clrArmed = false;
$('clrTrk').addEventListener('click', function () {
  if (!clrArmed) {
    clrArmed = true;
    $('clrTrk').textContent = 'TAP AGAIN TO CLEAR';
    setTimeout(function () { clrArmed = false; $('clrTrk').textContent = 'CLEAR DEVICE TRACK CACHE'; }, 4000);
    return;
  }
  recordedTracks.clearCache();
  clrArmed = false;
  $('clrTrk').textContent = 'CLEAR DEVICE TRACK CACHE';
  $('trkInfo').textContent = 'DEVICE CACHE CLEARED · SERVER RECORDING UNCHANGED';
  render();
});

/* debug tab: one row per configured signal — path (editable), last value, age */
function buildDebugRows() {
  var tb = $('dbgRows');
  tb.innerHTML = '';
  PATH_DEFS.forEach(function (d) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td'); td1.className = 'lblc'; td1.textContent = d.label;
    var td2 = document.createElement('td');
    td2.textContent = pathFor(d.key);
    var td3 = document.createElement('td'); td3.className = 'val'; td3.id = 'dbgV_' + d.key; td3.textContent = '—';
    var td4 = document.createElement('td'); td4.className = 'age'; td4.id = 'dbgA_' + d.key; td4.textContent = '—';
    tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tr.appendChild(td4);
    tb.appendChild(tr);
  });
}

function renderDebug() {
  var t = Date.now();
  $('dbgConn').textContent = S.sockState + ' · ' + skWsUrl() + ' · LAST DELTA ' + fmtAge(S.lastDelta || 0);
  $('dbgGps').textContent = (S.gps
    ? '±' + Math.round(S.gps.acc) + 'm · ' + fmtAge(S.gps.t) + ' ago'
    : (S.gpsErr || 'waiting'))
    + ' · used: ' + (S.posSrc || 'none');
  PATH_DEFS.forEach(function (d) {
    var e = D[d.key];
    $('dbgV_' + d.key).textContent = e ? fmtVal(e.v) : '—';
    $('dbgA_' + d.key).textContent = e ? fmtAge(e.t) : 'never';
  });
  // performance
  var pf = '', mem = performance.memory;
  var addP = function (k, v) { pf += '<tr><td class="lblc">' + k + '</td><td class="val" colspan="3">' + v + '</td></tr>'; };
  var fr = PERF.frames;
  addP('UPTIME', fmtAge(PERF.t0) + ' · page ' + (curPage + 1) + ' of ' + PAGE_N);
  addP('FRAMES', fr.length
    ? Math.round(1000 / (fr.reduce(function (s, x) { return s + x; }, 0) / fr.length)) + ' fps mean · ' +
      pctl(fr, 0.95).toFixed(1) + ' ms p95 · ' + pctl(fr, 1).toFixed(1) + ' ms worst (' + fr.length + ' frames)'
    : 'sampling…');
  addP('JS HEAP', mem ? fmtKB(mem.usedJSHeapSize) + ' of ' + fmtKB(mem.jsHeapSizeLimit) + ' limit'
    : 'not exposed by this browser (Safari)');
  addP('LONG TASKS', typeof PerformanceObserver === 'function' ? PERF.longtasks + ' over 50 ms' : 'not observable here');
  var tk = Object.keys(PERF.timers).sort(function (x, y) { return PERF.timers[y].sum - PERF.timers[x].sum; });
  tk.forEach(function (k) {
    var e = PERF.timers[k];
    addP(k.toUpperCase(), 'mean ' + (e.sum / e.n).toFixed(2) + ' ms · max ' + e.max.toFixed(1) +
      ' ms · last ' + e.last.toFixed(2) + ' ms · n=' + e.n);
  });
  var ls = lsBytes();
  addP('LOCALSTORAGE', fmtKB(ls.total) + ' total — ' +
    ls.rows.slice(0, 5).map(function (r) { return r[0].replace('aw.shared.', '') + ' ' + fmtKB(r[1]); }).join(' · '));
  addP('TRACK', track.length + ' pts');
  addP('DOM', document.getElementsByTagName('*').length + ' nodes · trk ' + el.trkG.children.length +
    ' · ais ' + el.aisG.children.length +
    ' · tiles ' + locLayer.g.querySelectorAll('image').length +
    ' · wms ' + wmsLayer.g.querySelectorAll('image').length +
    ' · res ' + el.resG.children.length);
  addP('STREAM', PERF.dRate.toFixed(1) + ' deltas/s · ' + PERF.vRate.toFixed(1) + ' values/s · ' +
    Object.keys(D).length + ' mapped · ' + Object.keys(OTHER).length + ' unmapped · ' +
    Object.keys(AIS).length + ' AIS');
  addP('RESOURCES', Object.keys(RES.routes).length + ' routes · ' + Object.keys(RES.waypoints).length +
    ' waypoints · course ' + (RES.course && (RES.course.activeRoute || RES.course.nextPoint) ? 'active' : 'none'));
  $('dbgPerf').innerHTML = pf;

  // what the boat has actually taught us about her own upwind angles
  var rows = '';
  for (var b = 0; b < 4; b++) {
    var ta = tackAngle(b === 0 ? 0 : TWS_EDGES[b - 1]);
    var lo = null, hi = null, i;
    for (i = 0; i < TACK_BINS; i++) if (polar.h[b][i]) { if (lo == null) lo = TACK_MIN + i; hi = TACK_MIN + i; }
    rows += '<tr><td class="lblc">' + twsBucketLabel(b) + '</td>' +
      '<td class="val">' + ta.deg + '°' + (ta.learned ? '' : ' <span class="sub">(assumed)</span>') + '</td>' +
      '<td class="age">' + polar.n[b] + (polar.n[b] < TACK_MIN_SAMPLES ? ' / ' + TACK_MIN_SAMPLES : '') + '</td>' +
      '<td class="age">' + (lo == null ? '—' : lo + '–' + hi + '°') + '</td></tr>';
  }
  $('dbgPolar').innerHTML = rows;

  var other = Object.keys(OTHER).sort(function (a, b) { return OTHER[b].t - OTHER[a].t; }).slice(0, 14);
  $('dbgOther').textContent = other.length
    ? other.map(function (p) { return p + ' = ' + fmtVal(OTHER[p].v) + ' (' + fmtAge(OTHER[p].t) + ')'; }).join('\n')
    : 'nothing received yet';
}

/* ---------- init ---------- */
(function init() {
  $('boatName').textContent = cfg.boatName;
  var savedPage = LS.get('aw.shared.page', 'chartPage');
  var pageIndex = Array.from(pagesEl.children).findIndex(function (page) { return page.id === savedPage; });
  setPage(pageIndex, true);
  syncChartReadings();
  syncVB();
  pagesEl.classList.remove('drag');
  $('radSlider').value = cfg.radius;
  $('winSlider').value = sliderFromWin(cfg.windowMin);
  buildDebugRows();

  // Leftovers from the retired GPS-push feature's own pairing. Route editing
  // brought pairing back, but its token lives in cfg.token inside aw.shared.cfg —
  // these standalone keys are still dead and worth clearing.
  LS.del('aw.shared.token'); LS.del('aw.shared.accHref'); LS.del('aw.shared.clientId');

  // offline app shell: cache index/app/styles/fonts so the dashboard opens
  // with no internet (or no boat wifi) — data then paints from localStorage.
  // Needs a secure context, so it's active on the https (tailscale) URL and
  // reports a clear reason on insecure or certificate-invalid origins.
  deviceCache.start();

  startGps();
  anchorWatch.refresh(); fetchRecordedTracks();
  restoreChartCatalogue();
  loadChartLayer();
  chartCache = LS.get('aw.shared.cc', null);   // what it was last time, until proven otherwise
  if (chartCache) wmsLayer.conc = 6;
  probeChartCache();
  loadResources().catch(function () {});
  loadCourse();
  showPairState();
  connect();
  getLock();
  wxMaybeRefresh();   // no-op until a position fix exists; the minute timer retries
  render();
  setInterval(tick, 1000);
})();

})();
