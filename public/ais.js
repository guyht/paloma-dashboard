/* Signal K reports angles in true radians and speeds in m/s.
 * This passive display does not calculate CPA/TCPA or act on any target. */
var PalomaAIS = (function () {
  'use strict';
  var DEG = 180 / Math.PI, RAD = Math.PI / 180, KN = 1.943844492;
  // Keep an aging position visible up to 10 min but never show an old vector.
  // These are display thresholds, not promises about AIS reporting intervals.
  var POSITION_STALE_MS = 180000, MOTION_STALE_MS = 60000, EXPIRE_MS = 600000;
  var finite = Number.isFinite;
  function norm(deg) { return (deg % 360 + 360) % 360; }
  function coordinate(lat, lon) {
    return finite(lat) && finite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }
  function ingest(a, updates, receivedAt) {
    var changed = false;
    (updates || []).forEach(function (update) {
      var t = typeof update.timestamp === 'string' ? Date.parse(update.timestamp) : NaN;
      (update.values || []).forEach(function (v) {
        var value = v.value;
        var name = v.path === '' ? value && value.name : v.path === 'name' ? value : null;
        if (typeof name === 'string' && name.trim()) {
          var label = name.trim().slice(0, 80);
          if (label !== a.name) { a.name = label; changed = true; }
        }
        if (!finite(t) || t > receivedAt + 5000 || t < receivedAt - EXPIRE_MS) return;
        if (v.path === 'navigation.position' && !(t < a.t)) {
          if (value == null || coordinate(value.latitude, value.longitude)) {
            a.lat = value == null ? null : value.latitude;
            a.lon = value == null ? null : value.longitude;
            a.t = t; changed = true;
          }
        } else if (v.path === 'navigation.courseOverGroundTrue' && !(t < a.cogT)) {
          a.cog = finite(value) && value >= 0 && value <= Math.PI * 2 ? norm(value * DEG) : null;
          a.cogT = t; changed = true;
        } else if (v.path === 'navigation.speedOverGround' && !(t < a.sogT)) {
          a.sog = finite(value) && value >= 0 ? value : null;
          a.sogT = t; changed = true;
        }
        if (changed) a.lastT = Math.max(a.lastT || 0, receivedAt);
      });
    });
    return changed;
  }
  function state(a, now, connected) {
    if (!coordinate(a.lat, a.lon) || !finite(a.t) || now - a.t > EXPIRE_MS) return null;
    var age = Math.max(0, now - a.t);
    var stale = connected === false || age >= POSITION_STALE_MS;
    var sog = !stale && now - a.sogT <= MOTION_STALE_MS && finite(a.sog) ? a.sog : null;
    var cog = !stale && now - a.cogT <= MOTION_STALE_MS && finite(a.cog) ? a.cog : null;
    var status = stale ? 'stale' : sog == null ? 'unknown' : sog * KN < .5 ? 'stationary' : cog == null ? 'unknown' : 'moving';
    return { age: age, status: status, cog: cog, sog: sog };
  }
  function relative(lat1, lon1, lat2, lon2) {
    if (!coordinate(lat1, lon1) || !coordinate(lat2, lon2)) return null;
    var p1 = lat1 * RAD, p2 = lat2 * RAD, dLon = (lon2 - lon1) * RAD;
    var h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) ** 2;
    var metres = 2 * 6371000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
    var y = Math.sin(dLon) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
    return { metres: metres, bearing: metres < .01 || Math.hypot(x, y) < 1e-12 ? null : norm(Math.atan2(y, x) * DEG) };
  }
  return { ingest: ingest, state: state, relative: relative, coordinate: coordinate, EXPIRE_MS: EXPIRE_MS, KN: KN, norm: norm };
}());
