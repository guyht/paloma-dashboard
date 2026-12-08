/* Average-power history buckets use their timestamp as the interval start.
 * Missing intervals remain missing; no interpolation or gap extrapolation. */
var PalomaEnergy = (function () {
  'use strict';
  var HOUR = 3600000;
  var DAY = 24 * HOUR;
  var OFFSET = 5 * HOUR; // America/Panama is UTC-05 year round (no DST).
  var MIN_COVERAGE = 0.9;
  var timeZone = 'America/Panama';
  var labelFormat = new Intl.DateTimeFormat('en', { timeZone: timeZone, month: 'short', day: 'numeric' });

  function dayStart(ms) { return Math.floor((ms - OFFSET) / DAY) * DAY + OFFSET; }
  function dayLabel(ms) { return Number.isFinite(ms) ? labelFormat.format(new Date(ms)) : ''; }
  function nightRanges(from, to) {
    var ranges = [];
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return ranges;
    for (var d = dayStart(from) - DAY; d < to; d += DAY) {
      var start = Math.max(from, d + 23 * HOUR);
      var end = Math.min(to, d + DAY + 7 * HOUR);
      if (end > start) ranges.push([start, end]);
    }
    return ranges;
  }

  function intervals(rows, resolution, from, to, signed) {
    if (!(resolution > 0) || !Number.isFinite(resolution)) return [];
    var unique = new Map();
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (!Array.isArray(row) || !Number.isFinite(row[0])) return;
      // A null/invalid observation explicitly interrupts previous coverage.
      unique.set(row[0], Number.isFinite(row[1]) && (signed || row[1] >= 0) ? row[1] : null);
    });
    var sorted = Array.from(unique).sort(function (a, b) { return a[0] - b[0]; });
    var result = [];
    sorted.forEach(function (row, i) {
      var start = Math.max(from, row[0]);
      var end = Math.min(to, row[0] + resolution, i + 1 < sorted.length ? sorted[i + 1][0] : Infinity);
      if (row[1] !== null && end > start) result.push([start, end, row[1]]);
    });
    return result;
  }

  function integrate(series, from, to) {
    var duration = Math.max(0, to - from), covered = 0, energy = 0;
    series.forEach(function (row) {
      var span = Math.max(0, Math.min(to, row[1]) - Math.max(from, row[0]));
      covered += span;
      energy += row[2] * span / 3600000000;
    });
    var coverage = duration > 0 ? Math.min(1, covered / duration) : 0;
    return { kWh: coverage >= MIN_COVERAGE ? energy : null, recordedKWh: covered > 0 ? energy : null, coverage: coverage };
  }

  function consumptionParts(series, start) {
    var daylight = integrate(series, start + 7 * HOUR, start + 23 * HOUR);
    // Night straddles the day edges, so sum the two covered intervals.
    var first = integrate(series, start, start + 7 * HOUR);
    var last = integrate(series, start + 23 * HOUR, start + DAY);
    var total = integrate(series, start, start + DAY);
    var nightCoverage = (first.coverage * 7 + last.coverage) / 8;
    // Integrate both night portions together without thresholding each portion.
    var nightEnergy = 0;
    series.forEach(function (row) {
      [[start, start + 7 * HOUR], [start + 23 * HOUR, start + DAY]].forEach(function (range) {
        nightEnergy += row[2] * Math.max(0, Math.min(range[1], row[1]) - Math.max(range[0], row[0])) / 3600000000;
      });
    });
    if (total.recordedKWh === null) return null;
    return { dayKWh: daylight.recordedKWh, nightKWh: nightCoverage > 0 ? nightEnergy : null,
      totalKWh: total.recordedKWh, days: 1, coverage: total.coverage,
      dayCoverage: daylight.coverage, nightCoverage: nightCoverage,
      complete: total.kWh !== null && daylight.kWh !== null && nightCoverage >= MIN_COVERAGE };
  }

  function mean(rows) {
    if (!rows.length) return null;
    return {
      dayKWh: rows.reduce(function (sum, row) { return sum + row.dayKWh; }, 0) / rows.length,
      nightKWh: rows.reduce(function (sum, row) { return sum + row.nightKWh; }, 0) / rows.length,
      totalKWh: rows.reduce(function (sum, row) { return sum + row.totalKWh; }, 0) / rows.length,
      days: rows.length
    };
  }

  /* Overnight projection for the POWER card. The bank's night drop is learned
   * from this boat's own record: the mean (dusk SOC − dawn SOC) over the last
   * seven complete nights, each counted only when the history holds a SOC
   * sample within three hours of both 23:00 and 07:00 and the bank actually
   * discharged. No bank capacity is assumed, so a night the record does not
   * cover simply produces no projection (the card shows an em dash). */
  function nightSocDrop(series, now) {
    var rows = (series && Array.isArray(series.soc) ? series.soc : []).filter(function (row) {
      return Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1]) && row[1] >= 0 && row[1] <= 1;
    }).sort(function (a, b) { return a[0] - b[0]; });
    if (!rows.length) return null;
    function sampleAt(t, span) {
      var found = null;
      rows.forEach(function (row) { if (row[0] <= t && t - row[0] <= span) found = row[1]; });
      return found;
    }
    var today = dayStart(now), drops = [];
    for (var n = 1; n <= 7; n++) {
      var dusk = today - n * DAY + 23 * HOUR, dawn = dusk + 8 * HOUR;
      if (dawn > now) continue;
      var a = sampleAt(dusk, 3 * HOUR), b = sampleAt(dawn, 3 * HOUR);
      if (a !== null && b !== null && a > b) drops.push(a - b);
    }
    if (!drops.length) return null;
    return drops.reduce(function (sum, drop) { return sum + drop; }, 0) / drops.length;
  }

  function totalConsumption(dc,inverter) {
    return Number.isFinite(dc) && dc >= 0 && Number.isFinite(inverter) ? dc + Math.max(0,-inverter) : null;
  }
  function consumptionSeries(series) {
    var dc = new Map(series.loadW || []), inverter = new Map(series.inverterW || []);
    return Array.from(new Set([...dc.keys(),...inverter.keys()])).sort(function(a,b){return a-b;})
      .map(function(t){return [t,totalConsumption(dc.get(t),inverter.get(t))];});
  }

  // Same history bucket only: never multiply values across recording gaps.
  function chargingSeries(series) {
    series = series || {};
    var maps = {};
    ['charger1W','charger2W','charger1V','charger1A','charger2V','charger2A'].forEach(function(k) {
      maps[k] = new Map(series[k] || []);
    });
    function watts(n,t) {
      var direct = maps['charger'+n+'W'].get(t);
      if (Number.isFinite(direct) && direct >= 0) return direct;
      var v = maps['charger'+n+'V'].get(t), a = maps['charger'+n+'A'].get(t);
      return Number.isFinite(v) && v > 0 && Number.isFinite(a) && a >= 0 ? v*a : null;
    }
    var stamps = new Set();Object.keys(maps).forEach(function(k){maps[k].forEach(function(_,t){stamps.add(t);});});
    return Array.from(stamps).sort(function(a,b){return a-b;}).map(function(t) {
      var one = watts(1,t), two = watts(2,t);
      return [t,one !== null && two !== null ? one+two : null];
    });
  }

  function analyse(input, now) {
    input = input || {};
    now = Number.isFinite(now) ? now : Date.now();
    var todayStart = dayStart(now);
    var from = Number.isFinite(input.from) ? input.from : todayStart - 7 * DAY;
    var to = Number.isFinite(input.to) ? Math.min(input.to, now) : now;
    var production = intervals(input.production, input.resolutionMs, from, to);
    var consumption = intervals(input.consumption, input.resolutionMs, from, to);
    var engine = intervals(input.engineCharging, input.resolutionMs, from, to);
    var generator = intervals(input.generatorCharging, input.resolutionMs, from, to);
    var battery = intervals(input.batteryPower, input.resolutionMs, from, to, true);
    var soc = (input.soc || []).filter(function(p){return Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1]>=0 && p[1]<=1;}).sort(function(a,b){return a[0]-b[0];});
    var days = [], completeConsumption = [], solarHistory = [], yesterday = null;
    for (var start = todayStart - 7 * DAY; start <= todayStart; start += DAY) {
      var partial = start === todayStart;
      var end = partial ? now : start + DAY;
      var solar = integrate(production, start, end);
      var load = integrate(consumption, start, end);
      // Counters are supplied only after the caller validates source/freshness.
      // They replace daily totals, never historical bucket coverage/eligibility.
      var counter = partial ? input.todayProductionKWh : start === todayStart - DAY ? input.yesterdayProductionKWh : null;
      var hasCounter = Number.isFinite(counter) && counter >= 0;
      days.push({ start: start, label: dayLabel(start), productionKWh: hasCounter ? counter : solar.kWh, consumptionKWh: load.kWh,
        recordedProductionKWh: solar.recordedKWh, recordedConsumptionKWh: load.recordedKWh,
        productionSource: hasCounter ? 'counter' : solar.recordedKWh !== null ? 'history' : null,
        productionCoverage: hasCounter ? 1 : solar.coverage, productionHistoryCoverage: solar.coverage,
        consumptionCoverage: load.coverage, partial: partial });
      var row = days[days.length-1];
      [[engine,'engineCharging'],[generator,'generatorCharging']].forEach(function(pair) {
        var amount = integrate(pair[0],start,end), key = pair[1];
        row[key+'KWh'] = amount.kWh;
        row['recorded'+key[0].toUpperCase()+key.slice(1)+'KWh'] = amount.recordedKWh;
        row[key+'Coverage'] = amount.coverage;
      });
      var net = integrate(battery,start,end), observed = soc.filter(function(p){return p[0]>=start && p[0]<=end;});
      row.batteryNetKWh=net.kWh;row.recordedBatteryNetKWh=net.recordedKWh;row.batteryCoverage=net.coverage;
      row.socStart=observed.length && observed[0][0]-start<=input.resolutionMs*1.5 ? observed[0][1] : null;
      row.socEnd=observed.length && end-observed[observed.length-1][0]<=input.resolutionMs*1.5 ? observed[observed.length-1][1] : null;
      if (!partial) {
        var parts = consumptionParts(consumption, start);
        if (parts && parts.complete) completeConsumption.push(parts);
        if (start === todayStart - DAY) yesterday = parts;
        var remaining = integrate(production, start + now - todayStart, start + DAY);
        if (solar.kWh !== null && remaining.kWh !== null) solarHistory.push(remaining);
      }
    }
    var current = days[days.length - 1];
    var today = { productionKWh: current.productionKWh, consumptionKWh: current.consumptionKWh,
      productionCoverage: current.productionCoverage, consumptionCoverage: current.consumptionCoverage,
      recordedProductionKWh: current.recordedProductionKWh, recordedConsumptionKWh: current.recordedConsumptionKWh,
      productionSource: current.productionSource, productionHistoryCoverage: current.productionHistoryCoverage };
    var forecast = null;
    if (today.productionKWh !== null && solarHistory.length && completeConsumption.length) {
      var predicted = today.productionKWh + solarHistory.reduce(function (sum, row) { return sum + row.kWh; }, 0) / solarHistory.length;
      var baseline = mean(completeConsumption).totalKWh;
      forecast = { productionKWh: predicted, baselineKWh: baseline, balanceKWh: predicted - baseline,
        sampleDays: solarHistory.length, coverage: Math.min(today.productionCoverage, ...solarHistory.map(function (row) { return row.coverage; })) };
    }
    return { days: days, averages: { one: yesterday, seven: mean(completeConsumption) }, today: today, forecast: forecast };
  }

  return { timeZone: timeZone, dayStart: dayStart, dayLabel: dayLabel, nightRanges: nightRanges, analyse: analyse, chargingSeries: chargingSeries, totalConsumption: totalConsumption, consumptionSeries: consumptionSeries, nightSocDrop: nightSocDrop };
}());
