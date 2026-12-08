/* SignalK chart metadata -> the existing Web Mercator raster tile renderer.
 * Private provider fields never cross this adapter's explicit field list. */
var PalomaChartSources = (function () {
  'use strict';
  /* Navionics' public tile service answers zoom 17-18 with a hatched "preview"
   * tile carrying a Navionics watermark instead of chart data. Painted at the
   * helm that reads as charted water, so ask no deeper than the last zoom that
   * carries real soundings and let the renderer overzoom that level. */
  var PREVIEW_ZOOM = 16;
  function paintCeiling(url, maxzoom) {
    var path = '';
    try { path = new URL(url).pathname; } catch (_) { return maxzoom; }
    if (/\/chart-tiles\/navionics(?:-sonar)?\//i.test(path)) return Math.min(maxzoom, PREVIEW_ZOOM);
    return maxzoom;
  }
  function safeToSave(url) {
    try {
      var u = new URL(url);
      return !u.username && !u.password && !u.hash && Array.from(u.searchParams.keys()).every(function (key) {
        return /^(v|g|version|style|format|scale|transparent|request|service|layers|styles|crs|srs|width|height)$/i.test(key);
      });
    } catch (_) { return false; }
  }
  function normalize(id, input, server) {
    var c = input && (input.value || input) || {};
    var out = { id: String(id), name: typeof c.name === 'string' ? c.name : String(id),
      type: c.type || 'tilelayer', format: String(c.format || '').toLowerCase().replace(/^image\//, ''),
      projection: c.projection || c.crs || 'EPSG:3857', scheme: c.scheme || 'xyz',
      minzoom: c.minzoom === undefined ? 0 : c.minzoom, maxzoom: c.maxzoom === undefined ? 18 : c.maxzoom,
      bounds: c.bounds === undefined ? null : c.bounds, url: '', serverCached: false, available: false, reason: '' };
    function fail(reason) { out.reason = reason; return out; }
    out.kind = /^mapstyleJSON$/i.test(out.type) ? 'style' : 'raster';
    if (out.kind !== 'style' && !/^(tilelayer|WMS|WMTS)$/i.test(out.type)) return fail('Unsupported chart type: ' + out.type);
    if (out.kind !== 'style' && !/^(png|jpg|jpeg|webp|gif|avif)$/.test(out.format)) return fail('Needs raster image tiles');
    if (!/^(EPSG:3857|EPSG:900913|3857)$/i.test(out.projection)) return fail('Needs Web Mercator projection');
    if (!Number.isInteger(out.minzoom) || !Number.isInteger(out.maxzoom) || out.minzoom < 0 || out.maxzoom > 24 || out.minzoom > out.maxzoom) return fail('Invalid zoom limits');
    var b = out.bounds;
    if (b !== null && (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) || b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90 || b[0] >= b[2] || b[1] >= b[3])) return fail('Invalid chart bounds');
    if (out.scheme !== 'xyz' && out.scheme !== 'tms') return fail('Unsupported tile row scheme');
    try {
      if (typeof c.url !== 'string' || !c.url) return fail('No tile URL');
      var u = new URL(c.url, server + '/');
      if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.hash) return fail('Unsafe tile URL');
      out.url = u.href.replace(/%7B/gi, '{').replace(/%7D/gi, '}');
      if (out.kind === 'style') {
        if (/[{}]/.test(out.url)) return fail('Needs a MapLibre style document URL');
        out.available = true;
        out.cacheable = false;
        return out;
      }
      if (!/{z}/.test(out.url) || !/{x}/.test(out.url) || !/{-?y}/.test(out.url) || /{(?!z}|x}|-?y})[^}]*}/.test(out.url)) return fail('Needs an XYZ/TMS tile URL or SignalK proxy');
      out.serverCached = u.origin === new URL(server).origin && /^\/signalk\/chart-tiles\/[^/]+\/(?:%7Bz%7D|{z})\/(?:%7Bx%7D|{x})\/(?:%7B-?y%7D|{-?y})(?:\.[a-z0-9]+)?$/i.test(u.pathname);
      out.paintMax = paintCeiling(out.url, out.maxzoom);
    } catch (_) { return fail('Invalid tile URL'); }
    out.cacheable = safeToSave(out.url);
    out.available = true;
    return out;
  }
  function catalogue(resources, server) {
    if (!resources || typeof resources !== 'object' || Array.isArray(resources)) return [];
    return Object.keys(resources).map(function (id) { return normalize(id, resources[id], server); });
  }
  function tileURL(chart, z, x, y) {
    var top = chart && (chart.paintMax === undefined ? chart.maxzoom : chart.paintMax);
    if (!chart || !chart.available || chart.kind === 'style' || ![z, x, y].every(Number.isInteger) || z < chart.minzoom || z > top || x < 0 || y < 0 || x >= Math.pow(2, z) || y >= Math.pow(2, z)) return null;
    var flipped = Math.pow(2, z) - 1 - y;
    return chart.url.replace(/{z}/g, z).replace(/{x}/g, x).replace(/{-y}/g, flipped).replace(/{y}/g, chart.scheme === 'tms' ? flipped : y);
  }
  /* The quick-switch pair is a boat's two charts, and a saved pair is not a
   * promise: it can name an id the catalogue dropped, or an online imagery
   * service that answers an unlicensed tile with a hatched, watermarked
   * preview. Painted at the helm that reads as charted water, so the pair is
   * resolved against what the server actually serves — the boat's own cached
   * charts first — and falls back to online sources only when it has none. */
  function resolvePair(charts, pair, selected) {
    charts = charts || []; pair = pair || [];
    var available = charts.filter(function (c) { return c.available && c.kind !== 'style'; });
    var served = available.filter(function (c) { return c.serverCached; });
    var pool = served.length ? served : available;
    function depth(c) { return c.paintMax === undefined ? c.maxzoom : c.paintMax; }
    function has(id) { return pool.some(function (c) { return c.id === id; }); }
    var out = [];
    function fill(id) {
      if (out.length < 2 && typeof id === 'string' && has(id) && out.indexOf(id) === -1) out.push(id);
    }
    pair.forEach(fill);
    fill(selected);
    pool.slice().sort(function (a, b) { return depth(b) - depth(a); }).forEach(function (c) { fill(c.id); });
    if (!out.length) return [];
    while (out.length < 2) out.push(out[0]);
    return out;
  }
  function persistable(charts) {
    return charts.filter(function (c) { return c.available && safeToSave(c.url); }).map(function (c) {
      return { id: c.id, name: c.name, type: c.type, format: c.format, projection: c.projection,
        scheme: c.scheme, minzoom: c.minzoom, maxzoom: c.maxzoom, paintMax: c.paintMax, bounds: c.bounds, url: c.url };
    });
  }
  return { catalogue: catalogue, tileURL: tileURL, resolvePair: resolvePair, persistable: persistable };
}());
