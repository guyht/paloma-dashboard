/* Worldwide station predictions are advisory. Heights share one station/datum;
 * missing coverage is never filled by extrapolation or another station. */
var PalomaTides = (function () {
  'use strict';
  var HOUR = 3600000, MAX_GAP = 30 * 60000;
  var API = 'https://api.openwaters.io/tides';
  var CACHE_KEY = 'paloma-openwaters-tides-v1', CACHE_LIMIT = 6;

  function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
  function positionOK(p) { return p && finite(p.lat) && finite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180; }
  function distance(a, b) {
    var r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  }
  function stationInfo(s, p) {
    if (!s || s.predictions === false || typeof s.id !== 'string' || !/^[a-z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(s.id) || typeof s.name !== 'string' || !s.name.trim()) return null;
    var loc = {lat:s.latitude, lon:s.longitude};
    if (!positionOK(loc)) return null;
    var km = distance(p, loc);
    return km <= 100 ? {id:s.id, name:s.name, km:km, lat:loc.lat, lon:loc.lon} : null;
  }
  function time(value) { return typeof value === 'string' ? Date.parse(value) : NaN; }
  function seriesAt(series, at) {
    if (!Array.isArray(series) || !series.length || !finite(at) || at < series[0][0] || at > series[series.length - 1][0]) return null;
    for (var i = 0; i < series.length; i++) {
      if (series[i][0] === at) return series[i][1];
      if (series[i][0] > at) {
        var a = series[i - 1], b = series[i];
        if (b[0] - a[0] > MAX_GAP || b[0] <= a[0]) return null;
        return a[1] + (b[1] - a[1]) * (at - a[0]) / (b[0] - a[0]);
      }
    }
    return null;
  }
  function normalize(timeline, extremes, p, at, fetchedAt, cached) {
    if (!positionOK(p) || !finite(at) || !finite(fetchedAt) || fetchedAt > at + 60000 || at - fetchedAt > 72 * HOUR || !timeline || !extremes) return null;
    var station = stationInfo(timeline.station, p), other = stationInfo(extremes.station, p);
    if (!station || !other || station.id !== other.id || station.lat !== other.lat || station.lon !== other.lon || timeline.units !== 'meters' || extremes.units !== 'meters') return null;
    if (typeof timeline.datum !== 'string' || !timeline.datum.trim() || timeline.datum.length > 64 || timeline.datum !== extremes.datum) return null;
    var source = timeline.station;
    if (typeof source.timezone !== 'string' || !source.timezone || typeof source.attribution !== 'string' || !source.attribution.trim()) return null;
    try { new Intl.DateTimeFormat('en', {timeZone:source.timezone}); } catch (_) { return null; }
    if (!Array.isArray(timeline.timeline) || timeline.timeline.length < 2 || timeline.timeline.length > 4096 || !Array.isArray(extremes.extremes) || !extremes.extremes.length || extremes.extremes.length > 512) return null;
    var series = [], events = [], previous = -Infinity;
    for (var row of timeline.timeline) {
      var t = row && time(row.time), h = row && row.level;
      if (!finite(t) || !finite(h) || t <= previous || (series.length && t - previous > MAX_GAP)) return null;
      series.push([t,h]); previous = t;
    }
    // Fresh requests must supply 72 hours. Offline predictions may shrink to
    // the UI's complete 24-hour envelope, labelled with their actual horizon.
    var coverageEnd = series[series.length - 1][0];
    if (series[0][0] > at - HOUR || coverageEnd < at + (cached ? 24 : 72) * HOUR) return null;
    previous = -Infinity;
    for (var event of extremes.extremes) {
      var et = event && time(event.time), eh = event && event.level;
      if (!finite(et) || !finite(eh) || et <= previous || typeof event.high !== 'boolean' || typeof event.low !== 'boolean' || event.high === event.low || et < series[0][0] || et > series[series.length - 1][0]) return null;
      events.push({t:et,h:eh,kind:event.high?'HW':'LW'}); previous = et;
    }
    var hNow = seriesAt(series, at), before = seriesAt(series, at - 60000), after = seriesAt(series, at + 60000);
    if (hNow === null || before === null || after === null) return null;
    var horizon = Math.min(at + 72 * HOUR, coverageEnd);
    var heights = [hNow,seriesAt(series,horizon)];
    series.forEach(function (r) {if (r[0] >= at && r[0] <= horizon) heights.push(r[1]);});
    events.forEach(function (e) {if (e.t >= at && e.t <= horizon) heights.push(e.h);});
    return {station:station, datum:timeline.datum, timezone:source.timezone, attribution:source.attribution,
      series:series, events:events, hNow:hNow, hMin:Math.min.apply(null,heights), hMax:Math.max.apply(null,heights),
      rate:(after-before)*30, fetchedAt:fetchedAt, cached:!!cached, coverageEnd:coverageEnd, remainingHours:(coverageEnd-at)/HOUR};
  }
  function create(options) {
    options = options || {};
    var fetcher = options.fetcher || function (url, init) {return fetch(url, init);};
    var now = options.now || Date.now, cache = options.cache;
    var entries = [], generation = 0, pending = null;
    try {var saved = cache && cache.get(CACHE_KEY, []); if (Array.isArray(saved)) entries = saved.slice(0,CACHE_LIMIT);} catch (_) { /* storage unavailable */ }
    function remember(entry, at) {
      entries = [entry].concat(entries.filter(function (old) {return old && old.key !== entry.key && finite(old.fetchedAt) && at - old.fetchedAt <= 72 * HOUR;})).slice(0,CACHE_LIMIT);
      try {if (cache) cache.set(CACHE_KEY, entries);} catch (_) { /* predictions remain usable in memory */ }
    }
    function fallback(p, at) {
      return entries.map(function (entry) {return entry && normalize(entry.timeline,entry.extremes,p,at,entry.fetchedAt,true);})
        .filter(Boolean).sort(function (a,b) {return a.station.km - b.station.km || b.fetchedAt - a.fetchedAt;})[0] || null;
    }
    async function json(url) {
      var controller = new AbortController(), timer;
      try {
        return await Promise.race([
          Promise.resolve().then(function () {return fetcher(url,{signal:controller.signal});}).then(function (response) {if (!response.ok) throw new Error('Tides HTTP failure'); return response.json();}),
          new Promise(function (_, reject) {timer = setTimeout(function () {controller.abort(); reject(new Error('Tides request timeout'));},8000);})
        ]);
      } finally {clearTimeout(timer);}
    }
    async function loadPosition(p, token) {
      var at = now();
      try {
        var search = API + '/stations?latitude=' + encodeURIComponent(p.lat) + '&longitude=' + encodeURIComponent(p.lon) + '&maxResults=3&maxDistance=100';
        var stations = await json(search);
        if (token !== generation) return null;
        if (!Array.isArray(stations)) throw new Error('Invalid tide station search');
        var candidates = stations.map(function (s) {return {raw:s, info:stationInfo(s,p)};}).filter(function (s) {return s.info;})
          .sort(function (a,b) {return a.info.km-b.info.km;}).slice(0,3);
        // Fetch the 72-hour forecast plus a six-hour refresh reserve. Offline
        // reuse keeps the actual shrinking horizon, with at least 24h left.
        var start = Math.floor(at/HOUR)*HOUR-HOUR, end = Math.ceil(at/HOUR)*HOUR+78*HOUR;
        var query = '?start='+encodeURIComponent(new Date(start).toISOString())+'&end='+encodeURIComponent(new Date(end).toISOString())+'&units=meters';
        for (var candidate of candidates) {
          try {
            var path = API+'/stations/'+candidate.info.id.split('/').map(encodeURIComponent).join('/');
            var result = await Promise.all([json(path+'/timeline'+query),json(path+'/extremes'+query)]);
            if (token !== generation) return null;
            // Canonical replacement IDs are allowed only when both endpoints
            // resolve to the same nearby station and height reference.
            var value = normalize(result[0],result[1],p,now(),at,false);
            if (!value) continue;
            remember({key:[value.station.id,value.datum,start,end].join('|'),timeline:result[0],extremes:result[1],fetchedAt:at},at);
            return value;
          } catch (_) {if (token !== generation) return null;}
        }
      } catch (_) { /* fall back only to fully validated, nearby predictions */ }
      return token === generation ? fallback(p,now()) : null;
    }
    function load(p) {
      if (!positionOK(p)) {generation++; pending = null; return Promise.resolve(null);}
      var key = p.lat+','+p.lon;
      if (pending && pending.key === key) return pending.promise;
      var token = ++generation;
      var promise = loadPosition({lat:p.lat,lon:p.lon},token);
      pending = {key:key,promise:promise};
      promise.finally(function () {if (pending && pending.promise === promise) pending = null;});
      return promise;
    }
    return {load:load};
  }
  function formatTime(at,zone,withDate){return new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23',day:withDate?'numeric':undefined,month:withDate?'short':undefined}).format(new Date(at));}
  return {create:create,seriesAt:seriesAt,normalize:normalize,formatTime:formatTime};
}());
