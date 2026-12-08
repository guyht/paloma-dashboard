/* History playback on the shared time axis.
 *
 * Recorded truth comes only from the Signal K history API (signalk-to-influxdb2
 * on Paloma). There is no local ring buffer and no archived forecast: if the
 * server did not record it, the UI says so rather than drawing a value.
 *
 * The module owns the shared axis (scrub / play / now pin / back to live) and
 * the history presentation: amber banner, recorded rail values, solid track to
 * the cursor and dashed after it, a ghost at the live boat.
 */
var PalomaHistory = (function () {
  'use strict';

  var HOUR = 3600000;
  var PAST = 24 * HOUR;          // axis left of now
  var FUTURE = 48 * HOUR;        // axis right of now
  var NOW_FRACTION = 1 / 3;      // now pinned at 33 %
  var FETCH_RESOLUTION = 60;     // seconds between samples in the window
  var REFRESH_MS = 5 * 60000;    // re-fetch a stale window
  var MATCH_TOLERANCE = 180000;  // a sample must be within 3 min of the cursor
  var LIVE_EDGE = 30000;         // within 30 s of now counts as live

  // path key -> the Signal K path. The energy/rail code uses the same keys.
  var SCALAR_PATHS = [
    ['windSpd', 'environment.wind.speedApparent'],
    ['trueWind', 'environment.wind.speedTrue'],
    ['trueWindDirection', 'environment.wind.directionTrue'],
    ['windAng', 'environment.wind.angleApparent'],
    ['sog', 'navigation.speedOverGround'],
    ['cog', 'navigation.courseOverGroundTrue'],
    ['hdg', 'navigation.headingTrue'],
    ['depth', 'environment.depth.belowKeel'],
    ['wtemp', 'environment.water.temperature'],
    ['power', 'electrical.batteries.house.power'],
    ['soc', 'electrical.batteries.smartshunt.capacity.stateOfCharge'],
    ['volt', 'electrical.batteries.house.voltage'],
    ['amps', 'electrical.batteries.house.current']
  ];
  var POSITION_PATH = 'navigation.position';
  var KN = 1.94384, R2D = 180 / Math.PI;

  function pad(n) { return ('00' + n).slice(-2); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function create(deps) {
    var now = deps.now || Date.now;
    var instance;
    var state = {
      active: false,
      time: null,             // cursor epoch ms
      liveAt: null,           // now when history was entered
      loading: false,
      error: null,
      available: false,
      rows: [],
      coverage: {},           // key -> {first, last, count}
      windowFrom: 0,
      windowTo: 0,
      fetchedAt: 0,
      generation: 0
    };
    var axisEl, trackEl, railEl, cursorEl, bubbleEl, nowEl, playBtn, backBtn, labelEl, statusEl;
    var bannerEl, bannerTimeEl, histLayer, recordedBoat;
    var dragging = false, dragX0 = 0, dragT0 = 0, lastMoveX = 0, lastMoveAt = 0, dragStep = HOUR;
    var playing = false, playTimer = null;
    var lastTrackKey = '', lastTrackTime = 0;

    function $(id) { return document.getElementById(id); }
    function svg(name, attrs) {
      var n = document.createElementNS('http://www.w3.org/2000/svg', name);
      Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      return n;
    }
    function headers() { try { return deps.headers ? deps.headers() : {}; } catch (_) { return {}; } }
    function base() { return String(deps.baseUrl ? deps.baseUrl() : '').replace(/\/+$/, ''); }

    function cursorTime() {
      return state.time == null ? now() : state.time;
    }
    function axisFrom() { return (state.liveAt || now()) - PAST; }
    function axisTo() { return (state.liveAt || now()) + FUTURE; }
    function timeToPct(t) {
      var from = axisFrom(), to = axisTo();
      return to === from ? NOW_FRACTION * 100 : clamp((t - from) / (to - from), 0, 1) * 100;
    }
    function pctToTime(pct) {
      var from = axisFrom(), to = axisTo();
      return from + clamp(pct, 0, 1) * (to - from);
    }

    /* ---------- fetching ---------- */
    function requestPaths() {
      var out = [], map = {};
      SCALAR_PATHS.forEach(function (pair) {
        var key = pair[0];
        var configured = deps.pathFor ? deps.pathFor(key) : null;
        var path = configured || pair[1];
        if (!path) return;
        map[key] = path;
        out.push(path);
      });
      map.position = POSITION_PATH;
      out.push(POSITION_PATH);
      return { paths: out, map: map };
    }

    function fetchWindow(force) {
      var t = now();
      if (!force && state.fetchedAt && t - state.fetchedAt < REFRESH_MS &&
          state.windowTo > t - 60000) return Promise.resolve(state);
      if (state.loading) return state.pending || Promise.resolve(state);

      var req = requestPaths();
      var from = t - PAST, to = t - 2000;
      var q = '/signalk/v2/api/history/values?provider=' + encodeURIComponent('signalk-to-influxdb2') +
        '&context=' + encodeURIComponent('vessels.self') +
        '&sourcePolicy=all' +
        '&paths=' + encodeURIComponent(req.paths.join(',')) +
        '&from=' + encodeURIComponent(new Date(from).toISOString()) +
        '&to=' + encodeURIComponent(new Date(to).toISOString()) +
        '&resolution=' + FETCH_RESOLUTION;
      var gen = ++state.generation;
      state.loading = true;
      state.error = null;
      var ctrl = null, timer = null;
      try { ctrl = new AbortController(); timer = setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 15000); } catch (_) {}

      var pending = fetch(base() + q, { headers: headers(), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          if (!r.ok) throw new Error('history HTTP ' + r.status);
          return r.json();
        })
        .then(function (json) {
          if (gen !== state.generation) return state;
          parseWindow(json, from, to, req);
          state.fetchedAt = now();
          return state;
        })
        .catch(function (e) {
          if (gen !== state.generation) return state;
          state.rows = [];
          state.coverage = {};
          state.available = false;
          state.error = e && e.name === 'AbortError' ? 'History request timed out' : (e && e.message) || 'History unavailable';
          state.fetchedAt = now();
          return state;
        })
        .then(function (s) {
          if (gen === state.generation) {
            state.loading = false;
            state.pending = null;
            paintAvailability();
            if (state.active) deps.scheduleRender && deps.scheduleRender();
          }
          return s;
        });
      state.pending = pending;
      return pending;
    }

    function parseWindow(json, from, to, req) {
      var rows = [], coverage = {};
      var values = json && Array.isArray(json.values) ? json.values : null;
      var data = json && Array.isArray(json.data) ? json.data : null;
      var columns = [];
      if (!values || !data) {
        state.rows = []; state.coverage = {}; state.available = false;
        state.error = 'Malformed history response';
        return;
      }
      // The API returns values in request order; position arrives as [lon, lat].
      var byPath = {};
      req.paths.forEach(function (p, i) { byPath[p] = i; });
      Object.keys(req.map).forEach(function (key) {
        var p = req.map[key];
        var idx = byPath[p];
        if (idx == null) { columns.push({ key: key, index: -1, position: key === 'position' }); return; }
        // Prefer the column whose value descriptor names this path.
        for (var i = 0; i < values.length; i++) if (values[i] && values[i].path === p) { idx = i; break; }
        columns.push({ key: key, index: idx, position: key === 'position' });
      });

      data.forEach(function (row) {
        if (!Array.isArray(row) || row.length < 2) return;
        var t = Date.parse(row[0]);
        if (!isFinite(t) || t < from || t > to + 60000) return;
        var vals = {};
        columns.forEach(function (c) {
          if (c.index < 0) return;
          var v = row[c.index + 1];
          if (c.position) {
            if (Array.isArray(v) && v.length === 2 && num(v[0]) != null && num(v[1]) != null &&
                Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90) vals.position = { lon: v[0], lat: v[1] };
          } else {
            var n = num(v);
            if (n != null) vals[c.key] = n;
          }
        });
        var any = false;
        Object.keys(vals).forEach(function (k) {
          any = true;
          var c = coverage[k] || (coverage[k] = { first: t, last: t, count: 0 });
          if (t < c.first) c.first = t;
          if (t > c.last) c.last = t;
          c.count++;
        });
        if (any) rows.push({ t: t, vals: vals });
      });
      rows.sort(function (a, b) { return a.t - b.t; });
      state.rows = rows;
      state.coverage = coverage;
      state.windowFrom = from;
      state.windowTo = to;
      state.available = rows.length > 0 && !!(coverage.position || coverage.windSpd || coverage.depth || coverage.sog || coverage.power);
    }

    function nearest(t, key) {
      var rows = state.rows;
      if (!rows.length) return null;
      // binary search for the last row at or before t
      var lo = 0, hi = rows.length - 1, best = -1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (rows[mid].t <= t) { best = mid; lo = mid + 1; } else hi = mid - 1;
      }
      // Prefer the closest sample on either side that actually carries the key.
      for (var span = 0; span < 24; span++) {
        var idxs = best - span >= 0 ? [best - span] : [];
        if (best + 1 + span < rows.length) idxs.push(best + 1 + span);
        for (var i = 0; i < idxs.length; i++) {
          var row = rows[idxs[i]];
          var v = row.vals[key];
          if (v != null && Math.abs(row.t - t) <= MATCH_TOLERANCE) return { t: row.t, v: v };
        }
      }
      return null;
    }

    function sampleAt(t) {
      var out = {}, used = {};
      Object.keys(state.coverage).forEach(function (key) {
        var hit = nearest(t, key);
        if (hit) { out[key] = hit.v; used[key] = hit.t; }
      });
      return { values: out, stamps: used };
    }

    /* ---------- axis ---------- */
    function buildAxis() {
      if (axisEl) return;
      var wrap = deps.chartWrap && deps.chartWrap();
      if (!wrap) return;
      var host = document.createElement('div');
      host.id = 'timeAxis';
      host.className = 'time-axis';
      host.setAttribute('role', 'group');
      host.setAttribute('aria-label', 'Time axis. Drag to scrub recorded history; now is pinned.');
      host.innerHTML =
        '<button class="ta-play" type="button" aria-label="Play recorded history" aria-pressed="false">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8L19 12 8 5.6Z"/></svg></button>' +
        '<div class="ta-track" tabindex="0" role="slider" aria-label="History time" aria-valuemin="-24" aria-valuemax="48" aria-valuenow="0">' +
          '<div class="ta-rail"><span class="ta-past"></span><span class="ta-recorded"></span></div>' +
          '<div class="ta-now"><span>NOW</span></div>' +
          '<div class="ta-cursor"><span class="ta-bubble"></span><i></i></div>' +
          '<div class="ta-hours"></div><div class="ta-days"></div>' +
          '<div class="ta-empty" hidden>no recorded data</div>' +
        '</div>' +
        '<div class="ta-right">' +
          '<button class="ta-live" type="button">BACK TO LIVE</button>' +
          '<div class="ta-hint">recorded · no forecast replayed</div>' +
        '</div>';
      wrap.appendChild(host);
      axisEl = host;
      // A horizontal scrub on the axis must never be read as a page swipe.
      ['pointerdown', 'pointermove', 'touchstart', 'touchmove'].forEach(function (name) {
        host.addEventListener(name, function (e) { e.stopPropagation(); }, { passive: true });
      });
      trackEl = host.querySelector('.ta-track');
      railEl = host.querySelector('.ta-rail');
      cursorEl = host.querySelector('.ta-cursor');
      bubbleEl = host.querySelector('.ta-bubble');
      nowEl = host.querySelector('.ta-now');
      playBtn = host.querySelector('.ta-play');
      backBtn = host.querySelector('.ta-live');
      labelEl = host.querySelector('.ta-empty');
      statusEl = host.querySelector('.ta-hint');
      paintTicks();
      paintAvailability();
      positionPins();

      playBtn.addEventListener('click', togglePlay);
      backBtn.addEventListener('click', backToLive);
      trackEl.addEventListener('pointerdown', onDown);
      trackEl.addEventListener('pointermove', onMove);
      trackEl.addEventListener('pointerup', onUp);
      trackEl.addEventListener('pointercancel', onUp);
      trackEl.addEventListener('keydown', onKey);
    }

    function paintTicks() {
      var hours = axisEl.querySelector('.ta-hours'), days = axisEl.querySelector('.ta-days');
      var from = axisFrom(), to = axisTo();
      var out = '', dayOut = '', lastDay = '';
      for (var t = Math.ceil(from / (6 * HOUR)) * 6 * HOUR; t <= to; t += 6 * HOUR) {
        var left = timeToPct(t);
        out += '<div style="left:' + left.toFixed(2) + '%">' + pad(new Date(t).getHours()) + '</div>';
        var day = new Date(t).toDateString();
        if (day !== lastDay) { lastDay = day; dayOut += '<div style="left:' + left.toFixed(2) + '%">' + new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + '</div>'; }
      }
      hours.innerHTML = out; days.innerHTML = dayOut;
    }

    function paintAvailability() {
      if (!axisEl) return;
      var past = axisEl.querySelector('.ta-past'), rec = axisEl.querySelector('.ta-recorded');
      var from = axisFrom(), to = axisTo(), nowT = state.liveAt || now();
      var leftPct = 0, rightPct = timeToPct(nowT);
      past.style.left = leftPct + '%';
      past.style.width = Math.max(0, rightPct - leftPct) + '%';
      // The amber band is the range the server actually holds.
      var first = null, last = null;
      Object.keys(state.coverage).forEach(function (k) {
        var c = state.coverage[k];
        if (c.count < 2) return;
        if (first == null || c.first < first) first = c.first;
        if (last == null || c.last > last) last = c.last;
      });
      if (first != null) {
        rec.style.left = timeToPct(first) + '%';
        rec.style.width = Math.max(0.6, timeToPct(last) - timeToPct(first)) + '%';
      } else {
        rec.style.width = '0%';
      }
      axisEl.classList.toggle('unavailable', !state.available);
      var noData = axisEl.querySelector('.ta-empty');
      if (noData) noData.hidden = state.available;
      if (!state.available) {
        // Grey exactly the past half; never shorten it into a plausible window.
        past.classList.add('void');
      } else past.classList.remove('void');
      statusEl.textContent = state.error ? state.error : state.loading ? 'loading recorded data…'
        : state.available ? 'recorded · no forecast replayed' : 'no recorded data on this server';
    }

    function positionPins() {
      if (!axisEl) return;
      var nowT = state.liveAt || now();
      nowEl.style.left = timeToPct(nowT) + '%';
      var t = cursorTime();
      cursorEl.style.left = timeToPct(t) + '%';
      bubbleEl.textContent = fmtTime(t);
      trackEl.setAttribute('aria-valuenow', ((t - nowT) / HOUR).toFixed(1));
      trackEl.setAttribute('aria-valuetext', fmtTime(t));
    }

    function fmtTime(t) {
      var d = new Date(t);
      return d.toLocaleString(undefined, { day: 'numeric', month: 'short' }) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function onDown(e) {
      dragging = true;
      dragX0 = e.clientX; dragT0 = cursorTime(); lastMoveX = e.clientX; lastMoveAt = now();
      dragStep = 3 * HOUR;
      trackEl.setPointerCapture && trackEl.setPointerCapture(e.pointerId);
      stopPlay();
    }
    function onMove(e) {
      if (!dragging) return;
      var rect = trackEl.getBoundingClientRect();
      if (!rect.width) return;
      var dx = e.clientX - dragX0;
      var dt = (dx / rect.width) * (axisTo() - axisFrom());
      var speed = 0;
      var elapsed = now() - lastMoveAt;
      if (elapsed > 0) speed = Math.abs(e.clientX - lastMoveX) / elapsed;
      if (speed < 0.15) dragStep = HOUR; else if (speed > 0.5) dragStep = 3 * HOUR;
      var target = dragT0 + dt;
      target = Math.round(target / dragStep) * dragStep;
      setCursor(target, true);
      lastMoveX = e.clientX; lastMoveAt = now();
    }
    function onUp(e) {
      if (!dragging) return;
      dragging = false;
      try { trackEl.releasePointerCapture && trackEl.releasePointerCapture(e.pointerId); } catch (_) {}
      setCursor(cursorTime(), false);
    }
    function onKey(e) {
      var step = e.shiftKey ? 3 * HOUR : HOUR;
      if (e.key === 'ArrowLeft') { setCursor(cursorTime() - step, true); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { setCursor(cursorTime() + step, true); e.preventDefault(); }
      else if (e.key === 'Home') { backToLive(); e.preventDefault(); }
      else if (e.key === ' ') { togglePlay(); e.preventDefault(); }
    }

    /* ---------- cursor / mode ---------- */
    function setCursor(t, fromDrag) {
      var nowT = now();
      var from = nowT - PAST, to = nowT + FUTURE;
      if (t > to) t = to;
      if (t < from) t = from;
      // Never let a scrub enter a part of the axis the server did not record.
      if (t < nowT - LIVE_EDGE && earliest() != null && t < earliest() - 60000) t = earliest() - 60000;
      if (t < nowT - LIVE_EDGE && !state.available) {
        // Degraded: no history. Keep the live view; the axis says why.
        state.time = null;
        finishPaint();
        return;
      }
      state.time = t;
      var entered = t < nowT - LIVE_EDGE;
      if (entered && !state.active) {
        state.active = true;
        state.liveAt = state.liveAt || nowT;
        document.body.classList.add('history-mode');
        if (bannerEl) bannerEl.hidden = false;
        fetchWindow(false);
      } else if (!entered && state.active) {
        leaveHistory();
        return;
      }
      if (state.active && bannerTimeEl) bannerTimeEl.textContent = fmtTime(t);
      finishPaint();
    }
    function finishPaint() {
      positionPins();
      deps.scheduleRender && deps.scheduleRender();
    }

    function earliest() {
      var first = null;
      Object.keys(state.coverage).forEach(function (k) {
        var c = state.coverage[k];
        if (c.count < 2) return;
        if (first == null || c.first < first) first = c.first;
      });
      return first;
    }

    function backToLive() {
      state.time = null;
      state.liveAt = null;
      stopPlay();
      leaveHistory();
      finishPaint();
    }

    function leaveHistory() {
      state.active = false;
      state.time = null;
      document.body.classList.remove('history-mode');
      if (bannerEl) bannerEl.hidden = true;
      if (histLayer) histLayer.innerHTML = '';
      if (recordedBoat) recordedBoat = null;
      if (deps.boatG) {
        deps.boatG().classList.remove('history-live-ghost');
        deps.boatG().style.opacity = '';
      }
      var labels = document.querySelectorAll('.history-recorded-card');
      for (var i = 0; i < labels.length; i++) labels[i].classList.remove('history-recorded-card');
    }

    function togglePlay() {
      if (playing) return stopPlay();
      if (!state.available) return;
      playing = true;
      playBtn.classList.add('on');
      playBtn.setAttribute('aria-pressed', 'true');
      if (!state.active) setCursor((state.liveAt || now()) - HOUR, false);
      playTimer = setInterval(function () {
        var t = cursorTime() + 15 * 60000;   // one frame per 900 ms
        var nowT = now();
        if (t >= nowT - LIVE_EDGE) { stopPlay(); setCursor(nowT - LIVE_EDGE, false); return; }
        if (earliest() != null && t < earliest()) { stopPlay(); return; }
        setCursor(t, false);
      }, 900);
    }
    function stopPlay() {
      playing = false;
      if (playTimer) clearInterval(playTimer);
      playTimer = null;
      if (playBtn) { playBtn.classList.remove('on'); playBtn.setAttribute('aria-pressed', 'false'); }
    }

    /* ---------- banner ---------- */
    function buildBanner() {
      if (bannerEl) return;
      var header = deps.header && deps.header();
      if (!header && !(deps.chartWrap && deps.chartWrap())) return;
      bannerEl = document.createElement('div');
      bannerEl.id = 'historyBanner';
      bannerEl.className = 'history-banner';
      bannerEl.hidden = true;
      bannerEl.setAttribute('role', 'status');
      bannerEl.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.2 2"/></svg>' +
        '<b>VIEWING HISTORY</b><span class="history-when"></span>' +
        '<button type="button" class="history-back">BACK TO LIVE</button>';
      var wrap = deps.chartWrap && deps.chartWrap();
      if (wrap) wrap.appendChild(bannerEl);
      else if (deps.header) deps.header().appendChild(bannerEl);
      bannerTimeEl = bannerEl.querySelector('.history-when');
      bannerEl.querySelector('.history-back').addEventListener('click', backToLive);
    }

    /* ---------- chart overlay ---------- */
    function ensureLayer() {
      var panG = deps.panG && deps.panG();
      if (!panG) return null;
      if (!histLayer || histLayer.parentNode !== panG) {
        histLayer = svg('g', { id: 'historyG', 'pointer-events': 'none' });
        var before = deps.aisG && deps.aisG();
        if (before && before.parentNode === panG) panG.insertBefore(histLayer, before);
        else panG.appendChild(histLayer);
      }
      return histLayer;
    }

    function project(lat, lon) {
      var ref = deps.ref && deps.ref();
      var ppm = deps.ppm && deps.ppm();
      if (!ref || !ppm || !deps.toXY) return null;
      var xy = deps.toXY(lat, lon, ref);
      if (!xy) return null;
      var vb = deps.vb ? deps.vb() : null;
      var cx = vb ? vb.cx : 400, cy = vb ? vb.cy : 400;
      return { x: cx + xy.x * ppm, y: cy - xy.y * ppm };
    }

    function renderChart() {
      if (!state.active) return;
      var layer = ensureLayer();
      if (!layer) return;
      var t = cursorTime();
      var vb = deps.vb ? deps.vb() : { cx: 400, cy: 400 };
      var ref = deps.ref && deps.ref();
      var ppm = deps.ppm && deps.ppm();
      var key = (ref ? ref.lat + ',' + ref.lon : '') + '|' + ppm + '|' + vb.cx + ',' + vb.cy + '|' + Math.round(t / 60000) + '|' + state.fetchedAt;
      if (key === lastTrackKey) return;
      lastTrackKey = key;

      // Collect recorded positions.
      var pts = [];
      state.rows.forEach(function (row) {
        var p = row.vals.position;
        if (!p) return;
        var q = project(p.lat, p.lon);
        if (q) pts.push({ t: row.t, x: q.x, y: q.y });
      });
      var solid = [], dashed = [];
      pts.forEach(function (p) { (p.t <= t ? solid : dashed).push(p); });
      var html = '';
      function path(points, cls) {
        if (points.length < 2) return '';
        var d = 'M' + points.map(function (p) { return p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' L');
        return '<path class="' + cls + '" d="' + d + '" fill="none" vector-effect="non-scaling-stroke"/>';
      }
      html += path(solid, 'hist-track solid');
      html += path(dashed, 'hist-track dashed');

      // Recorded boat marker at the cursor instant.
      var sample = sampleAt(t);
      var pos = sample.values.position;
      if (pos) {
        var q = project(pos.lat, pos.lon);
        if (q) {
          var cog = sample.values.cog;
          var rot = cog == null ? '' : ' rotate(' + (cog * R2D).toFixed(1) + ')';
          html += '<g transform="translate(' + q.x.toFixed(1) + ' ' + q.y.toFixed(1) + ')' + rot + ' scale(1.35)">' +
            '<path class="hist-boat" d="M0,-16 L7,-4 L6,11 L-6,11 L-7,-4 Z"/>' +
            '<path class="hist-boat-mark" d="M0,-8 L4,3 L-4,3 Z"/></g>' +
            '<g transform="translate(' + q.x.toFixed(1) + ' ' + (q.y + 32).toFixed(1) + ')">' +
            '<rect class="hist-stamp-bg" x="-58" y="-13" width="116" height="20" rx="4"/>' +
            '<text class="hist-stamp" x="0" y="1" text-anchor="middle">' + fmtTime(t) + '</text></g>';
        }
      }
      layer.innerHTML = html;

      // The live boat stays visible as a ghost at its live position.
      var live = deps.livePos && deps.livePos();
      var boatG = deps.boatG && deps.boatG();
      if (boatG) {
        boatG.classList.add('history-live-ghost');
        boatG.style.opacity = live ? '' : '0';
        // Append the "now" label under the live ghost.
        if (live) {
          var lp = project(live.lat, live.lon);
          if (lp) html += '';
        }
      }
    }

    /* ---------- rail ---------- */
    function badge(card) {
      if (!card) return;
      card.classList.add('history-recorded-card');
    }
    function setText(el, value) { if (el && el.textContent !== value) el.textContent = value; }

    function pushInstruments(sample) {
      var I = window.PalomaInstruments, Dp = window.PalomaDepth;
      function R(v) { return { value: v == null ? null : v, age: 0 }; }
      if (I && I.wind) {
        var wdg = null;
        if (sample.windAng != null && sample.hdg != null) wdg = ((sample.windAng + sample.hdg) * R2D + 720) % 360;
        I.wind({
          apparent: R(sample.windSpd == null ? null : sample.windSpd * KN),
          direction: R(wdg),
          trueSpeed: R(sample.trueWind == null ? null : sample.trueWind * KN),
          trueDirection: R(sample.trueWindDirection == null ? null : (sample.trueWindDirection * R2D + 720) % 360),
          gust: null
        });
      }
      if (I && I.battery) I.battery({ soc: R(sample.soc), secondary: R(null), volts: R(sample.volt), amps: R(sample.amps), power: R(sample.power) });
      if (Dp) Dp.update({ belowKeel: sample.depth == null ? null : sample.depth, waterline: null, keel: null, bow: null,
        waterCelsius: sample.wtemp == null ? null : (sample.wtemp > 200 ? sample.wtemp - 273.15 : sample.wtemp),
        depthAge: 0, temperatureAge: 0 });
      if (I && I.solar) I.solar({ watts: R(null), amps: R(null), yieldWh: null, states: [],
        arrays: [{ watts: R(null), amps: R(null) }, { watts: R(null), amps: R(null) }, { watts: R(null), amps: R(null) }] });
      if (I && I.climate) I.climate({ inside: R(null), humidity: R(null), outside: R(null), outsideHumidity: R(null), status: 'recorded history' });
    }

    function renderRail() {
      if (!state.active) return;
      var els = deps.els ? deps.els() : {};
      var sample = sampleAt(cursorTime()).values;
      var has = function (k) { return sample[k] != null; };
      var kn = function (v) { return (v * KN).toFixed(1); };
      // Svelte owns the gauge cards: feed recorded readings rather than poking
      // text nodes it will overwrite on the next live tick.
      pushInstruments(sample);
      // History must never leave a live reading on screen: blank every rail
      // value that this window did not record, then fill what it did.
      ['uwSog','uwCog','uwTws','uwDepth','uwSea','grSoc','grDepth','grWind'].forEach(function (k) {
        if (els[k]) els[k].textContent = '—';
      });
      if (has('windSpd')) setText(els.windSpd, kn(sample.windSpd));
      if (has('trueWind')) setText(els.trueWindSpd, kn(sample.trueWind));
      if (has('depth')) setText(els.depthTxt, sample.depth.toFixed(1));
      if (has('sog')) setText(els.uwSog, kn(sample.sog));
      if (has('cog')) setText(els.uwCog, Math.round((sample.cog * R2D + 360) % 360) + '°');
      if (has('power')) setText(els.housePowerTxt, (sample.power >= 0 ? '+' : '') + Math.round(sample.power) + ' W');
      if (has('soc')) setText(els.socTxt, Math.round(sample.soc * 100) + '%');
      if (has('volt')) setText(els.voltTxt, sample.volt.toFixed(2));
      if (has('amps')) setText(els.ampsTxt, (sample.amps >= 0 ? '+' : '') + sample.amps.toFixed(1));
      if (has('trueWindDirection')) {
        var d = Math.round((sample.trueWindDirection * R2D + 360) % 360);
        setText(els.trueDirTxt, 'N ' + ('00' + d).slice(-3) + '°');
      }
      // Collapsed rail mirrors the same recorded values.
      if (has('soc')) setText(els.grSoc, Math.round(sample.soc * 100) + '%');
      if (has('depth')) setText(els.grDepth, sample.depth.toFixed(0));
      if (has('windSpd')) setText(els.grWind, kn(sample.windSpd).replace(/\.\d$/, ''));

      // Badges on the cards that are showing recorded data.
      var sources = [['windSpd', ['windGauge', 'windCard']], ['depth', ['depthGauge', 'depthCard']], ['power', ['houseGauge']]];
      sources.forEach(function (pair) {
        if (!has(pair[0])) return;
        var card = null;
        pair[1].some(function (id) { card = document.getElementById(id); return !!card; });
        if (card) badge(card);
      });
      var s = document.querySelector('#gaugesCol .card');
      if (s && has('windSpd')) badge(s);
    }

    /* ---------- lifecycle ---------- */
    function init() {
      buildBanner();
      buildAxis();
      // Deeper link safety: a drag that ends outside the track still releases.
      window.addEventListener('pointerup', function () { if (dragging) { dragging = false; setCursor(cursorTime(), false); } });
    }

    function open() {
      buildAxis();
      if (!state.available && !state.loading) fetchWindow(true);
      setCursor((state.liveAt || now()) - HOUR, false);
    }
    function close() { backToLive(); }
    function refresh() { if (state.active) fetchWindow(true); }

    // Build the axis immediately so the layout is stable before the first scrub.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    instance = {
      state: state,
      init: init,
      open: open,
      close: close,
      refresh: refresh,
      backToLive: backToLive,
      setTime: function (t) { if (typeof t === 'number' && isFinite(t)) setCursor(t, false); },
      getTime: function () { return cursorTime(); },
      isActive: function () { return state.active; },
      isAvailable: function () { return state.available; },
      renderChart: renderChart,
      renderRail: renderRail,
      sampleAt: sampleAt,
      _deps: deps,
      _fetch: fetchWindow
    };
    return instance;
  }

  return { create: create };
})();
