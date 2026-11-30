/* SignalK owns recordings. This adapter only reads them and keeps device snapshots. */
var PalomaTracks = (function () {
  'use strict';
  var MAX_POINTS = 12000, MAX_INPUT = 250000, MAX_SNAPSHOTS = 16;
  var INDEX = 'recorded-tracks-v1:index';
  function validIdentity(value) {
    return typeof value === 'string' && /^vessels\.[^\s]+$/.test(value) && value !== 'vessels.self';
  }
  function validRow(row, from, to) {
    return Array.isArray(row) && row.length === 3 && Number.isFinite(row[0]) && row[0] >= from && row[0] <= to &&
      Number.isFinite(row[1]) && Math.abs(row[1]) <= 90 && Number.isFinite(row[2]) && Math.abs(row[2]) <= 180;
  }
  function bounded(segments) {
    var total = 0, endpoints = 0;
    segments.forEach(function (segment) { total += segment.length; endpoints += Math.min(2, segment.length); });
    if (endpoints > MAX_POINTS) throw new Error('Too many track segments');
    if (total <= MAX_POINTS) return segments;
    var budget = MAX_POINTS - endpoints, interior = total - endpoints, used = 0, seen = 0;
    return segments.map(function (segment) {
      var count = segment.length - Math.min(2, segment.length);
      seen += count;
      var quota = Math.floor(budget * seen / interior) - used;
      used += quota;
      if (segment.length <= 2) return segment;
      var selected = [segment[0]];
      for (var i = 0; i < quota; i++) selected.push(segment[1 + Math.floor(i * count / quota)]);
      selected.push(segment[segment.length - 1]);
      return selected;
    });
  }
  function parse(payload, identity, from, to) {
    if (!payload || payload.type !== 'MultiLineString' || payload.context !== identity || payload.isSelf !== true ||
        !Array.isArray(payload.coordinates) || !Array.isArray(payload.times) || payload.coordinates.length !== payload.times.length || payload.coordinates.length > MAX_INPUT) {
      throw new Error('Invalid own-vessel track response');
    }
    var segments = [], total = 0;
    payload.coordinates.forEach(function (coordinates, index) {
      var times = payload.times[index];
      if (!Array.isArray(coordinates) || !Array.isArray(times) || coordinates.length !== times.length) throw new Error('Unaligned track timestamps');
      total += coordinates.length;
      if (total > MAX_INPUT) throw new Error('Track response exceeds sample limit');
      var segment = [];
      function flush() { if (segment.length) segments.push(segment); segment = []; }
      coordinates.forEach(function (coordinate, i) {
        // Date.parse accepts numbers and partial dates: the API requires full ISO timestamps.
        var timestamp = typeof times[i] === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(times[i]) ? Date.parse(times[i]) : NaN;
        var row = Array.isArray(coordinate) && coordinate.length === 2 ? [timestamp, coordinate[1], coordinate[0]] : null;
        if (!validRow(row, from, to)) { flush(); return; }
        if (segment.length && timestamp <= segment[segment.length - 1][0]) flush();
        segment.push(row);
      });
      flush();
    });
    segments.sort(function (a, b) { return a[0][0] - b[0][0]; });
    return bounded(segments);
  }
  function create(options) {
    options = options || {};
    var fetcher = options.fetcher || fetch, now = options.now || Date.now, cache = options.cache;
    var generation = 0, activeKey = null, activeRequest = null;
    var state = { segments: [], context: null, name: '', loadedAt: null, loading: false, error: null, source: 'unavailable' };
    function server() { return String(typeof options.baseUrl === 'function' ? options.baseUrl() : options.baseUrl || '').replace(/\/+$/, ''); }
    function changed() { if (options.onChange) options.onChange(state); }
    function get(key, fallback) { try { return cache ? cache.get(key, fallback) : fallback; } catch (_) { return fallback; } }
    function set(key, value) { try { if (cache) cache.set(key, value); } catch (_) { /* Device storage is optional. */ } }
    function del(key) { try { if (cache) cache.del(key); } catch (_) { /* Device storage may be unavailable. */ } }
    function empty() { state.segments = []; state.context = null; state.name = ''; state.loadedAt = null; state.source = 'unavailable'; }
    function snapshot(key, identity) {
      var saved = get(key, null);
      if (!saved || saved.version !== 1 || saved.context !== identity || !Number.isFinite(saved.loadedAt) || saved.loadedAt > now() ||
          !Number.isFinite(saved.from) || saved.to !== saved.loadedAt || saved.from >= saved.to || !Array.isArray(saved.segments) || saved.segments.length > MAX_POINTS) return null;
      var total = 0;
      for (var i = 0; i < saved.segments.length; i++) {
        var segment = saved.segments[i];
        if (!Array.isArray(segment) || !segment.length || (total += segment.length) > MAX_POINTS) return null;
        for (var j = 0; j < segment.length; j++) if (!validRow(segment[j], saved.from, saved.to) || (j && segment[j][0] <= segment[j - 1][0])) return null;
      }
      return saved;
    }
    function show(saved, source) {
      state.segments = saved.segments.map(function (segment) { return segment.map(function (row) { return row.slice(); }); });
      state.context = saved.context; state.name = typeof saved.name === 'string' ? saved.name : ''; state.loadedAt = saved.loadedAt; state.source = source;
    }
    function remember(key, saved) {
      var keys = get(INDEX, []);
      keys = Array.isArray(keys) ? keys.filter(function (item) { return typeof item === 'string' && item.indexOf('recorded-tracks-v1:') === 0 && item !== INDEX && item !== key; }) : [];
      keys.push(key);
      while (keys.length > MAX_SNAPSHOTS) del(keys.shift());
      set(key, saved); set(INDEX, keys);
    }
    state.load = function (windowMs, identity) {
      var origin = server();
      var key = 'recorded-tracks-v1:' + JSON.stringify([origin, identity, windowMs]);
      // The moving end timestamp is deliberately excluded: startup and reconnect
      // observers share the read already covering this server, vessel and window.
      if (activeRequest && activeRequest.key === key) return activeRequest.promise;
      var request = ++generation, to = now(), from = to - windowMs;
      if (activeRequest) { activeRequest.cancel(); activeRequest = null; }
      if (key !== activeKey) empty();
      activeKey = key;
      state.error = null;
      if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isFinite(from) || !Number.isFinite(to) || !validIdentity(identity)) {
        empty(); state.loading = false; state.error = 'Resolved own-vessel identity and valid track window required'; changed(); return Promise.resolve(state);
      }
      var saved = snapshot(key, identity);
      if (saved) show(saved, 'cached');
      else if (state.source === 'SignalK') state.source = 'cached';
      state.loading = true; changed();
      function current() { return request === generation && origin === server(); }
      var controller = new AbortController(), timer, cancel;
      var deadline = new Promise(function (resolve, reject) {
        cancel = function () { reject(new Error('Track request superseded')); controller.abort(); };
        timer = setTimeout(function () { reject(new Error('Track request timed out')); controller.abort(); }, 8000);
      });
      var operation = { key: key, cancel: cancel, promise: null }; activeRequest = operation;
      operation.promise = (async function () {
        try {
          var resolution = Math.max(1, Math.ceil(windowMs / 1000 / 1500));
          if (resolution > 5) resolution = Math.ceil(resolution / 5) * 5;
          var query = new URLSearchParams({from: new Date(from).toISOString(), to: new Date(to).toISOString(), times: 'true', resolution: String(resolution)});
          var headers = typeof options.headers === 'function' ? options.headers() : options.headers || {};
          var data = fetcher(origin + '/signalk/v1/api/vessels/self/track?' + query, {method: 'GET', credentials: 'include', cache: 'no-store', headers: headers, signal: controller.signal})
            .then(function (response) { if (!response.ok) throw new Error('Tracks HTTP ' + response.status); return response.json(); });
          var payload = await Promise.race([data, deadline]);
          if (!current()) return state;
          var segments = parse(payload, identity, from, to);
          var value = {version: 1, segments: segments, context: identity, name: payload.name, loadedAt: to, from: from, to: to};
          show(value, 'SignalK'); state.error = null; remember(key, value);
        } catch (error) {
          if (!current()) return state;
          state.error = error && error.message ? error.message : 'Track recording unavailable';
          if (state.loadedAt !== null) state.source = 'cached';
          else empty();
        } finally {
          clearTimeout(timer); if (activeRequest === operation) activeRequest = null;
          if (request === generation) {
            if (origin !== server()) { empty(); state.error = 'Track server changed'; }
            state.loading = false; changed();
          }
        }
        return state;
      }());
      return operation.promise;
    };
    state.reset = function () { generation++; if (activeRequest) { activeRequest.cancel(); activeRequest = null; } activeKey = null; empty(); state.loading = false; state.error = null; changed(); };
    state.clearCache = function () {
      var keys = get(INDEX, []);
      if (Array.isArray(keys)) keys.forEach(function (key) { if (typeof key === 'string' && key.indexOf('recorded-tracks-v1:') === 0) del(key); });
      if (activeKey) del(activeKey);
      del(INDEX);
    };
    return state;
  }
  return {create: create};
}());
