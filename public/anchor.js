/* Hoeken is authoritative. Reading, restoring and reconnecting never write. */
var PalomaAnchor = (function () {
  'use strict';
  var geometryApplyUnavailable = 'Apply unavailable: this Signal K integration has no confirmed atomic anchor-update guard.';
  var SOURCE = 'hoekens-anchor-alarm';
  var ANCHOR = 'navigation.anchor.';
  var NOTIFICATION = 'notifications.navigation.anchor';
  function clone(value) { return value == null ? null : JSON.parse(JSON.stringify(value)); }
  function position(value) {
    return value && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 &&
      Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180 ? { lat: value.latitude, lon: value.longitude } : null;
  }
  function validateZone(zone) {
    if (!zone || typeof zone !== 'object') return null;
    if (zone.type === 'circle' || zone.type === 'sector') {
      if (!Number.isFinite(zone.radius) || zone.radius <= 0) return null;
      if (zone.type === 'circle') return { type: 'circle', radius: zone.radius };
      if (!Number.isFinite(zone.startAngle) || !Number.isFinite(zone.endAngle) || zone.startAngle < 0 || zone.startAngle > 360 || zone.endAngle < 0 || zone.endAngle > 360) return null;
      return { type: 'sector', radius: zone.radius, startAngle: zone.startAngle, endAngle: zone.endAngle };
    }
    if (zone.type !== 'polygon' || !Array.isArray(zone.vertices) || zone.vertices.length < 3 || zone.vertices.length > 24) return null;
    if (!zone.vertices.every(function (v) { return v && Number.isFinite(v.bearing) && v.bearing >= 0 && v.bearing <= 360 && Number.isFinite(v.distance) && v.distance > 0; })) return null;
    var xy = zone.vertices.map(function (v) { return polar(v.bearing, v.distance); });
    var area = xy.reduce(function (sum, p, i) { var next = xy[(i + 1) % xy.length]; return sum + p[0] * next[1] - next[0] * p[1]; }, 0);
    if (Math.abs(area) < 1e-8) return null;
    return { type: 'polygon', vertices: zone.vertices.map(function (v) { return { bearing: v.bearing, distance: v.distance }; }) };
  }
  function polar(bearing, distance) { var a = bearing * Math.PI / 180; return [Math.sin(a) * distance, Math.cos(a) * distance]; }
  function zonePoints(raw) {
    var zone = validateZone(raw), points = [], i;
    if (!zone) return null;
    if (zone.type === 'polygon') points = zone.vertices.map(function (v) { return polar(v.bearing, v.distance); });
    else {
      var start = zone.type === 'circle' ? 0 : zone.startAngle;
      var span = zone.type === 'circle' ? 360 : (zone.endAngle - start + 360) % 360;
      if (!span) span = 360;
      var count = Math.max(1, Math.ceil(span / 5));
      if (zone.type === 'sector') points.push([0, 0]);
      for (i = 0; i <= count; i++) points.push(polar(start + span * i / count, zone.radius));
    }
    points.push(points[0].slice());
    return points;
  }
  function zoneExtent(raw) {
    var zone = validateZone(raw);
    return !zone ? null : zone.type === 'polygon' ? Math.max.apply(null, zone.vertices.map(function (v) { return v.distance; })) : zone.radius;
  }
  function wantsSound(notification) {
    return !!(notification && /^(warn|alert|alarm|emergency)$/.test(notification.state) && Array.isArray(notification.method) && notification.method.indexOf('sound') !== -1);
  }
  function createPreview() {
    var baseline = null;
    var p = { original: null, draft: null, start: start, check: check, cancel: cancel, move: move, resize: resize };
    function stable(c) {
      if (!c || !c.identity || !c.usable || !c.fix || c.notification !== 'normal' || !c.snapshot || c.snapshot.on !== true) return null;
      var point = c.snapshot.position, zone = validateZone(c.snapshot.zone);
      if (!point || !position({ latitude: point.lat, longitude: point.lon }) || !zone) return null;
      return JSON.stringify([c.identity, point.lat, point.lon, zone]);
    }
    function cancel() { baseline = null; p.original = p.draft = null; }
    function start(c) {
      cancel(); baseline = stable(c);
      if (!baseline) return false;
      p.original = { position: clone(c.snapshot.position), zone: validateZone(c.snapshot.zone) };
      p.draft = clone(p.original);
      return true;
    }
    function check(c) {
      if (!baseline || stable(c) !== baseline) { cancel(); return false; }
      return true;
    }
    function move(point) {
      if (!p.draft || !point || !position({ latitude: point.lat, longitude: point.lon })) return false;
      p.draft.position = { lat: point.lat, lon: point.lon };
      return true;
    }
    function resize(radius) {
      if (!p.draft || p.draft.zone.type !== 'circle' || !Number.isFinite(radius) || radius <= 0) return false;
      p.draft.zone.radius = radius;
      return true;
    }
    return p;
  }
  function create(options) {
    options = options || {};
    var now = options.now || Date.now, fetcher = options.fetcher || fetch;
    var records = {}, revision = 0, generation = 0, refreshId = 0, readController = null, commandController = null;
    var api = { snapshot: empty(), pending: null, message: '', reason: '', since: null, lastReceived: null,
      refresh: refresh, observe: observe, usable: usable, tick: tick, reset: reset, command: command };
    function empty() { return { on: null, position: null, zone: null, distance: null, max: null, notification: null }; }
    function changed() { if (options.onChange) options.onChange(api); }
    function base() { return String(typeof options.baseUrl === 'function' ? options.baseUrl() : options.baseUrl || '').replace(/\/$/, ''); }
    function headers() { return Object.assign({}, typeof options.headers === 'function' ? options.headers() : options.headers || {}); }
    function usable() {
      var state = records[ANCHOR + 'state'];
      return !!state && now() - state.received <= 45000 && !api.pending && api.snapshot.on !== null && api.lastReceived !== null && now() - api.lastReceived <= 45000 &&
        (!api.snapshot.on || !!(api.snapshot.position && api.snapshot.zone));
    }
    function parse(path, value) {
      if (path === ANCHOR + 'state') return value === 'on' ? true : value === 'off' ? false : null;
      if (path === ANCHOR + 'position') return position(value);
      if (path === ANCHOR + 'watchZone') return validateZone(value);
      if (path === ANCHOR + 'currentRadius' || path === ANCHOR + 'maxRadius') return Number.isFinite(value) && value >= 0 ? value : null;
      if (path === NOTIFICATION) return value && typeof value.state === 'string' && typeof value.message === 'string' && Array.isArray(value.method) ? clone(value) : null;
      return undefined;
    }
    function field(path) {
      return path === NOTIFICATION ? 'notification' : ({ state: 'on', position: 'position', watchZone: 'zone', currentRadius: 'distance', maxRadius: 'max' })[path.slice(ANCHOR.length)];
    }
    function apply(path, value, timestamp, source, maxRevision) {
      if (source !== SOURCE) return;
      var parsed = parse(path, value);
      if (parsed === undefined || !Number.isFinite(timestamp) || timestamp > now()) return;
      var previous = records[path];
      if (previous && (timestamp < previous.timestamp || (maxRevision !== undefined && previous.revision > maxRevision))) return;
      records[path] = { timestamp: timestamp, revision: ++revision, received: now(), value: parsed };
      var key = field(path);
      if (key) api.snapshot[key] = parsed;
      if (path === ANCHOR + 'state') api.since = parsed === true ? (api.since === null ? now() : api.since) : null;
      // Invalid records clear the displayed value, but do not renew freshness.
      if (path === ANCHOR + 'state') api.lastReceived = parsed === null ? null : now();
      confirm();
    }
    function observe(path, value, timestamp, source) { apply(path, value, timestamp, source); changed(); }
    function node(path, item, maxRevision) {
      if (!item || typeof item !== 'object') return;
      var selected = item.$source === SOURCE ? item : item.values && item.values[SOURCE];
      if (!selected || !Object.prototype.hasOwnProperty.call(selected, 'value')) return;
      // A freshly fetched static node is usable even when its measurement is old.
      // Its original timestamp is nevertheless retained for command confirmation.
      var timestamp = selected.timestamp ? Date.parse(selected.timestamp) : 0;
      apply(path, selected.value, timestamp, SOURCE, maxRevision);
    }
    async function refresh() {
      var epoch = generation, id = ++refreshId, before = revision;
      if (readController) readController.abort();
      var controller = new AbortController(); readController = controller;
      var timer = setTimeout(function () { controller.abort(); }, 8000);
      var settings = { cache: 'no-store', credentials: 'include', headers: headers(), signal: controller.signal };
      try {
        var results = await Promise.all([
          fetcher(base() + '/signalk/v1/api/vessels/self/navigation/anchor', settings).then(async function (res) { if (!res.ok) throw readFault('Anchor API', res.status); return res.json(); }),
          fetcher(base() + '/signalk/v1/api/vessels/self/notifications/navigation/anchor', settings).then(async function (res) { if (res.status === 404) return null; if (!res.ok) throw readFault('Anchor notification', res.status); return res.json(); })
        ]);
        if (epoch !== generation || id !== refreshId) return false;
        var data = results[0];
        ['state', 'position', 'watchZone'].forEach(function (key) {
          var path = ANCHOR + key, item = data && data[key];
          var selected = item && (item.$source === SOURCE ? item : item.values && item.values[SOURCE]);
          var valid = selected && parse(path, selected.value) !== null &&
            (!selected.timestamp || Number.isFinite(Date.parse(selected.timestamp)) && Date.parse(selected.timestamp) <= now());
          if (!valid && (!records[path] || records[path].revision <= before)) {
            delete records[path]; api.snapshot[field(path)] = null;
            if (key === 'state') { api.lastReceived = null; api.since = null; }
          }
        });
        if (api.reason) { api.reason = ''; }
        ['state', 'position', 'watchZone', 'maxRadius', 'currentRadius'].forEach(function (key) { node(ANCHOR + key, data && data[key], before); });
        if (results[1] === null) {
          if (!records[NOTIFICATION] || records[NOTIFICATION].revision <= before) api.snapshot.notification = null;
        } else node(NOTIFICATION, results[1], before);
        changed(); return true;
      } catch (error) {
        if (epoch === generation && id === refreshId) { api.reason = error && error.reason || 'Anchor API unreachable'; changed(); }
        return false;
      } finally { clearTimeout(timer); if (readController === controller) readController = null; }
    }
    function readFault(what, status) {
      // One short human reason, never the raw HTTP text and never a doubled
      // sentence: the band shows it on a single line under blank fields.
      var error = new Error(what + ' ' + status);
      error.reason = status === 404 ? what + ' not on this Signal K (404)' : what + ' error ' + status;
      return error;
    }
    function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    function confirm() {
      var p = api.pending;
      if (!p || !p.accepted) return;
      var desiredOn = p.action !== 'raise', state = records[ANCHOR + 'state'];
      if (!state || state.value !== desiredOn) return;
      // setZone need not republish state, but drop/raise must confirm the change.
      if (p.action !== 'setZone' && !(state.timestamp > p.started && state.revision > p.revision)) return;
      if (p.body.zone) {
        var z = records[ANCHOR + 'watchZone'];
        if (!z || z.timestamp <= p.started || z.revision <= p.revision || !same(z.value, p.body.zone)) return;
      }
      if (p.body.position) {
        var pos = records[ANCHOR + 'position'];
        if (!pos || pos.timestamp <= p.started || pos.revision <= p.revision || !same(pos.value, position(p.body.position))) return;
      }
      api.pending = null; api.message = 'Anchor command confirmed.';
    }
    async function command(action, body) {
      // Hoeken setZone has no compare-and-set contract. Keep every Dashboard
      // geometry path read-only, including historical-fit proposals.
      if (action === 'setZone') { api.message = geometryApplyUnavailable; changed(); return false; }
      tick();
      if (!usable() || !['drop', 'raise', 'setZone'].includes(action) || (action === 'drop' ? api.snapshot.on !== false : api.snapshot.on !== true)) return false;
      body = body || {};
      var desired = {};
      if (action !== 'raise') {
        var zone = validateZone(body.zone);
        if (!zone || action === 'drop' && !position(body.position) || body.position !== undefined && !position(body.position)) { api.message = 'Invalid anchor position or watch zone.'; changed(); return false; }
        desired.zone = zone;
        if (body.position) desired.position = { latitude: body.position.latitude, longitude: body.position.longitude };
      }
      var epoch = generation, p = { action: action, body: desired, started: now(), revision: revision, accepted: false };
      var controller = new AbortController(); commandController = controller;
      api.pending = p; api.message = 'Sending anchor command…'; changed();
      var timer = setTimeout(function () { controller.abort(); }, 8000);
      try {
        var settings = { method: 'POST', credentials: 'include', cache: 'no-store', headers: headers(), signal: controller.signal };
        if (action !== 'raise') { settings.headers['Content-Type'] = 'application/json'; settings.body = JSON.stringify(desired); }
        var res = await fetcher(base() + '/plugins/hoekens-anchor-alarm/' + ({ drop: 'dropAnchor', raise: 'raiseAnchor', setZone: 'setZone' })[action], settings);
        if (epoch !== generation || api.pending !== p) return false;
        var envelope;
        try { envelope = await res.json(); } catch (_) { envelope = null; }
        if (res.status === 401 || res.status === 403 && !(envelope && envelope.message)) throw new Error('Authentication or permission rejected (' + res.status + ').');
        if (epoch !== generation || api.pending !== p) return false;
        if (!res.ok || !envelope || envelope.statusCode !== 200 || envelope.state !== 'COMPLETED') throw new Error('Anchor command rejected: ' + (envelope && envelope.message || 'invalid response'));
        p.accepted = true; api.message = 'Anchor command accepted; waiting for server confirmation.'; confirm(); changed(); return true;
      } catch (error) {
        if (epoch === generation && api.pending === p) { api.pending = null; api.message = 'Anchor command failed or uncertain: ' + error.message; changed(); }
        return false;
      } finally { clearTimeout(timer); if (commandController === controller) commandController = null; }
    }
    function tick() {
      if (api.pending && now() - api.pending.started >= 15000) {
        if (commandController) commandController.abort();
        api.pending = null; api.message = 'Anchor command confirmation timeout; result uncertain.'; changed();
      }
    }
    function reset() {
      generation++; refreshId++; revision++;
      if (readController) readController.abort();
      if (commandController) commandController.abort();
      readController = commandController = null; records = {};
      api.snapshot = empty(); api.pending = null; api.message = ''; api.reason = ''; api.since = null; api.lastReceived = null; changed();
    }
    return api;
  }
  return { create: create, createPreview: createPreview, geometryApplyUnavailable: geometryApplyUnavailable, wantsSound: wantsSound, validateZone: validateZone, zonePoints: zonePoints, zoneExtent: zoneExtent };
}());
