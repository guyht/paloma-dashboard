/* Configured Signal K bindings and SI conversions. No network or browser state. */
var Paloma = (function () {
  'use strict';
  var solar = [{label:'ARRAY 1'}, {label:'ARRAY 2'}, {label:'ARRAY 3'}];
  function finite(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function positive(v) { v = finite(v); return v !== null && v >= 0 ? v : null; }
  function source(key) {
    return BoatProfile.bindings[key] ? BoatProfile.bindings[key].source : false;
  }
  function accept(key, actual) {
    if (key === 'pos' && String(actual).indexOf('ipad-gps') !== -1) return false;
    var required = source(key);
    return required !== false && (required === null || required === actual);
  }
  function snapshot(key, node, now) {
    if (!node || typeof node !== 'object') return null;
    var required = source(key);
    if (required === false) return null;
    var selected = required && node.$source !== required ? (node.values || {})[required] : node;
    if (!selected || !accept(key, required || selected.$source || node.$source)) return null;
    var t = Date.parse(selected.timestamp);
    return isFinite(t) && t <= now + 5000 ? { v: selected.value, t: t, source: required || selected.$source || node.$source || '' } : null;
  }
  function monitorSoc(soc, power, now) {
    if (!soc || !power || finite(soc.t) === null || finite(power.t) === null || finite(power.v) === null || now - power.t > 60000 ||
        now - soc.t > 14400000 || power.t > now + 5000 || soc.t > now + 5000) return null;
    var value = finite(soc.v);
    return value !== null && value >= 0 && value <= 1 ? value : null;
  }
  function houseSoc(data, now) { return monitorSoc(data.soc, data.shuntPower, now); }
  function epochSoc(data, now) { return monitorSoc(data.epochSoc, data.power, now); }
  function depths(belowKeel, draft, bowHeight) {
    var keel = finite(belowKeel);
    var draught = draft && positive(draft.current !== undefined ? draft.current : draft.maximum);
    var wl = keel !== null && draught !== null && draught !== undefined ? positive(keel + draught) : null;
    var roller = positive(bowHeight);
    return { keel: keel, wl: wl, bow: wl !== null && roller !== null ? wl + roller : null };
  }
  function yieldWh(value) { value = positive(value); return value === null ? null : value / 3600; }
  function solarDayKWh(data, previous, now) {
    var day = Math.floor((now - 18000000) / 86400000);
    var values = [1, 2, 3].map(function (n) {
      var row = data[(previous ? 'py' : 'y') + n];
      if (!row || finite(row.t) === null || row.t > now + 5000 || now - row.t > 300000 ||
          Math.floor((row.t - 18000000) / 86400000) !== day) return null;
      return yieldWh(row.v);
    });
    var total = sumComplete(values);
    return total === null ? null : total / 1000;
  }
  function sumComplete(values) {
    return values.every(function (v) { return positive(v) !== null; })
      ? values.reduce(function (a, b) { return a + b; }, 0) : null;
  }
  return { solar: solar, accept: accept, source: source, snapshot: snapshot,
    houseSoc: houseSoc, epochSoc: epochSoc, solarDayKWh: solarDayKWh, depths: depths, yieldWh: yieldWh, sumComplete: sumComplete };
})();
