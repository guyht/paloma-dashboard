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
var ZOOM_MIN = 0.0002, ZOOM_MAX = 6;
var KN = 1.94384, D2R = Math.PI / 180, R2D = 180 / Math.PI;
var svgNS = 'http://www.w3.org/2000/svg';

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
  theme: 'auto',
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

/* ---------- geo helpers (equirectangular, fine at anchor scales) ---------- */
function toXY(lat, lon, ref) {
  return {
    x: (lon - ref.lon) * 111320 * Math.cos(ref.lat * D2R),
    y: (lat - ref.lat) * 111320
  };
}
function fromXY(mx, my, ref) {
  return {
    lat: ref.lat + my / 111320,
    lon: ref.lon + mx / (111320 * Math.cos(ref.lat * D2R))
  };
}
function distM(aLat, aLon, bLat, bLon) {
  var p = toXY(bLat, bLon, { lat: aLat, lon: aLon });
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
function stSuffix(lvl) { return lvl === 0 ? '' : lvl === 1 ? ' stale' : ' vstale'; }

/* unit conversion at render time (SignalK is SI) */
function windKn() { var v = numOr(dVal('windSpd')); return v == null ? null : v * KN; }
function windDeg() { var v = numOr(dVal('windAng')); return v == null ? null : ((v * R2D) % 360 + 360) % 360; }
function depthM() { var v = numOr(dVal('depth')); return v; }

/* Depth is below keel. Geometry is reported by SignalK; no brochure offsets. */
/* A tenth of a foot means something in 20 ft of water, nothing in 130, and
 * nothing at all once the number has gone negative and the keel is in the mud.
 * The columns are narrow \u2014 measured at 43 px on a 1024-wide screen \u2014 and the
 * extra digit is exactly what overflows them, so it is spent only where it
 * earns its place. */
function dsubTxt(f) {
  if (f == null || f !== f) return '\u2014';
  return f > 0 && f < 100 ? f.toFixed(1) : f.toFixed(0);
}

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
function bankCurrent() { return numOr(dVal('amps')); }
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
  $('anchorMessage').textContent = anchorWatch.message || (snap && snap.notification && snap.notification.message) || '';
  $('tracksStatus').hidden = !recordedTracks.error && !oldTracks;
  $('anchorStatus').hidden = !!known && !stale && S.sockState === 'OPEN' && (!active || !!(snap.position && snap.zone));
  $('anchorMessage').hidden = !$('anchorMessage').textContent || /^watching[ .…]*$/i.test($('anchorMessage').textContent);
  var usable = anchorWatch.usable() && S.sockState === 'OPEN', pending = !!anchorWatch.pending;
  var label = pending ? 'ANCHOR PENDING…' : !known ? 'ANCHOR UNKNOWN' : active ? 'RAISE ANCHOR' : 'DROP ANCHOR';
  ['ancBtn', 'uwAncBtn'].forEach(function (id) { $(id).textContent = label; $(id).disabled = !usable || !active && !boatFix(); $(id).className = 'btn' + (active ? ' off' : ''); });
  $('menuBtn').disabled = !usable || !boatFix();
  var slider = $('radSlider');
  slider.min = Math.min(1, Math.floor(radiusDraft)); slider.max = Math.max(100, Math.ceil(radiusDraft / 100) * 100); slider.step = '1';
  if (document.activeElement !== slider) slider.value = radiusDraft;
  slider.disabled = !usable || active && !circle;
  $('anchorApply').hidden = !active || !circle;
  $('anchorApply').disabled = !usable || !circle || radiusDraft === snap.zone.radius;
  $('radLbl').textContent = active && !circle ? 'WATCH ZONE · ' + (snap.zone ? snap.zone.type.toUpperCase() : 'UNKNOWN')
    : (active ? 'RADIUS DRAFT' : 'NEXT DROP RADIUS') + ' · ' + radiusDraft + ' M';
  $('winLbl').textContent = 'TRACK · ' + fmtWin(cfg.windowMin);
  var warning = snap && snap.notification && /^(warn|alert)$/.test(snap.notification.state);
  el.alarmChip.hidden = !(S.alarm || S.posLost || warning || active && stale);
  el.alarmChip.textContent = S.posLost ? '⚠ BOAT POSITION LOST' : active && stale ? '⚠ ANCHOR STATE STALE'
    : snap && snap.notification ? snap.notification.message : '⚠ ANCHOR ALARM';
  if (!el.alarmChip.hidden && $('anchorMessage').textContent === el.alarmChip.textContent) $('anchorMessage').hidden = true;
  el.alarmBtns.hidden = !(S.alarm || warning);
  el.muteBtn.textContent = cfg.muted ? 'UNMUTE THIS DEVICE' : 'MUTE THIS DEVICE';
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
  var d = toXY(to.lat, to.lon, from);
  return ((Math.atan2(d.x, d.y) * R2D) % 360 + 360) % 360;
}
function fmtDist(m) {
  var nm = m / 1852;
  if (nm >= 0.1) return nm.toFixed(nm < 10 ? 2 : 1) + ' nm';
  return Math.round(m) + ' m';
}

/* ---------- SignalK connection ---------- */
var sock = null, reconnT = null, pathMap = {};

function buildPathMap() {
  pathMap = {};
  PATH_DEFS.forEach(function (d) {
    var p = pathFor(d.key);
    if (!p) return;
    (pathMap[p] = pathMap[p] || []).push(d.key);
  });
}

function skWsUrl() {
  var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  return proto + cfg.skHost + '/signalk/v1/stream?subscribe=none';
}
function skUrl(path) {
  return (location.protocol === 'https:' ? 'https://' : 'http://') + cfg.skHost + path;
}

function connect() {
  if (sock) { try { sock.onclose = null; sock.close(); } catch (e) {} sock = null; }
  clearTimeout(reconnT);
  buildPathMap();
  S.sockState = 'CONNECTING';
  resetNavReads();
  var s;
  try { s = new WebSocket(skWsUrl()); } catch (e) { S.sockState = 'CLOSED'; reconnT = setTimeout(connect, 10000); return; }
  sock = s;
  var streamIdentityKnown = false;
  s.onopen = function () {
    if (sock !== s) return;
    S.sockState = 'OPEN';
    // A new stream has not confirmed any target yet. Don't carry movement from
    // an old connection into the new one (which may be a different receiver).
    AIS = Object.create(null); aisInfo = Object.create(null); aisRev++;
    // Subscribe only to the enabled instrument bindings and core navigation services.
    var subs = Object.keys(pathMap).map(function (p) { return { path: p, period: 1000 }; });

    subs.push({ path: 'navigation.anchor.*', period: 1000 });
    subs.push({ path: 'notifications.navigation.anchor', period: 1000 });
    s.send(JSON.stringify({ context: 'vessels.self', subscribe: subs }));
    // AIS: all vessels' position/course/speed (self is filtered out by context).
    // 'name' is AIS static data, only retransmitted every few minutes, so it is
    // subscribed here AND backfilled from the REST snapshot below.
    s.send(JSON.stringify({ context: 'vessels.*', subscribe: [
      { path: 'navigation.position', period: 5000 },
      { path: 'navigation.courseOverGroundTrue', period: 5000 },
      { path: 'navigation.speedOverGround', period: 5000 },
      { path: 'name', period: 60000 }
    ] }));
    if(selfCtx)refreshPaloma();
    anchorWatch.refresh();
    fetchRecordedTracks();
    aisNames();
    // the pi is back, so ask again whether the chart cache came back with it
    probeChartCache();
    loadChartLayer();
  };
  s.onmessage = function (e) {
    if (sock !== s) return;
    var d; try { d = JSON.parse(e.data); } catch (x) { return; }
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
    S.lastDelta = t;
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
        var keys = pathMap[v.path];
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
              var bw = hourBucket(t);
              if (kn > bw.g) { bw.g = kn; hbDirty = true; }
            }
          } else if (k === 'windAng') {
            var wa = numOr(v.value);   // radians; vector-sum for the hourly mean direction
            if (wa != null) { var ba = hourBucket(t); ba.sx += Math.sin(wa); ba.sy += Math.cos(wa); ba.n++; hbDirty = true; }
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
  };
  s.onerror = function () {};
  s.onclose = function () {
    if (sock !== s) return;
    S.sockState = 'CLOSED';
    resetNavReads();
    scheduleRender(true);
    sock = null; reconnT = setTimeout(connect, 10000);
  };
}

/* Slow-changing values may predate the stream subscription. Never re-date them. */
function refreshPaloma() {
  var server = skUrl(''), identity = selfCtx;
  return wxFetch(skUrl('/signalk/v1/api/vessels/self')).then(function (tree) {
    if (server !== skUrl('') || identity !== selfCtx) return;
    var now = Date.now();
    PATH_DEFS.forEach(function (entry) {
      var path = pathFor(entry.key);
      if (!path) return;
      var node = path.split('.').reduce(function (value, part) { return value && value[part]; }, tree);
      var selected = Paloma.snapshot(entry.key, node, now);
      if (selected && (!D[entry.key] || selected.t >= D[entry.key].t)) D[entry.key] = Object.assign(selected, { received: now });
      else if (!selected && pathFor(entry.key)) delete D[entry.key];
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
setInterval(function () { if (sock && S.sockState === 'OPEN') refreshPaloma(); }, 60000);

/* AIS static data (name, ship type) arrives over the stream only when the
 * target retransmits it — minutes for class A, far longer for class B — so a
 * target picked up mid-passage would sit there labelled with its MMSI. The REST
 * tree already holds everything the server has ever heard, so take a snapshot
 * on connect and periodically after. */
var aisRev = 0;     // bumped whenever a target moves or is named, to gate redraws
var aisInfo = Object.create(null);   // context -> {name, type}; consulted when a target first appears
function aisNames() {
  var stream = sock;
  wxFetch(skUrl('/signalk/v1/api/vessels')).then(function (j) {
    if (stream !== sock) return;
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
 * deadline so the others can still land and the ⟳ button can report. */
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
 * by request order). Fetched on page entry / window change / ⟳, not polled. */
var HIST_WINS = { '24h': 86400000, '3d': 259200000, '7d': 604800000 };
var HIST_KEYS = ['soc', 'epochSoc', 'volt', 'power', 'inverterW', 'itemp', 'hum', 'otemp', 'ohum', 'wtemp', 'solarW', 'loadW', 'engineChargeW', 'charger1W', 'charger2W', 'charger1V', 'charger1A', 'charger2V', 'charger2A'];
var HIST = { win: '24h', series: {}, from: 0, to: 0, loadedAt: 0, busy: false, err: false, rev: 0, analysis: null };
var histInflight = null;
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
  { m: 1852 * 50, nm: 1 }, { m: 1852 * 100, nm: 1 }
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
function chartPpm() {
  // fit the alarm zone into the shorter axis (0.41 of it, as the old fixed
  // 330-of-800 did) whatever shape the panel now is
  var base = clamp(Math.min(comparingCharts ? VB.w * 2 : VB.w, VB.h) * 0.41 / (cfg.radius * 1.15), 1.2, 14);
  // 0.0025 px/m is the pi's coarsest tile level (z8, ~390 m/px here), which
  // puts roughly 300 km across the screen — the old 0.015 floor stopped at 50 km
  return clamp(base * cfg.zoom, 0.0025, 20);
}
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
  cfg.zoom = clamp(cfg.zoom * f, ZOOM_MIN, ZOOM_MAX);
  scheduleRender();
}

/* Project all objects from the existing anchor/GPS reference. Keep the
 * browsed camera fixed geographically while that reference moves with Paloma. */
var view = { mx: 0, my: 0, browse: null, follow: null };
var measure = { on: false, a: null, b: null };
var resourcePreview = null, measureGlyph = '';
function freezeCamera() {
  var a = centerRef();
  if (a) { view.browse = viewCenter(a); view.follow = false; }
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
  if (el.ctrBtn.textContent !== visibleLabel) el.ctrBtn.textContent = visibleLabel;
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
  $('measurePanel').hidden = !measure.on;
  var summary = !measure.a ? 'Tap the starting point.' : !measure.b ? 'Tap the end point.' : measureText(measure.a, measure.b);
  if ($('measureResult').textContent !== summary) $('measureResult').textContent = summary;
  var glyph = '';
  if (a && measure.on && measure.a) {
    var first = toXY(measure.a.lat, measure.a.lon, a), second = measure.b && toXY(measure.b.lat, measure.b.lon, a);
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
function pickMeasurePoint(e) {
  var a = centerRef();
  if (!a) return;
  var m = vbToM(evToVb(e.clientX, e.clientY)), p = fromXY(m.x, m.y, a);
  if (!Number.isFinite(p.lat) || Math.abs(p.lat) > 90 || !Number.isFinite(p.lon)) return;
  if (!measure.a || measure.b) { measure.a = p; measure.b = null; }
  else measure.b = p;
  scheduleRender(true);
}
function finishMeasure() {
  if (controlsMode === 'dashboard' && measureOrigin === 'chartMeasureBtn') {
    showChartSurface('tools');
    $('chartMeasureBtn').focus({ preventScroll:true });
  } else {
    closeChartSurface(false);
    var button = controlsMode === 'phone' ? quickToolsBtn : measureOrigin === 'measureBtn' ? $('rteBtn') : $('chartMeasureBtn');
    (button.getClientRects().length ? button : quickToolsBtn).focus({ preventScroll:true });
  }
}
function viewCenter(a) { return (view.mx || view.my) ? fromXY(view.mx, view.my, a) : a; }

/* ---------- chart tiles: one engine, two sources ----------
 * The CHS ENC WMS (the chart proper) and the pi's own MBTiles store (the
 * offline fallback drawn underneath it) are both fetched as 256 px tiles on the
 * standard Web Mercator XYZ grid and drawn by the same code below.
 *
 * The WMS used to be fetched as ONE 1200 px image per zoom level, centred on
 * the boat. That is why the chart lagged the way it did, and every part of this
 * rewrite is aimed at one of those reasons — they are the same things
 * OpenLayers does, which is what Freeboard gets for free by being built on it:
 *
 *  - A FIXED GRID. Every request is now one of a fixed set of tile bboxes, so a
 *    tile fetched once is the same URL forever and something can cache it. The
 *    old bbox was "1.5 viewports around wherever the boat is", i.e. a brand new
 *    URL every time the view moved a few hundred metres — uncacheable by
 *    construction. (The server refuses to let the browser cache anyway; see the
 *    service worker, which is where the caching now happens.)
 *  - INTERIM TILES. A tile that has not arrived is never a hole: the levels
 *    below it stay on screen underneath, scaled up, until the sharp one lands.
 *    Zooming shows a soft chart at once and it sharpens in place. The old layer
 *    showed exactly one level and hid the rest, so a level that was still
 *    loading was a blank chart.
 *  - LOADING WHILE MOVING. Requests go out during the pan or pinch instead of
 *    waiting for it to end, prioritised by distance from the middle of the
 *    screen, a few at a time; anything still queued when the view moves on is
 *    dropped rather than fetched into a view nobody is looking at any more.
 *  - PROGRESSIVE PAINT. Sixteen small tiles appear as they arrive. Measured
 *    against the DFO server: a 256 px tile is ~0.4 s, the old 1200 px sheet
 *    ~1.2 s, and nothing at all was drawn until that 1.2 s was up.
 *
 * Tiles are Web Mercator, the map is equirectangular about centerRef(). Because
 * toXY() is linear in lat and lon, a tile's lat/lon-aligned bounds project to an
 * exactly axis-aligned rectangle — each tile is placed from its own corners, so
 * there is no cumulative projection error however far out you zoom. Panning
 * moves #panG, not the tiles, so a pan costs no per-tile work at all: placement
 * only depends on centerRef() and the scale.
 */
var TILE_MARGIN = 0.12;   // fetch this far beyond the viewport, so a pan has cover
var TILE_UNDER = 2;       // levels below the target kept loaded as the fill layer
var TILE_QMS = 140;       // how often the wanted-tile queue is rebuilt while moving

/* --- Web Mercator XYZ grid --- */
var MERC_C = 20037508.342789244;
function idealTileZ(lat, ppm) {
  return Math.log(156543.03392 * Math.cos(lat * D2R) * ppm) / Math.LN2;
}
function lon2tx(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
function lat2ty(lat, z) {
  var s = Math.sin(clamp(lat, -85.05, 85.05) * D2R);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * Math.pow(2, z);
}
function tx2lon(x, z) { return x / Math.pow(2, z) * 360 - 180; }
function ty2lat(y, z) { return R2D * Math.atan(Math.sinh(Math.PI * (1 - 2 * y / Math.pow(2, z)))); }
// the tile's own bbox in EPSG:3857, which is what the WMS is asked for
function tile3857(z, x, y) {
  var s = 2 * MERC_C / Math.pow(2, z);
  return [(x * s - MERC_C), (MERC_C - (y + 1) * s), ((x + 1) * s - MERC_C), (MERC_C - y * s)];
}

/* --- a tile layer --- */
function mkTileLayer(o) {
  return {
    g: o.g, cls: o.cls, url: o.url, cors: !!o.cors,
    min: o.min, max: o.max, conc: o.conc, maxTiles: o.maxTiles,
    bounds: o.bounds || null, ready: !!o.ready,
    cache: {}, order: [], groups: {}, queue: [], inflight: 0,
    qAt: 0, qz: null, posKey: null
  };
}
function tileGroup(L, z) {
  var g = L.groups[z];
  if (!g) {
    g = L.groups[z] = document.createElementNS(svgNS, 'g');
    g.setAttribute('data-z', z);
    // more detailed levels draw on top, so a half-loaded fine level reveals the
    // coarse one underneath rather than a hole
    var after = null, k;
    for (k in L.groups) if (+k > z && (!after || +k < +after.getAttribute('data-z'))) after = L.groups[k];
    L.g.insertBefore(g, after);
  }
  return g;
}
function tileInBounds(L, z, x, y) {
  var b = L.bounds;
  if (!b) return true;
  return !(tx2lon(x + 1, z) < b[0] || tx2lon(x, z) > b[2] ||
           ty2lat(y + 1, z) > b[3] || ty2lat(y, z) < b[1]);
}
function tileZFor(L, a, ppm) {
  return Math.round(clamp(idealTileZ(a.lat, ppm), L.min, L.max));
}
/* The tile index range under the viewport, with an optional margin so a pan has
 * cover ready before it needs it. */
function tileRange(a, ppm, z, margin) {
  var hx = VB.cx / ppm * (1 + margin), hy = VB.cy / ppm * (1 + margin);
  var sw = fromXY(view.mx - hx, view.my - hy, a);
  var ne = fromXY(view.mx + hx, view.my + hy, a);
  var n = Math.pow(2, z);
  return {
    x0: clamp(Math.floor(lon2tx(sw.lon, z)), 0, n - 1),
    x1: clamp(Math.floor(lon2tx(ne.lon, z)), 0, n - 1),
    y0: clamp(Math.floor(lat2ty(ne.lat, z)), 0, n - 1),
    y1: clamp(Math.floor(lat2ty(sw.lat, z)), 0, n - 1)
  };
}

/* Note what the view wants at one level: create the cache entries and queue the
 * ones with no image yet. Queue order is by distance from the middle of the
 * screen, so the tile you are actually looking at arrives first; prio biases a
 * whole level ahead of another. */
function wantLevel(L, a, ppm, z, margin, prio) {
  var r = tileRange(a, ppm, z, margin), t = Date.now();
  var nx = r.x1 - r.x0 + 1, ny = r.y1 - r.y0 + 1;
  if (nx * ny > 200) return;              // absurd view; the level below covers it
  var cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, x, y;
  for (x = r.x0; x <= r.x1; x++) {
    for (y = r.y0; y <= r.y1; y++) {
      if (!tileInBounds(L, z, x, y)) continue;
      var key = z + '/' + x + '/' + y, c = L.cache[key];
      if (!c) {
        c = L.cache[key] = { z: z, x: x, y: y, el: null, loaded: false, bad: false, errT: 0, t: t };
        L.order.push(key);
      }
      c.t = t;
      if (c.loaded || c.el) continue;                       // done, or already asked
      if (c.bad && t - c.errT < 30000) continue;            // a blip: back off, then retry
      L.queue.push({ key: key, d: prio + Math.abs(x - cx) + Math.abs(y - cy) });
    }
  }
}

/* Start queued tiles, nearest the middle first, a few at a time. The cap is
 * what keeps a pinch from firing fifty requests the view has already left
 * behind; the queue is rebuilt from scratch every TILE_QMS, so anything no
 * longer wanted is simply never started. */
function pumpTiles(L) {
  if (!L.queue.length) return;
  L.queue.sort(function (p, q) { return p.d - q.d; });
  while (L.inflight < L.conc && L.queue.length) {
    var c = L.cache[L.queue.shift().key];
    if (c && !c.el && !c.loaded) startTile(L, c);
  }
}
/* Fetching one tile is its own function so the load and error handlers close
 * over this element and this cache entry. Inline in the pump loop they closed
 * over the loop's var instead, which cleared the fade on whichever tile
 * happened to be created last and left the real one invisible. */
function startTile(L, c) {
  var generation = L.generation || 0;
  var img = document.createElementNS(svgNS, 'image');
  img.setAttribute('class', L.cls);
  img.setAttribute('preserveAspectRatio', 'none');
  img.setAttribute('display', 'none');
  // fades up from nothing as it lands (OpenLayers calls this the tile
  // transition); the class's own opacity takes over once the inline one goes
  img.style.opacity = '0';
  // lets the service worker cache a real response instead of an opaque one —
  // the DFO server does send Access-Control-Allow-Origin when asked
  if (L.cors) img.setAttribute('crossorigin', 'anonymous');
  c.el = img;
  L.inflight++;
  img.addEventListener('load', function () {
    if (generation !== (L.generation || 0)) return;
    c.loaded = true; c.bad = false; L.inflight--;
    img.style.opacity = '';
    L.posKey = null;                  // it needs placing before it is shown
    scheduleRender(true); pumpTiles(L);
  });
  img.addEventListener('error', function () {
    if (generation !== (L.generation || 0)) return;
    c.bad = true; c.errT = Date.now(); L.inflight--;
    if (c.el && c.el.parentNode) c.el.parentNode.removeChild(c.el);
    c.el = null;                      // so a retry can ask again
    scheduleRender(true); pumpTiles(L);
  });
  tileGroup(L, c.z).appendChild(img);
  img.setAttribute('href', L.url(c.z, c.x, c.y));
}

function positionTile(L, c, a, ppm) {
  var p1 = toXY(ty2lat(c.y, c.z), tx2lon(c.x, c.z), a);
  var p2 = toXY(ty2lat(c.y + 1, c.z), tx2lon(c.x + 1, c.z), a);
  c.el.setAttribute('x', (VB.cx + p1.x * ppm).toFixed(1));
  c.el.setAttribute('y', (VB.cy - p1.y * ppm).toFixed(1));
  // +0.5 px so neighbouring tiles overlap instead of showing hairline seams
  c.el.setAttribute('width', ((p2.x - p1.x) * ppm + 0.5).toFixed(1));
  c.el.setAttribute('height', ((p1.y - p2.y) * ppm + 0.5).toFixed(1));
}

/* Keep the DOM bounded. Never drop a level that is on screen — those are the
 * tiles filling in for the ones still loading. */
function evictTiles(L, keep) {
  if (L.order.length <= L.maxTiles) return;
  L.order.sort(function (p, q) { return (L.cache[p] ? L.cache[p].t : 0) - (L.cache[q] ? L.cache[q].t : 0); });
  var i = 0;
  while (L.order.length > L.maxTiles && i < L.order.length) {
    var key = L.order[i], c = L.cache[key];
    if (!c || keep[c.z]) { i++; continue; }
    if (c.el && c.el.parentNode) c.el.parentNode.removeChild(c.el);
    delete L.cache[key];
    L.order.splice(i, 1);
  }
}

/* Draw the layer for this view. Pass a = null to stand it down (the layer above
 * is covering this zoom). Returns true when the viewport is fully covered —
 * every tile either loaded or sitting over a loaded coarser one. */
function drawTiles(L, a, ppm) {
  var k;
  if (!L.ready || !a) {
    for (k in L.groups) L.groups[k].setAttribute('display', 'none');
    return false;
  }
  var z = tileZFor(L, a, ppm), zu = Math.max(L.min, z - TILE_UNDER), t = Date.now();

  // rebuild the wanted-tile queue: on a level change at once, otherwise at
  // TILE_QMS, which is often enough to track a pan and rare enough that a
  // 60 Hz pinch does not spend its whole frame budget here
  if (z !== L.qz || t - L.qAt > TILE_QMS) {
    L.qAt = t; L.qz = z; L.queue.length = 0;
    // The coarse fill goes FIRST, ahead of the whole target level. It is a
    // sixteenth of the bytes and it covers the entire screen, so it is what
    // turns a blank chart into a soft one within a single tile's worth of
    // waiting; the sharp level then lands on top of it a piece at a time. Asked
    // for in the other order (as this first did), the fill arrived last and the
    // first thing you saw was the hole it was meant to be covering.
    if (zu !== z) wantLevel(L, a, ppm, zu, 0, -1000);
    wantLevel(L, a, ppm, z, TILE_MARGIN, 0);
    pumpTiles(L);
  }

  // The target level is always up. The levels around it — the coarse fill
  // under it, and one finer level which while zooming out is already loaded and
  // sharper than what is replacing it — stay up only while the target still has
  // holes to back. Once it is complete they are just draw work behind an opaque
  // chart, so they go.
  var tgtDone = levelComplete(L, a, ppm, z);
  var keep = {};
  for (k in L.groups) {
    var zz = +k, on = zz === z || (!tgtDone && zz >= zu && zz <= z + 1);
    if (on) keep[zz] = 1;
    L.groups[k].setAttribute('display', on ? 'inline' : 'none');
  }

  // Placement only changes when the reference point or the scale does — a pan
  // is the #panG transform, so it costs nothing here.
  var pk = a.lat.toFixed(6) + '/' + a.lon.toFixed(6) + '/' + ppm.toFixed(4) + '/' + VB.cx + '/' + VB.cy;
  if (pk !== L.posKey) {
    L.posKey = pk;
    for (k in L.cache) {
      var c = L.cache[k];
      if (!keep[c.z] || !c.el || !c.loaded) continue;
      positionTile(L, c, a, ppm);
      c.el.removeAttribute('display');
    }
  }
  evictTiles(L, keep);
  // Covered means "nothing missing to look at": either the level itself is
  // complete, or the coarse fill under it is, which is what makes an incomplete
  // zoom look soft rather than broken.
  return tgtDone || levelComplete(L, a, ppm, zu);
}

/* Is one level fully loaded across the viewport? (No margin: what is on screen
 * is what matters.) */
function levelComplete(L, a, ppm, z) {
  var r = tileRange(a, ppm, z, 0), x, y, seen = false;
  if ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) > 200) return false;
  for (x = r.x0; x <= r.x1; x++) {
    for (y = r.y0; y <= r.y1; y++) {
      if (!tileInBounds(L, z, x, y)) return false;
      seen = true;
      var c = L.cache[z + '/' + x + '/' + y];
      if (!c || !c.loaded) return false;
    }
  }
  return seen;
}

/* --- the two layers ---
 * The WMS is the chart at every zoom: it renders sharply from a whole coast
 * down to a boat length, where the pi's tiles stop at z15 and only upscale. The
 * local tiles are the fallback underneath — they are the whole chart with no
 * internet, and they cover the WMS while it is still filling in.
 *
 * Four in flight to the WMS: the DFO server is HTTP/1.1, so the browser will
 * not run more than six to that host anyway, and leaving room for the rest of
 * the app is worth more than the last two slots. The pi is on the boat's own
 * network and answers in milliseconds, so it gets six. */
/* z19 is ~0.2 m per pixel at this latitude, which is already finer than any ENC
 * has data for, so the grid stops there and the deepest zooms upscale it — the
 * same thing the local tiles do past z15. It matters because the anchor view is
 * a big blow-up: uncapped, sitting at a 35 m alarm radius asked for z20 and
 * forty-odd tiles of a chart that has no more detail to give. Even upscaled,
 * this is sharper than the old single sheet was at the same zoom. */
var wmsLayer = mkTileLayer({
  g: $('wmsG'), cls: 'wms', cors: true, ready: true,
  min: 4, max: 19, conc: 4, maxTiles: 420,
  url: function (z, x, y) {
    // Through the pi's cache when it is there, straight to CHS when it is not.
    // Tiles are keyed by z/x/y in this layer's own cache rather than by URL, so
    // switching between the two mid-session costs nothing. The ?g= is the
    // plugin's cache generation: the tiles it serves are marked permanently
    // cacheable, and bumping that number is what makes every browser aboard
    // fetch them again after CHS reissues the charts.
    if (chartCache) return skUrl(CACHE_TILES + z + '/' + x + '/' + y + '?g=' + chartCache.generation);
    return WMS_BASE + '?service=WMS&version=1.3.0&request=GetMap&layers=' + WMS_LAYERS +
      '&styles=&crs=EPSG:3857&bbox=' + tile3857(z, x, y).map(function (v) { return v.toFixed(3); }).join(',') +
      '&width=256&height=256&format=image/png&transparent=true';
  }
});
var locLayer = mkTileLayer({
  g: $('tileG'), cls: 'tile', min: 0, max: 15, conc: 6, maxTiles: 260,
  url: function (z, x, y) {
    return PalomaChartSources.tileURL(locLayer.source, z, x, y);
  }
});

var comparingCharts = false;
var comparisonLayer = mkTileLayer({
  g: $('comparisonTiles'), cls: 'tile', min: 0, max: 15, conc: 4, maxTiles: 200,
  url: function (z, x, y) { return PalomaChartSources.tileURL(comparisonLayer.source, z, x, y); }
});
function setComparison(enabled) {
  comparingCharts = enabled;
  $('primaryPane').setAttribute('width', enabled ? '50%' : '100%');
  $('comparisonPane').setAttribute('display', enabled ? 'inline' : 'none');
  $('compareCharts').setAttribute('aria-pressed', String(enabled));
  $('comparisonLabels').hidden = !enabled;
  if (!enabled) {
    resetTileLayer(comparisonLayer);
    comparisonLayer.source = null;
  }
  scheduleRender();
}
$('compareCharts').addEventListener('click', function () {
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
  L.g.replaceChildren();
  L.cache = {}; L.order = []; L.groups = {}; L.queue = []; L.inflight = 0;
  L.qAt = 0; L.qz = null; L.posKey = null;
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
    mapCharts.signature = signature;
    resetTileLayer(locLayer); resetTileLayer(wmsLayer);
    locLayer.source = chart; locLayer.ready = !!(chart && chart.available);
    if (locLayer.ready) {
      locLayer.min = chart.minzoom; locLayer.max = chart.maxzoom; locLayer.bounds = chart.bounds;
      locLayer.cors = new URL(chart.url).origin !== location.origin;
    }
    wmsLayer.ready = chs;
  }
  refreshChartPicker(); sendChartCacheRules(); scheduleRender();
}
function restoreChartCatalogue() {
  mapCharts.server = skUrl(''); mapCharts.signature = ''; mapCharts.offline = true;
  var saved = LS.get(chartStoreKey(), {}), resources = Object.create(null);
  if (Array.isArray(saved.charts)) saved.charts.forEach(function (c) { if (c && typeof c.id === 'string') resources[c.id] = c; });
  mapCharts.rows = PalomaChartSources.catalogue(resources, mapCharts.server);
  mapCharts.pair=Array.isArray(saved.pair)&&saved.pair.length===2&&saved.pair.every(function(id){return typeof id==='string';})?saved.pair:['navionics-sonar','satellite-esri-world-imagery-online'];
  mapCharts.selected = typeof saved.selected === 'string' ? saved.selected : null;
  if (!mapCharts.selected && mapCharts.rows.length) mapCharts.selected = mapCharts.rows[0].id;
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
    mapCharts.offline = false;
    if (!mapCharts.selected) {
      var first = mapCharts.rows.find(function(c){return c.id===mapCharts.pair[0]&&c.available;}) || mapCharts.rows.find(function (c) { return c.available; });
      mapCharts.selected = first ? first.id : '__chs__';
    }
    saveChartCatalogue(); activateMapChart();
  }).catch(function () {
    if (server !== skUrl('')) return;
    mapCharts.offline = true;
    if (!mapCharts.selected) mapCharts.selected = '__chs__';
    activateMapChart();
  }).then(function () { if (server === skUrl('')) { mapCharts.loading = false; scheduleRender(); } });
}
function renderChartStatus(a, ppm, covered) {
  var chart = selectedMapChart(), status = $('chartSourceStatus'), text;
  var warning = '';
  if (mapCharts.selected === '__chs__') text = 'CHS Canada · ' + (chartCache ? 'Pi cache' : 'direct') + ' + device cache';
  else if (chart && chart.available) text = (chart.serverCached ? 'Pi tiles' : 'Direct source') + (chart.cacheable ? ' + device cache' : ' · session only');
  else {
    text = chart ? chart.reason : mapCharts.loading ? 'Loading SignalK charts…' : 'Selected chart unavailable';
    if (!mapCharts.loading) warning = text;
  }
  if (mapCharts.offline && mapCharts.selected !== '__chs__') text += ' · saved catalogue';
  if (a && locLayer.ready) {
    var center = viewCenter(a), b = locLayer.bounds;
    if (b && (center.lon < b[0] || center.lon > b[2] || center.lat < b[1] || center.lat > b[3])) {
      warning = 'Outside chart coverage';
      text += ' · outside chart coverage';
    } else if (!covered) {
      var range = tileRange(a, ppm, tileZFor(locLayer, a, ppm), 0), failed = Object.keys(locLayer.cache).some(function (key) {
        var c = locLayer.cache[key]; return c.bad && c.x >= range.x0 && c.x <= range.x1 && c.y >= range.y0 && c.y <= range.y1;
      });
      if (failed) warning = 'Chart tiles unavailable';
      text += failed ? ' · tiles unavailable' : ' · loading tiles';
    }
  }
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
  $('compareCharts').disabled = !pairReady;
  if (comparingCharts && (!pairReady || !mapCharts.pair.includes(mapCharts.selected))) setComparison(false);
  if (comparingCharts && comparisonLayer.source !== chart) {
    resetTileLayer(comparisonLayer);
    Object.assign(comparisonLayer, { source: chart, ready: true, min: chart.minzoom, max: chart.maxzoom,
      bounds: chart.bounds, cors: new URL(chart.url).origin !== location.origin });
  }
  if (comparingCharts) {
    $('primarySourceLabel').textContent = selectedMapChart().name;
    $('comparisonSourceLabel').textContent = chart.name;
  }
  var button=$('chartToggle');button.disabled=!chart||!chart.available;button.textContent=!chart||!chart.available?'PAIR UNAVAILABLE':target==='navionics-sonar'?'⇄ SONAR':target==='satellite-esri-world-imagery-online'?'⇄ SATELLITE':'⇄ '+chart.name;
  button.title=chart&&chart.available?'Switch to '+chart.name:chart?chart.reason:'Configured quick chart is absent; choose the pair in Setup';button.setAttribute('aria-label',button.title);
}
$('chartToggle').addEventListener('click',function(){var target=mapCharts.selected===mapCharts.pair[0]?mapCharts.pair[1]:mapCharts.pair[0],chart=mapCharts.rows.find(function(c){return c.id===target;});if(!chart||!chart.available)return;mapCharts.selected=target;saveChartCatalogue();activateMapChart();});
$('chartSource').addEventListener('change', function () {
  mapCharts.selected = $('chartSource').value;
  saveChartCatalogue(); activateMapChart();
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
    // tiles already on screen stay exactly as they are — they are the same
    // pictures, keyed the same way; only the next fetch changes route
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
 'modeBtn','gaugeBtn','gaugesCol','markG','llG','ringG','predG',
 'ctlAnchor','ctlUnderway','resG','ctlEdit','edName','edInfo','edHint','edDelPt','edSave','uwSog','uwCog','uwTws','uwMarkGrp',
 'uwDtw','uwBrg','uwEta','uwDepth','uwSea','uwClearMark','uwAncBtn',
 'needle','trueNeedle','windSpd','trueWindSpd','dirTxt','trueDirTxt','gustTxt','gustChart','depthTxt','dTrue','dKeel','dBow','wtempTxt','depthChart','socBar','socTxt','socChart','voltTxt',
 'ampsTxt','ampLbl','housePowerTxt','mpptSt','totW','totA','ydayTxt','s1w','s1a','s2w','s2a','s3w','s3a',
 'itempTxt','humBar','humTxt','otempTxt','ohumTxt','goveeStatus',
 'epochSocTxt','bankEpochSocTxt','bankBar','bankSocTxt','bankAmpTxt','bankVoltTxt','bankPowerTxt','bankChip',
 'wmPanel','genPanel','wmSessionTxt','genSessionTxt','wmSessionLabel','genSessionLabel',
 'fuelRemainingTxt','fuelPercentTxt','fuelEstimateNote','fuelLevelBar',
 'wmToggle','wmNote','wmHoursTxt','wmLitresTxt','genStatus','genHoursTxt','genFuelTxt',
 'energySolarW','energyLoadW','energyToday','eodBalance','eodReason','balanceMarker',
 'avgOneDay','avgOneNight','avgOneTotal','avgOneCoverage','avgSevenDay','avgSevenNight','avgSevenTotal','avgSevenCoverage',
 'tidePanel',
 'trSolDay','trSolHr','trBatt','trCabin','trHumidity','histAge','histRefresh','tw24h','tw3d','tw7d'
].forEach(function (k) { el[k] = $(k); });
function render(mapOnly) {
  var _r0 = performance.now();
  var t = Date.now();

  // theme
  var th = cfg.theme, h = S.now.getHours();
  var night = th === 'night' || (th === 'auto' && (h >= 19 || h < 7));
  el.app.classList.toggle('night', night);   // not className: .mapfs also lives here
  el.themeBtn.textContent = '☼ ' + th.toUpperCase();
  el.clock.textContent = pad(S.now.getHours()) + ':' + pad(S.now.getMinutes());

  // status chips
  var live = t - S.lastDelta < 10000;
  el.connChip.textContent = live ? '● SIGNALK LIVE' : (S.sockState === 'CLOSED' ? '✕ SIGNALK OFFLINE' : '◌ CONNECTING');
  el.connChip.className = 'chip' + (live ? ' live' : S.sockState === 'CLOSED' ? ' warn' : '');
  // GPS chip shows the selected source's health; tap it to toggle iPad <-> boat
  var gtxt, gcls = 'chip';
  if (cfg.posSrc === 'sk') {
    if (S.skPos && t - S.skPos.t < FIX_FRESH_MS) { gtxt = '⇄ BOAT GPS'; gcls = 'chip live'; }
    else if (S.skPos) { gtxt = '⇄ BOAT GPS STALE'; gcls = 'chip warn'; }
    else { gtxt = '⇄ BOAT GPS …'; gcls = 'chip warn'; }
  }
  else if (S.gps && t - S.gps.t < GPS_FRESH_MS) { gtxt = '⇄ IPAD GPS ±' + Math.round(S.gps.acc) + 'M'; gcls = 'chip live'; }
  else if (S.gps) { gtxt = '⇄ IPAD GPS STALE'; gcls = 'chip warn'; }
  else if (!window.isSecureContext && location.hostname !== 'localhost') { gtxt = '⇄ IPAD GPS: NEEDS HTTPS'; gcls = 'chip warn'; }
  else if (S.gpsErr && S.gpsErr.indexOf('denied') === 0) { gtxt = '⇄ IPAD GPS DENIED'; gcls = 'chip warn'; }
  else if (S.gpsErr) { gtxt = '⇄ IPAD GPS: NO FIX'; gcls = 'chip warn'; }
  else gtxt = '⇄ IPAD GPS …';
  el.gpsChip.textContent = gtxt; el.gpsChip.className = gcls;

  // chart
  syncVB();
  var a = centerRef();
  updateCamera(a);
  var ppm = chartPpm();
  renderNavChrome(a, ppm);
  renderRings(ppm);
  // The WMS on top, the pi's own tiles underneath as the fallback — stood down
  // whenever the WMS is covering the view, which with the interim levels it
  // nearly always is once anything has loaded at all.
  var loadingFirstTrack=!recordedTracks.loadedAt&&!recordedTracks.error;
  locLayer.conc=loadingFirstTrack?2:6;wmsLayer.conc=loadingFirstTrack?2:chartCache?6:4;
  drawTiles(wmsLayer, mapCharts.selected === '__chs__' ? a : null, ppm);
  var covered = drawTiles(locLayer, mapCharts.selected === '__chs__' ? null : a, ppm);
  renderChartStatus(a, ppm, covered);
  el.panG.setAttribute('transform', 'translate(' + (-view.mx * ppm).toFixed(1) + ' ' + (view.my * ppm).toFixed(1) + ')');
  if (comparingCharts) {
    var comparisonCovered = drawTiles(comparisonLayer, a, ppm);
    var sourceLabel = comparisonLayer.source.name + (comparisonCovered ? '' : ' · incomplete coverage');
    if ($('comparisonSourceLabel').textContent !== sourceLabel) $('comparisonSourceLabel').textContent = sourceLabel;
    $('comparisonPan').setAttribute('transform', el.panG.getAttribute('transform'));
  }
  var PX = function (xy) { return (VB.cx + xy.x * ppm).toFixed(1) + ',' + (VB.cy - xy.y * ppm).toFixed(1); };

  renderWatchZone(ppm);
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
  if(!mapOnly)observeAnchorInputs();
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
  // anchor is what turns it off, not looking at a different panel.
  el.modeBtn.textContent = underway ? '⛵ UNDERWAY' : '⚓ ANCHOR';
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
  if (cfg.gaugesOpen) timed('gaugeCards', function () { renderGaugeCards(t); });

  timed('tideGauge', renderTideGauge);
  timed('bank', function () { renderBank(t); });
  timed('trends', function () { renderTrends(t); });

  if (!$('scrim').hidden && dbgOn) renderDebug();
  perfMark('render:full', performance.now() - _r0);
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
  el.windSpd.textContent = wkn == null ? '—' : wkn.toFixed(1);
  el.trueWindSpd.textContent = tws == null ? '—' : (tws * KN).toFixed(1);
  el.gustTxt.textContent = S.gust == null ? '—' : S.gust.toFixed(1);
  if (wdg == null) el.needle.setAttribute('display', 'none');
  else { el.needle.removeAttribute('display'); el.needle.setAttribute('transform', 'rotate(' + wdg.toFixed(0) + ' 100 100)'); }
  if (twd == null) el.trueNeedle.setAttribute('display', 'none');
  else { el.trueNeedle.removeAttribute('display'); el.trueNeedle.setAttribute('transform', 'rotate(' + twd.toFixed(0) + ' 100 100)'); }
  var cards = ['N', 'E', 'S', 'W'];
  el.dirTxt.textContent = wdg == null ? '—' : cards[Math.round(wdg / 90) % 4] + ' ' + ('00' + Math.round(wdg)).slice(-3) + '°';
  el.trueDirTxt.textContent = twd == null ? '—' : cards[Math.round(twd / 90) % 4] + ' ' + ('00' + Math.round(twd)).slice(-3) + '°';
  stCls(el.windSpd, staleLevel('windSpd'));
  stCls(el.dirTxt, Math.max(staleLevel('windAng'), staleLevel('hdg')));
  stCls(el.needle, Math.max(staleLevel('windAng'), staleLevel('hdg')));
  stCls(el.trueWindSpd, staleLevel('trueWind'));
  stCls(el.trueDirTxt, staleLevel('trueWindDirection'));
  stCls(el.trueNeedle, staleLevel('trueWindDirection'));

  // depth
  var dft = depthM(), wtc = tempC('wtemp'), dd = depthsM(), dlvl = staleLevel('depth');
  el.depthTxt.textContent = dft == null ? '—' : dft.toFixed(1);
  el.wtempTxt.textContent = wtc == null ? '—' : wtc.toFixed(1);
  el.dTrue.textContent = dsubTxt(dd && dd.wl);
  el.dKeel.textContent = dsubTxt(dd && dd.keel);
  el.dBow.textContent = dsubTxt(dd && dd.bow);
  // Under the keel is the only one of the three that can be bad news, so it is
  // allowed to say so: amber inside 1 m, red once the arithmetic says aground.
  el.dKeel.classList.toggle('drw', dd != null && dd.keel > 0 && dd.keel < 1);
  el.dKeel.classList.toggle('bad', dd != null && dd.keel <= 0);
  stCls(el.depthTxt, dlvl);
  stCls(el.dTrue, dlvl); stCls(el.dKeel, dlvl); stCls(el.dBow, dlvl);
  stCls(el.wtempTxt, staleLevel('wtemp'));

  // The primary SOC and electrical bank can have independent sources.
  var soc = bankSoc(), volt = numOr(dVal('volt')), amps = numOr(dVal('amps'));
  el.socBar.style.height = soc == null ? '0%' : (soc * 100).toFixed(0) + '%';
  el.socBar.className = 'vbarfill' + (soc == null ? '' : soc < .2 ? ' red' : soc < .4 ? ' amb' : '');
  el.socTxt.textContent = soc == null ? '—' : Math.round(soc * 100) + '%';
  var epochSoc = Paloma.epochSoc(D, Date.now());
  el.epochSocTxt.textContent = epochSoc == null ? '—' : (epochSoc * 100).toFixed(1) + '%';
  stCls(el.epochSocTxt, staleLevel('epochSoc'));
  el.voltTxt.textContent = volt == null ? '—' : volt.toFixed(2);
  stCls(el.socTxt, staleLevel('soc')); stCls(el.voltTxt, staleLevel('volt'));
  el.ampsTxt.textContent = amps == null ? '—' : (amps >= 0 ? '+' : '') + amps.toFixed(1);
  el.ampsTxt.className = 'midnum ' + (amps == null ? '' : amps >= 0 ? 'chg' : 'drw') + stSuffix(staleLevel('amps'));
  el.ampLbl.textContent = amps == null ? '' : amps >= 0 ? 'CHARGING' : 'DRAWING';
  var power = numOr(dVal('power'));
  el.housePowerTxt.textContent = power == null ? '—' : (power >= 0 ? '+' : '') + Math.round(power) + ' W';
  stCls(el.housePowerTxt, staleLevel('power'));

  // Use the Venus system total; never silently total an incomplete controller set.
  var total = numOr(dVal('solarW')), totalA = numOr(dVal('solarA'));
  el.totW.textContent = total == null ? '—' : Math.round(total);
  el.totA.textContent = totalA == null ? '' : ' (' + totalA.toFixed(1) + ' A)';
  stCls(el.totW, staleLevel('solarW')); stCls(el.totA, staleLevel('solarA'));
  var yields = [], states = [];
  Paloma.solar.forEach(function (controller, i) {
    var n = i + 1, key = 's' + n, watts = numOr(dVal(key)), amps = numOr(dVal(key + 'a'));
    el[key + 'w'].textContent = watts == null ? '—' : Math.round(watts);
    el[key + 'a'].textContent = amps == null ? '' : ' (' + amps.toFixed(1) + 'A)';
    stCls(el[key + 'w'], staleLevel(key)); stCls(el[key + 'a'], staleLevel(key + 'a'));
    yields.push(isStale('y' + n) ? null : yieldWh('y' + n));
    var state = dVal(key + 'st');
    if (state && !isStale(key + 'st')) states.push(controller.label + ' ' + state);
  });
  var yt = Paloma.sumComplete(yields);
  el.ydayTxt.textContent = yt == null ? '—' : yt >= 1000 ? (yt / 1000).toFixed(2) + ' kWh' : Math.round(yt) + ' Wh';
  el.mpptSt.textContent = states.join(' · ');

  // cabin
  var itc = tempC('itemp'), hum = ratio01('hum');
  el.itempTxt.textContent = itc == null ? '—' : itc.toFixed(1);
  el.humTxt.textContent = hum == null ? '—' : Math.round(hum * 100);
  el.humBar.style.width = hum == null ? '0%' : clamp(hum * 100, 0, 100).toFixed(0) + '%';
  stCls(el.itempTxt, staleLevel('itemp'));
  stCls(el.humTxt, staleLevel('hum'));
  var outside = tempC('otemp'), outsideHum = ratio01('ohum');
  el.otempTxt.textContent = outside == null ? '—' : outside.toFixed(1);
  el.ohumTxt.textContent = outsideHum == null ? '—' : Math.round(outsideHum * 100);
  stCls(el.otempTxt, staleLevel('otemp')); stCls(el.ohumTxt, staleLevel('ohum'));
  el.goveeStatus.textContent = !D.itemp && !D.otemp ? 'Sensors not reporting' : isStale('itemp') || isStale('otemp') ? 'Some readings stale' : 'Sensors live';


  // These three are hourly aggregates rebuilt as SVG strings; at 1 Hz that was
  // most of the gauge-card cost, all of it thrown away by the string diff.
  var nowMs = Date.now();
  if (nowMs - hourChartsAt > 15000) {
    hourChartsAt = nowMs;
    renderGustChart();
    renderDepthChart();
    renderSocChart();
  }
}
var hourChartsAt = 0;

/* ---------- laylines ----------
 * Wind FROM twd, so close-hauled headings are twd +/- theta. With my TWA sign
 * (+ = wind on starboard), heading twd+theta gives twa = -theta, i.e. PORT
 * tack; twd-theta is STARBOARD. The mark's laylines are those same two
 * directions drawn back downwind from the mark: cross one and you can lay the
 * mark on that tack. The tack point is where the course you are actually
 * sailing meets the other one.
 */
/* ---------- routes + waypoints overlay ---------- */
var resHtml = null;
// Reserve nameplates for the preview and the active course before considering
// passive names. Positions and collision bounds are both in panG coordinates.
function resourceLabels(labels, ppm) {
  var occupied = [], out = '';
  var left = view.mx * ppm, top = -view.my * ppm;
  var railBounds;
  if (labels.length && controlsMode === 'rail') {
    // Convert the rail from viewport pixels to the same chart space as the names.
    railBounds = { right: left + rail.offsetLeft + rail.offsetWidth + 5,
      top: top + rail.offsetTop, bottom: top + rail.offsetTop + rail.offsetHeight };
  }
  labels.sort(function (a, b) { return b.priority - a.priority; });
  labels.forEach(function (label) {
    var width = Math.min(VB.w - 16, label.name.length * 7.5 + 4);
    var x = clamp(label.point.x + 10, left + 6, left + VB.w - width - 6);
    var offsets = label.priority ? [-9, 21, -28] : [-9];
    for (var i = 0; i < offsets.length; i++) {
      var y = clamp(label.point.y + offsets[i], top + 16, top + VB.h - 5);
      var labelX = x;
      if (railBounds && y - 13 < railBounds.bottom && y + 4 > railBounds.top) {
        labelX = Math.max(labelX, railBounds.right + 2);
      }
      var box = { left: labelX - 2, right: labelX + width, top: y - 13, bottom: y + 4 };
      if (occupied.some(function (other) {
        return box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top;
      })) continue;
      occupied.push(box);
      out += '<text class="restxt' + (label.priority ? ' on' : '') + '" x="' + labelX.toFixed(1) +
        '" y="' + y.toFixed(1) + '">' + escXml(label.name) + '</text>';
      break;
    }
  });
  return out;
}
function renderResources(a, ppm) {
  var out = '';
  if (!a) { if (out !== resHtml) { resHtml = out; el.resG.innerHTML = out; } return; }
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
  for (k in RES.routes) {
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

  out += highlighted;
  for (k in RES.waypoints) {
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
  if (np && pp) {
    var a1 = PX(pp), b1 = PX(np);
    out += '<polyline class="rte on active-leg" points="' +
      a1.x.toFixed(1) + ',' + a1.y.toFixed(1) + ' ' + b1.x.toFixed(1) + ',' + b1.y.toFixed(1) + '"/>';
  }

  out += resourceLabels(labels, ppm);

  // whatever is being edited, drawn live
  if (ED.on) {
    var es = ED.pts.map(PX);
    if (es.length > 1) {
      out += '<polyline class="edln" points="' +
        es.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ') + '"/>';
    }
    for (i = 0; i < es.length; i++) {
      out += '<circle class="edpt" cx="' + es[i].x.toFixed(1) + '" cy="' + es[i].y.toFixed(1) +
        '" r="' + (i === ED.sel ? 9 : 6) + '"/>' +
        '<text class="legtxt" x="' + (es[i].x + 10).toFixed(1) + '" y="' + (es[i].y - 8).toFixed(1) + '">' + (i + 1) + '</text>';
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
 * Points are held locally while editing and written back as one resource on
 * save, so a half-built route never lands on the plotter. */
var ED = { on: false, id: null, name: 'Route', pts: [], sel: -1 };
function routeEditorActive() { return ED.on && !chartSurface; }
function edStart(id) {
  if (ED.on) return;
  var r = id ? RES.routes[id] : null;
  ED.on = true; ED.id = id || null;
  ED.name = r ? (r.name || 'Route') : 'Route ' + (Object.keys(RES.routes).length + 1);
  ED.pts = r ? featPts(r) : [];
  ED.sel = -1;
  closeRoutes();
  renderEditUI();
  render();
}
function edStop() { ED.on = false; ED.id = null; ED.pts = []; ED.sel = -1; renderEditUI(); render(); }
function edAdd(lat, lon) {
  // insert after the selected point, so a route can be extended in the middle
  var at = ED.sel >= 0 ? ED.sel + 1 : ED.pts.length;
  ED.pts.splice(at, 0, { lat: lat, lon: lon });
  ED.sel = at;
  renderEditUI(); render();
}
/* Nearest editable point to a viewBox coordinate, within grab range. */
function edHit(v, a, ppm) {
  if (!ED.on || !a) return -1;
  var best = -1, bd = 22 * 22;
  for (var i = 0; i < ED.pts.length; i++) {
    var q = toXY(ED.pts[i].lat, ED.pts[i].lon, a);
    var dx = (VB.cx + q.x * ppm) - view.mx * ppm - v.x;
    var dy = (VB.cy - q.y * ppm) + view.my * ppm - v.y;
    var d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = i; }
  }
  return best;
}
function renderEditUI() {
  el.ctlEdit.hidden = !routeEditorActive();
  if (!ED.on) return;
  el.edName.textContent = ED.name;
  el.edInfo.textContent = ED.pts.length + (ED.pts.length > 1 ? ' · ' + fmtDist(routeLength(ED.pts)) : '');
  el.edDelPt.hidden = ED.sel < 0;
  el.edSave.disabled = ED.pts.length < 2 || !cfg.token;
  el.edHint.textContent = !cfg.token ? 'Not paired — editing works but SAVE needs write access (SETUP → PAIR WITH SIGNALK).'
    : ED.pts.length < 2 ? 'Long-press the chart to add points. A route needs at least two.'
    : 'Long-press to add, tap a point to select, drag to move.';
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
    cfg.zoom = clamp(cfg.zoom * px / chartPpm(), ZOOM_MIN, ZOOM_MAX);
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
        '<button class="tbtn" data-act="preview">Show on chart</button>' +
        (cfg.token ? '<button class="tbtn" data-act="go">' + (k === activeRouteId ? 'Restart course' : 'Activate route') + '</button>' : '') +
        (tools ? '<button class="tbtn" data-act="rev">Reverse course</button>' +
          '<button class="tbtn" data-act="edit"' + (ED.on ? ' disabled' : '') + '>Edit</button><button class="tbtn" data-act="del">Delete</button>' : '') +
        '</span></div>';
  }
  for (k in RES.waypoints) {
    var w = RES.waypoints[k], p = featPts(w)[0];
    if (!p) continue;
    var dd = S.cur ? ' · ' + fmtDist(distM(S.cur.lat, S.cur.lon, p.lat, p.lon)) : '';
    rows += '<div class="rowline resrow" data-kind="waypoints" data-id="' + escXml(k) + '">' +
      '<span class="col" style="min-width:0">' +
        '<span class="mono fs14 fw6' + (k === destId ? ' chg' : '') + '">⬦ ' + escXml(w.name || 'Waypoint') + '</span>' +
        '<span class="lbl">WAYPOINT' + dd + (k === destId ? ' · DESTINATION' : '') + '</span></span>' +
      '<span class="fx ac gap8">' +
        '<button class="tbtn" data-act="preview">Show on chart</button>' +
        (cfg.token ? '<button class="tbtn" data-act="go">Activate waypoint</button>' : '') +
        (tools ? '<button class="tbtn" data-act="del">Delete</button>' : '') + '</span></div>';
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
            '|' + VB.w + '|' + VB.h + '|' + (cfg.ais ? 1 : 0) + '|' + (a && a.lat + ',' + a.lon) +
            '|' + connected + '|' + aisSelection;
  if (sig === aisSig && t - aisAt < 1000) return;
  aisSig = sig; aisAt = t;
  var out = '', hits = [];
  if (cfg.ais && a) {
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
    var taken = {};
    list.forEach(function (it) {
      var status = it.state.status, v = it.v, selected = aisSelection === it.id;
      var angle = status === 'moving' ? Math.round(it.state.cog) % 360 : 0;
      var leader = status === 'moving' ? Math.min(300, it.state.sog * 60 * ppm) : 0;
      var name = v.name || v.label || 'AIS target', label = name;
      var cell = Math.round(it.sx / 138) + ':' + Math.round(it.sy / 30);
      if (taken[cell] && !selected) label = '';
      else taken[cell] = 1;
      if (label.length > 20) label = label.slice(0, 19) + '…';
      var symbol = status === 'moving' ? '<path class="aisT" d="M0 -11 7 8 0 5 -7 8Z"/>'
        : status === 'stationary' ? '<path class="aisT" d="M0 -6 6 0 0 6 -6 0Z"/>'
        : status === 'stale' ? '<path class="aisT" d="M-4 -4 4 4 M4 -4 -4 4"/>'
        : '<path class="aisT" d="M0 -6 6 0 0 6 -6 0Z"/>';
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
  $('aisInspectTitle').textContent = v ? v.name || v.label || 'AIS target' : 'AIS target';
  var statusLabel = { moving:'Moving', stationary:'Stationary', stale:'Stale position', unknown:'Motion unknown' };
  $('aisInspectMeta').textContent = state
    ? (v.type ? v.type + ' · ' : '') + 'Last position ' + aisFormatAge(state.age) + ' · ' + statusLabel[state.status]
    : 'Target no longer available on this stream';
  // Relative distance is from the dashboard's fresh selected boat fix, never
  // the chart centre. Bearing is true north and not invented when coincident.
  var rel = state && state.status !== 'stale' && S.cur && S.posSrc && t - S.lastFixT < GPS_FRESH_MS
    ? PalomaAIS.relative(S.cur.lat, S.cur.lon, v.lat, v.lon) : null;
  $('aisInspectRange').textContent = rel ? fmtDist(rel.metres) : '—';
  $('aisInspectBearing').textContent = rel && rel.bearing != null ? (Math.round(rel.bearing) % 360) + '°' : '—';
  $('aisInspectSpeed').textContent = state && state.sog != null ? (state.sog * PalomaAIS.KN).toFixed(1) + ' kn' : '—';
  $('aisInspectCourse').textContent = state && state.cog != null ? (Math.round(state.cog) % 360) + '°' : '—';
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


/* ---------- hourly trend bar charts (built as SVG strings, set only on change) ---------- */
var gustHtml = null, depthHtml = null, socHtml = null;

function fmtHr12(d) {
  var h = d.getHours();
  return (h % 12 || 12) + (h < 12 ? 'AM' : 'PM');
}
/* size the viewBox to the element's real aspect so text isn't distorted and
 * the chart still fills the card at any width */
function chartVBox(svg, H) {
  var w = svg.clientWidth, h = svg.clientHeight;
  var W = h > 0 && w > 0 ? Math.max(140, Math.round(w * H / h)) : 240;
  var vb = '0 0 ' + W + ' ' + H;
  if (svg.getAttribute('viewBox') !== vb) svg.setAttribute('viewBox', vb);
  return W;
}
function axisLines(L, R, yT, yB) {
  return '<line x1="' + L + '" y1="' + yT + '" x2="' + R + '" y2="' + yT + '" stroke="var(--grid)" stroke-dasharray="3 4"/>' +
         '<line x1="' + L + '" y1="' + yB + '" x2="' + R + '" y2="' + yB + '" stroke="var(--grid)"/>';
}

/* 12 h of max gust bars, mean-direction arrow above each bar, kn + hour axes */
function renderGustChart() {
  var HRS = 12, H = 78, L = 30;
  var W = chartVBox(el.gustChart, H);
  var R = W - 2, slotW = (R - L) / HRS;
  var y0 = 20, y1 = 58, maxH = y1 - y0;
  var h0 = Math.floor(Date.now() / 3600000) - HRS + 1;
  var maxG = 0, i, b;
  for (i = 0; i < HRS; i++) { b = hb[h0 + i]; if (b && b.g > maxG) maxG = b.g; }
  var gMax = Math.max(5, Math.ceil(maxG / 5) * 5);   // scale ceiling snapped to 5 kn
  var out = axisLines(L, R, y0, y1) +
    '<text x="1" y="' + (y0 + 3) + '" class="ctxt">' + gMax + '</text>' +
    '<text x="1" y="' + (y0 + 12) + '" class="ctxt">KN</text>' +
    '<text x="1" y="' + (y1 + 2) + '" class="ctxt">0</text>';
  for (i = 0; i < HRS; i++) {
    var hr = h0 + i, x = L + i * slotW + slotW / 2;
    b = hb[hr];
    var bw = Math.min(12, slotW * 0.62);
    if (b && b.g) {
      var bh = Math.max(2, b.g / gMax * maxH);
      out += '<rect x="' + (x - bw / 2).toFixed(1) + '" y="' + (y1 - bh).toFixed(1) + '" width="' + bw.toFixed(1) +
        '" height="' + bh.toFixed(1) + '" rx="1" fill="var(--am)" opacity="' + (i === HRS - 1 ? '1' : '.6') + '"/>';
    }
    if (b && b.n) {
      var deg = Math.atan2(b.sx, b.sy) * R2D;
      out += '<path d="M0 -5 L3.6 4 L0 2 L-3.6 4 Z" fill="var(--cy)" transform="translate(' +
        x.toFixed(1) + ' 9) rotate(' + deg.toFixed(0) + ')"/>';
    }
    var dt = new Date(hr * 3600000);
    if (dt.getHours() % 3 === 0) {
      out += '<text x="' + Math.min(x, W - 12).toFixed(1) + '" y="74" text-anchor="middle" class="ctxt">' + fmtHr12(dt) + '</text>';
    }
  }
  if (out !== gustHtml) { gustHtml = out; el.gustChart.innerHTML = out; }
}

/* 24 h of mean depth bars, metres + hour axes, scale auto-fitted to the shown range */
function renderDepthChart() {
  var HRS = 24, H = 56, L = 30;
  var W = chartVBox(el.depthChart, H);
  var R = W - 2, slotW = (R - L) / HRS;
  var yT = 4, y1 = 42, maxH = y1 - yT;
  var h0 = Math.floor(Date.now() / 3600000) - HRS + 1;
  var lo = 1e9, hi = -1e9, vals = [], i, b, v;
  for (i = 0; i < HRS; i++) {
    b = hb[h0 + i];
    v = b && b.dn ? b.ds / b.dn : null;
    vals.push(v);
    if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  var out = '';
  if (hi >= lo) {
    var span = Math.max(2, hi - lo);            // >= 2 m span so flat water doesn't look wild
    var b0 = Math.floor(lo - span * .25);       // whole-m baseline below the minimum
    var top = Math.max(Math.ceil(hi), b0 + 2);  // whole-m ceiling
    out = axisLines(L, R, yT, y1) +
      '<text x="1" y="' + (yT + 3) + '" class="ctxt">' + top + '</text>' +
      '<text x="1" y="' + (yT + 12) + '" class="ctxt">M</text>' +
      '<text x="1" y="' + (y1 + 2) + '" class="ctxt">' + b0 + '</text>';
    for (i = 0; i < HRS; i++) {
      var hr = h0 + i, x = L + i * slotW;
      if (vals[i] != null) {
        var bh = clamp((vals[i] - b0) / (top - b0) * maxH, 2, maxH);
        out += '<rect x="' + (x + 1).toFixed(1) + '" y="' + (y1 - bh).toFixed(1) + '" width="' + (slotW - 2).toFixed(1) +
          '" height="' + bh.toFixed(1) + '" rx="1" fill="var(--cy)" opacity="' + (i === HRS - 1 ? '1' : '.6') + '"/>';
      }
      var dt = new Date(hr * 3600000);
      if (dt.getHours() % 6 === 0) {
        out += '<text x="' + Math.min(x + slotW / 2, W - 12).toFixed(1) + '" y="53" text-anchor="middle" class="ctxt">' + fmtHr12(dt) + '</text>';
      }
    }
  }
  if (out !== depthHtml) { depthHtml = out; el.depthChart.innerHTML = out; }
}

/* 24 h of mean battery SOC bars, % + hour axes, scale auto-fitted to the shown range */
function renderSocChart() {
  var HRS = 24, H = 56, L = 30;
  var W = chartVBox(el.socChart, H);
  var R = W - 2, slotW = (R - L) / HRS;
  var yT = 4, y1 = 42, maxH = y1 - yT;
  var h0 = Math.floor(Date.now() / 3600000) - HRS + 1;
  var lo = 1e9, hi = -1e9, vals = [], i, b, v;
  for (i = 0; i < HRS; i++) {
    b = hb[h0 + i];
    v = b && b.ssN ? b.ssS / b.ssN : null;
    if (v != null && v <= 1) v *= 100;   // same 0-1 vs % tolerance as ratio01
    vals.push(v);
    if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  var out = '';
  if (hi >= lo) {
    var span = Math.max(5, hi - lo);                        // >= 5 % span so a steady SOC stays readable
    var b0 = clamp(Math.floor((lo - span * .25) / 5) * 5, 0, 95);   // 5 %-step baseline below the minimum
    var top = clamp(Math.ceil(hi / 5) * 5, b0 + 5, 100);
    out = axisLines(L, R, yT, y1) +
      '<text x="1" y="' + (yT + 3) + '" class="ctxt">' + top + '</text>' +
      '<text x="1" y="' + (yT + 12) + '" class="ctxt">%</text>' +
      '<text x="1" y="' + (y1 + 2) + '" class="ctxt">' + b0 + '</text>';
    for (i = 0; i < HRS; i++) {
      var hr = h0 + i, x = L + i * slotW;
      if (vals[i] != null) {
        var bh = clamp((vals[i] - b0) / (top - b0) * maxH, 2, maxH);
        var fill = vals[i] < 20 ? 'var(--red)' : vals[i] < 40 ? 'var(--am)' : 'var(--cy)';
        out += '<rect x="' + (x + 1).toFixed(1) + '" y="' + (y1 - bh).toFixed(1) + '" width="' + (slotW - 2).toFixed(1) +
          '" height="' + bh.toFixed(1) + '" rx="1" fill="' + fill + '" opacity="' + (i === HRS - 1 ? '1' : '.6') + '"/>';
      }
      var dt = new Date(hr * 3600000);
      if (dt.getHours() % 6 === 0) {
        out += '<text x="' + Math.min(x + slotW / 2, W - 12).toFixed(1) + '" y="53" text-anchor="middle" class="ctxt">' + fmtHr12(dt) + '</text>';
      }
    }
  }
  if (out !== socHtml) { socHtml = out; el.socChart.innerHTML = out; }
}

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
function energyNumber(value) { return value == null || !isFinite(value) ? '—' : value.toFixed(1); }
function renderTrends(t) {
  if (curPage !== PAGE_BATT) return;
  el.histAge.textContent = HIST.busy ? 'LOADING…' : HIST.err ? 'HISTORY OFFLINE' : HIST.loadedAt ? 'UPDATED ' + fmtAge(HIST.loadedAt) : 'NO HISTORY';
  refreshEnergyAnalysis(t);
  var analysis = HIST.analysis, forecast = analysis && analysis.forecast;
  var watts = numOr(dVal('solarW')), dc=D.loadW, inv=D.inverterW;
  var load = dc && inv && Math.abs(dc.t-inv.t)<=15000 && t-dc.t<60000 && t-inv.t<60000 ? PalomaEnergy.totalConsumption(dc.v,inv.v) : null;
  el.energySolarW.textContent = watts == null ? '—' : Math.round(watts) + ' W';
  el.energyLoadW.textContent = load == null ? '—' : Math.round(load) + ' W';
  stCls(el.energySolarW, staleLevel('solarW')); stCls(el.energyLoadW, Math.max(staleLevel('loadW'), staleLevel('inverterW')));
  var today = analysis && analysis.today;
  var production = today && (today.productionKWh !== null ? today.productionKWh : today.recordedProductionKWh);
  el.energyToday.textContent = energyNumber(production) + ' kWh solar today' +
    (today && today.productionSource === 'counter' ? ' · controllers' : today && today.productionKWh === null && production !== null ? ' · recorded ' + Math.round(today.productionCoverage * 100) + '%' : '');
  el.eodBalance.textContent = forecast ? (forecast.balanceKWh >= 0 ? '+' : '−') + Math.abs(forecast.balanceKWh).toFixed(1) + ' kWh' : '—';
  el.eodBalance.className = 'energy-balance ' + (forecast ? forecast.balanceKWh >= 0 ? 'chg' : 'drw' : '');
  el.eodReason.textContent = forecast ? 'Solar forecast ' + forecast.productionKWh.toFixed(1) + ' / typical use ' + forecast.baselineKWh.toFixed(1) + ' kWh (' + analysis.averages.seven.days + ' load days) · ' + forecast.sampleDays + ' solar days'
    : HIST.busy ? 'Loading energy history…' : 'Needs complete solar and consumption history (90% coverage).';
  var ratio = forecast && forecast.baselineKWh > 0 ? clamp(forecast.productionKWh / forecast.baselineKWh, 0, 2) : null;
  el.balanceMarker.style.left = ratio == null ? '50%' : (ratio * 50) + '%';
  el.balanceMarker.hidden = ratio == null;
  [['one', 'avgOne'], ['seven', 'avgSeven']].forEach(function (pair) {
    var average = analysis && analysis.averages[pair[0]], prefix = pair[1];
    el[prefix + 'Day'].textContent = energyNumber(average && average.dayKWh);
    el[prefix + 'Night'].textContent = energyNumber(average && average.nightKWh);
    el[prefix + 'Total'].textContent = energyNumber(average && average.totalKWh);
    var incomplete = average && average.complete === false;
    ['Day','Night','Total'].forEach(function (period) {
      el[prefix + period].title = incomplete ? 'Recorded subtotal; gaps are excluded. ' + Math.round(average[period === 'Day' ? 'dayCoverage' : period === 'Night' ? 'nightCoverage' : 'coverage'] * 100) + '% coverage' : '';
    });
    el[prefix + 'Coverage'].textContent = incomplete ? 'Previous day recorded · ' + Math.round(average.coverage * 100) + '% coverage'
      : average ? average.days + (average.days === 1 ? ' eligible day' : ' eligible days') : 'No eligible history';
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
  var soc = bankSoc(), power = numOr(dVal('power')), volts = numOr(dVal('volt')), amps = bankCurrent();
  el.bankBar.style.height = soc == null ? '0%' : (soc * 100).toFixed(0) + '%';
  el.bankSocTxt.textContent = soc == null ? '—' : (soc * 100).toFixed(1) + '%';
  el.bankBar.className = 'vbarfill' + (soc == null ? '' : soc < .2 ? ' red' : soc < .4 ? ' amb' : '');
  el.bankSocTxt.className = 'dnum ' + (soc == null ? '' : soc < .2 ? 'bad' : soc < .4 ? 'warn' : 'ok');
  el.bankAmpTxt.textContent = amps == null ? '—' : (amps >= 0 ? '+' : '') + amps.toFixed(1) + ' A';
  el.bankVoltTxt.textContent = volts == null ? '—' : volts.toFixed(2) + ' V';
  el.bankPowerTxt.textContent = power == null ? '—' : (power >= 0 ? '+' : '') + Math.round(power) + ' W';
  [['soc','bankSocTxt'],['amps','bankAmpTxt'],['volt','bankVoltTxt'],['power','bankPowerTxt']].forEach(function (pair) {
    stCls(el[pair[1]], staleLevel(pair[0]));
  });
  el.bankChip.textContent = soc == null ? 'SHUNT UNAVAILABLE' : 'PRIMARY SOC';
  var epochSoc = Paloma.epochSoc(D, t);
  el.bankEpochSocTxt.textContent = epochSoc == null ? '—' : (epochSoc * 100).toFixed(1) + '%';
  stCls(el.bankEpochSocTxt, staleLevel('epochSoc'));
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
  $('boatIdentity').textContent = name;
  $('boatMmsi').textContent = tree.mmsi || '—';
  function metres(value) { return typeof value === 'number' && isFinite(value) && value >= 0 ? value.toFixed(2) + ' m' : '—'; }
  var draft = dVal('draft'), length = dVal('length');
  $('boatLength').textContent = metres(length && length.overall);
  $('boatBeam').textContent = metres(dVal('beam'));
  $('boatDraft').textContent = metres(draft && (draft.current !== undefined ? draft.current : draft.maximum));
  $('boatBow').textContent = metres(dVal('bowHeight'));
  $('boatChain').textContent = metres(dVal('chainLength'));
  function reported(key) { var n=tree.design&&tree.design[key];return n&&n.value; }
  $('boatAirDraft').textContent=metres(dVal('airHeight'));
  $('boatWaterline').textContent=metres(length&&length.waterline);
  $('boatType').textContent=(reported('aisShipType')||{}).name||'—';
  $('boatCallsign').textContent=typeof tree.communication?.callsignVhf==='string'?tree.communication.callsignVhf:'—';
  $('sketchLength').textContent='LOA '+metres(length&&length.overall);
  $('sketchBeam').textContent=metres(dVal('beam'));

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
  btn.textContent = '⟳ …';
  var finish = function (ok) {
    btn.classList.remove('spin');
    btn.disabled = false;
    delete btn.dataset.busy;
    btn.textContent = ok ? '✓ ' + (doneTxt || 'UPDATED') : '✕ FAILED';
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
function glueTo(m, v) {   // pan so meter point m sits under viewBox point v
  var ppm = chartPpm();
  view.mx = m.x - (v.x - VB.cx) / ppm;
  view.my = m.y + (v.y - VB.cy) / ppm;
  freezeCamera();
}

function openMenu(clientX, clientY) {
  if (measure.on || (ED.on && !routeEditorActive())) return;
  var a0 = centerRef();
  if (!a0) return;
  var v = evToVb(clientX, clientY);
  if (v.x < 0 || v.x > VB.w || v.y < 0 || v.y > VB.h) return;
  // while editing, a long-press means "add a point here" — no menu
  if (ED.on) {
    var m0 = vbToM(v), p0 = fromXY(m0.x, m0.y, a0);
    edAdd(p0.lat, p0.lon);
    return;
  }
  var pr = chartWrap.getBoundingClientRect();
  var m = vbToM(v);
  S.menu = { x: clientX - pr.left, y: clientY - pr.top, mx: m.x, my: m.y };
  menuWrap.style.left = Math.round(S.menu.x) + 'px';
  menuWrap.style.top = Math.round(S.menu.y) + 'px';
  menuWrap.hidden = false;
}
function closeMenu() { S.menu = null; menuWrap.hidden = true; }

menuBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  var m = S.menu; if (!m) return;
  var a = centerRef(); if (!a) return;
  placeServerAnchor(fromXY(m.mx, m.my, a));
  closeMenu();
  render();
});
$('menuMarkBtn').addEventListener('click', function (e) {
  e.stopPropagation();
  var m = S.menu; if (!m) return;
  var a = centerRef(); if (!a) return;
  var p = fromXY(m.mx, m.my, a);
  setMark(p.lat, p.lon);
  closeMenu();
  render();
});

var lpTimer = null, lpStart = null;
var touches = new Map(), pinch = null, panPt = null, edDrag = null;

chart.addEventListener('pointerdown', function (e) {
  if (e.button === 2) return;
  var target = touches.size ? null : hitAis(e.clientX, e.clientY);
  aisPress = target ? { id: target, pointer: e.pointerId, x:e.clientX, y:e.clientY } : null;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { chart.setPointerCapture(e.pointerId); } catch (err) {}
  if (touches.size === 2) {
    clearTimeout(lpTimer); lpStart = null; panPt = null; closeMenu();
    var p = Array.from(touches.values());
    var mid = evToVb((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
    pinch = { d0: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), z0: cfg.zoom, m: vbToM(mid) };
    return;
  }
  // editing: grabbing an existing point drags it instead of panning the chart
  if (routeEditorActive()) {
    var hitI = edHit(evToVb(e.clientX, e.clientY), centerRef(), chartPpm());
    if (hitI >= 0) {
      ED.sel = hitI;
      edDrag = { id: e.pointerId, i: hitI };
      renderEditUI(); scheduleRender(true);
      return;
    }
  }
  panPt = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
  lpStart = { x: e.clientX, y: e.clientY };
  clearTimeout(lpTimer);
  if (!measure.on) lpTimer = setTimeout(function () {
    var target = aisPress && aisPress.id;
    aisPress = null; lpStart = null; panPt = null;
    if (target) selectAis(target, false);
    else openMenu(e.clientX, e.clientY);
  }, 550);
});
chart.addEventListener('pointermove', function (e) {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (edDrag && edDrag.id === e.pointerId && routeEditorActive()) {
    var a2 = centerRef(); if (!a2) return;
    var m2 = vbToM(evToVb(e.clientX, e.clientY));
    var p2 = fromXY(m2.x, m2.y, a2);
    ED.pts[edDrag.i] = { lat: p2.lat, lon: p2.lon };
    renderEditUI(); scheduleRender(true);
    return;
  }
  if (pinch && touches.size === 2) {
    // pinch: zoom about the (moving) midpoint — combined two-finger pan + zoom
    var p = Array.from(touches.values());
    var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    if (pinch.d0 > 0) {
      cfg.zoom = clamp(pinch.z0 * d / pinch.d0, ZOOM_MIN, ZOOM_MAX);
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
['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
  chart.addEventListener(ev, function (e) {
    if (measure.on && ev === 'pointerup' && !pinch && !edDrag &&
        panPt && panPt.id === e.pointerId && !panPt.on) pickMeasurePoint(e);
    if (aisPress && aisPress.pointer === e.pointerId) {
      var pressed = aisPress;
      aisPress = null;
      if (!measure.on && ev === 'pointerup' && !pinch && !edDrag && panPt && !panPt.on &&
          Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= 6 &&
          hitAis(e.clientX, e.clientY) === pressed.id) selectAis(pressed.id, false);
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
    if (edDrag && edDrag.id === e.pointerId) edDrag = null;
    if (panPt && panPt.id === e.pointerId) panPt = null;
    clearTimeout(lpTimer); lpStart = null;
  });
});
chart.addEventListener('wheel', function (e) {
  e.preventDefault();
  var v = evToVb(e.clientX, e.clientY);
  var m = vbToM(v);
  cfg.zoom = clamp(cfg.zoom * Math.exp(-e.deltaY * 0.0018), ZOOM_MIN, ZOOM_MAX);
  glueTo(m, v);   // zoom about the cursor
  scheduleRender(true);
  clearTimeout(wheelSaveT);
  wheelSaveT = setTimeout(saveCfg, 600);
}, { passive: false });
chart.addEventListener('contextmenu', function (e) { e.preventDefault(); openMenu(e.clientX, e.clientY); });
chart.addEventListener('click', closeMenu);

/* ---------- controls ---------- */
$('ancBtn').addEventListener('click', function () { cfg.anchorSet ? raiseAnchor() : dropAnchor(); render(); });
$('uwAncBtn').addEventListener('click', function () { cfg.anchorSet ? raiseAnchor() : dropAnchor(); render(); });
$('uwClearMark').addEventListener('click', function () {
  cfg.mark = null; saveCfg(); render();
});
/* View mode is a device preference and never changes the server watch. */
$('modeBtn').addEventListener('click', function () {
  cfg.mapMode = cfg.mapMode === 'underway' ? 'anchor' : 'underway';
  saveCfg(); render();
});
// Do not infer the current view from the last save of the legacy gauges flag:
// the legacy app always persisted it, even when the user never set a view.
var chartPhone = matchMedia('(max-width:600px), (max-height:500px) and (orientation:landscape)');
function placeChartSourceStatus() {
  var status = $('chartSourceStatus');
  if (chartPhone.matches) $('anchorMessage').before(status);
  else $('layerSourceDetails').append(status);
}
var readingsOpen = null;
var chartSurface = null;
var controlsMode = null;
var measureOrigin = null;
var quickTools = $('mobileChartTools'), quickToolsBtn = $('mobileChartToolsBtn');
var rail = $('chartToolRail'), chartToolbar = $('chartToolbar');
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
  if (controlsMode === mode) return;
  var previous = controlsMode;
  var focused = document.activeElement;
  controlsMode = mode;
  placeChartSourceStatus();
  var mobile = mode === 'phone', full = mode === 'rail';
  chartWrap.prepend(chartToolbar);
  var group = full ? rail : quickTools;
  group.append($('chartToolsBtn'), $('rteBtn'), $('chartMeasureBtn'), $('chartInstrumentsBtn'));
  quickTools.append($('chartCompactBtn'), $('chartPanelBtn'));
  $('chartMeasureBtn').hidden = mobile;
  $('chartInstrumentsBtn').hidden = !full;
  $('chartPanelBtn').hidden = !mobile;
  rail.hidden = !full;
  quickToolsBtn.hidden = full;
  quickToolsBtn.textContent = mobile ? 'Tools' : 'Chart tools';
  $('chartPage').dataset.controls = mode;
  (mobile ? routesHome : chartWrap).append($('rteScrim'));
  if (chartSurface === 'tools' || (chartSurface === 'instruments' && !full) ||
      (chartSurface === 'readings' && mobile)) chartSurface = null;
  syncTaskPanels();
  if (previous && focused !== document.body) {
    if (focused.getClientRects().length && document.activeElement !== focused) focused.focus({ preventScroll:true });
    else if (!focused.getClientRects().length) (full ? $('chartToolsBtn') : quickToolsBtn).focus({ preventScroll:true });
  }
}
function syncMapFs() {
  var layout = chartLayout(), full = cfg.chartLayout === 'full';
  $('compareCharts').hidden = !full;
  if (comparingCharts && (!full || curPage !== 0)) setComparison(false);
  el.app.classList.toggle('mapfs', full && curPage === 0);
  $('chartPage').dataset.chartLayout = layout;
  placeChartControls(chartPhone.matches ? 'phone' : full ? 'rail' : 'dashboard');
  cfg.gaugesOpen = layout !== 'full' || chartSurface === 'instruments';
  el.gaugesCol.hidden = !cfg.gaugesOpen;
  el.gaugeBtn.textContent = chartPhone.matches ? (full ? 'Restore' : 'Full chart') : (full ? 'Back to dashboard' : 'Expand');
  el.gaugeBtn.title = full ? 'Restore chart with gauges' : 'Expand to full chart';
  el.gaugeBtn.setAttribute('aria-pressed', String(full));
  $('chartCompactBtn').textContent = layout === 'compact' ? 'Split view' : chartPhone.matches ? 'Gauges' : 'Compact gauges';
  $('chartCompactBtn').setAttribute('aria-pressed', String(layout === 'compact'));
}
function setChartLayout(layout) {
  if (layout === 'full' && cfg.chartLayout !== 'full') {
    cfg.chartRestore = ['split', 'compact'].includes(cfg.chartLayout) ? cfg.chartLayout : null;
  }
  cfg.chartLayout = layout;
  readingsOpen = null;
  syncMapFs();
  syncChartReadings();
  if (layout === 'full') $('chartPage').scrollTop = 0;
  saveCfg();
  scheduleRender();
}
function syncTaskPanels() {
  quickTools.hidden = chartSurface !== 'tools';
  $('chartTools').hidden = chartSurface !== 'layers';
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
  if (chartSurface === 'measure' && name !== 'measure') {
    measure.on = false; measure.a = null; measure.b = null;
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
$('watchSummary').addEventListener('click', function () {
  toggleChartSurface('readings');
});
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
  setChartLayout(cfg.chartLayout === 'full' ? cfg.chartRestore : 'full');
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
  if (chartSurface === 'layers' && chartPhone.matches) closeChartSurface(true);
  else toggleChartSurface('tools');
});
$('chartToolsBtn').addEventListener('click', function () { toggleChartSurface('layers'); });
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
  if (chartSurface !== 'tools' && chartSurface !== 'layers') return;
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

/* ---------- routes sheet + editor wiring ---------- */
$('rteBtn').addEventListener('click', openRoutes);
$('rteClose').addEventListener('click', closeRoutes);
$('rteScrim').addEventListener('click', function (e) { if (e.target === $('rteScrim')) closeRoutes(); });
$('rteTools').addEventListener('toggle', function () { if (!$('rteScrim').hidden) renderRouteList(); });
function startMeasure() {
  if (measure.on) { finishMeasure(); return; }
  measureOrigin = this.id;
  measure.on = true; measure.a = null; measure.b = null;
  showChartSurface('measure');
  $('measurePanel').hidden = false;
  $('measureDone').focus({ preventScroll:true });
}
$('measureBtn').addEventListener('click', startMeasure);
$('chartMeasureBtn').addEventListener('click', startMeasure);
$('measureDone').addEventListener('click', finishMeasure);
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

$('edCancel').addEventListener('click', edStop);
$('edDelPt').addEventListener('click', function () {
  if (ED.sel < 0) return;
  ED.pts.splice(ED.sel, 1);
  ED.sel = Math.min(ED.sel, ED.pts.length - 1);
  renderEditUI(); render();
});
$('edSave').addEventListener('click', function () {
  var self = this;
  btnBusy(self, saveRoute(ED.id, ED.name, ED.pts).then(function () {
    return loadResources();
  }).then(function () { edStop(); }), 'SAVED');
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
$('gustBtn').addEventListener('click', function () { S.gust = windKn(); render(); });
$('themeBtn').addEventListener('click', function () {
  cfg.theme = { auto: 'day', day: 'night', night: 'auto' }[cfg.theme] || 'auto';
  saveCfg(); render();
});
$('radSlider').addEventListener('input', function (e) { radiusDraft = +e.target.value; cfg.anchorRadiusDefault = radiusDraft; saveCfg(); render(); });
$('anchorApply').addEventListener('click', function () { if (anchorWatch.snapshot.on && anchorWatch.snapshot.zone && anchorWatch.snapshot.zone.type === 'circle') anchorCommand('setZone', { zone: { type: 'circle', radius: radiusDraft } }); });
var trackSliderTimer;
$('winSlider').addEventListener('input', function (e) { cfg.windowMin = winFromSlider(+e.target.value); saveCfg();clearTimeout(trackSliderTimer);trackSliderTimer=setTimeout(fetchRecordedTracks,250);render(); });
$('zoomIn').addEventListener('click', function () { applyZoom(1.6); saveCfg(); });
$('zoomOut').addEventListener('click', function () { applyZoom(1 / 1.6); saveCfg(); });
$('ctrBtn').addEventListener('click', followBoat);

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
function setPage(i, initializing) {
  var next = clamp(i, 0, PAGE_N - 1);
  if (next !== curPage) {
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
window.addEventListener('resize', function () { setPage(curPage); scheduleRender(); });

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

var TILE_CACHE = 'aw-shared-tiles-v1';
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
    var txt = keys.length + ' TILES';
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
    setTimeout(function () { tilesArmed = false; b.textContent = 'CLEAR CHART CACHE'; }, 4000);
    return;
  }
  tilesArmed = false; b.textContent = 'CLEAR CHART CACHE';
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
  var g = $('ticksG');
  for (var i = 0; i < 24; i++) {
    var l = document.createElementNS(svgNS, 'line');
    l.setAttribute('class', i % 6 ? 'tick' : 'tickM');
    l.setAttribute('x1', 100); l.setAttribute('y1', 14);
    l.setAttribute('x2', 100); l.setAttribute('y2', i % 6 ? 22 : 28);
    l.setAttribute('transform', 'rotate(' + i * 15 + ' 100 100)');
    g.appendChild(l);
  }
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
