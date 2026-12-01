// Each saved area has a dedicated Cache Storage bucket, independent of the rolling tile cache.
const scope = new URL('.', import.meta.url).href;
const prefix = 'paloma-region-v1:' + scope + '|';
const limit = 5000;
const mercator = 85.0511287798066;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export function regionPlan(bounds, min, max, chart, tileURL) {
  if (!chart?.available || !chart.cacheable || !chart.serverCached || chart.kind === 'style')
    throw Error('Choose a raster layer served by Signal K Charts.');
  if (![min, max].every(Number.isInteger) || min < chart.minzoom || max > chart.maxzoom || min > max)
    throw Error('Choose zoom levels from ' + chart.minzoom + ' to ' + chart.maxzoom + '.');
  if (!bounds || !bounds.every(Number.isFinite)) throw Error('Open and position the chart first.');
  let [west, south, east, north] = bounds;
  if (west < -180 || east > 180 || west >= east) throw Error('Use a smaller view on one side of the date line.');
  const extent = chart.bounds || [-180, -mercator, 180, mercator];
  west = Math.max(extent[0], west); east = Math.min(extent[2], east);
  south = Math.max(extent[1], south, -mercator); north = Math.min(extent[3], north, mercator);
  if (west >= east || south >= north) throw Error('This layer does not cover the visible area.');
  const urls = [];
  for (let z = min; z <= max; z++) {
    const n = 2 ** z;
    const x = lon => (lon + 180) / 360 * n;
    const y = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
    const x0 = clamp(Math.floor(x(west)), 0, n - 1), x1 = clamp(Math.ceil(x(east)) - 1, x0, n - 1);
    const y0 = clamp(Math.floor(y(north)), 0, n - 1), y1 = clamp(Math.ceil(y(south)) - 1, y0, n - 1);
    if (urls.length + (x1 - x0 + 1) * (y1 - y0 + 1) > limit) throw Error('Area exceeds 5,000 tiles. Reduce the zoom range or visible area.');
    for (let col = x0; col <= x1; col++) for (let row = y0; row <= y1; row++) urls.push(tileURL(chart, z, col, row));
  }
  return { urls, bbox: { minLon: west, minLat: south, maxLon: east, maxLat: north } };
}

async function decodeImage(response) {
  const blob = await response.blob();
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
  } else {
    const url = URL.createObjectURL(blob);
    try { const image = new Image(); image.src = url; await image.decode(); }
    finally { URL.revokeObjectURL(url); }
  }
}

export async function saveTiles(cache, urls, signal, progress, load = fetch, decode = decodeImage) {
  const keys = new Set((await cache.keys()).map(key => key.url));
  const pending = urls.filter(url => !keys.has(url));
  let saved = urls.length - pending.length, next = 0, failed = 0, error = '';
  progress(saved, failed);
  async function worker() {
    while (!signal.aborted && next < pending.length) {
      const url = pending[next++];
      try {
        const response = await load(url, { signal });
        if (!response.ok || !/^image\/(png|jpeg|webp|gif|avif)(;|$)/i.test(response.headers.get('content-type') || ''))
          throw Error('Unreadable tile (HTTP ' + response.status + ')');
        await decode(response.clone());
        await cache.put(url, response);
        saved++;
      } catch (e) {
        if (!signal.aborted) { failed++; error = e.message; }
      }
      progress(saved, failed);
    }
  }
  await Promise.all(Array.from({length: Math.min(3, pending.length)}, worker));
  return { saved, failed, error };
}

export function mountRegions(snapshot, tileURL, headers) {
  const $ = id => document.getElementById(id);
  const panel = $('offlineRegions'), sources = $('regionSource'), status = $('regionStatus'), list = $('regionList');
  let active, timer, latest = 0, running = false;
  function message(s) { status.textContent = s; }
  function button(label, run) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'tbtn'; el.textContent = label;
    el.onclick = () => Promise.resolve().then(run).catch(e => message(e.message));
    return el;
  }
  function chartNow() { return snapshot().rows.find(row => row.id === sources.value); }
  function planned() {
    const frame = snapshot(), chart = chartNow();
    const min = $('regionMin').valueAsNumber, max = $('regionMax').valueAsNumber;
    return { frame, chart, min, max, plan: regionPlan(frame.bounds, min, max, chart, tileURL) };
  }
  function estimate() {
    try {
      const {plan} = planned();
      $('regionEstimate').textContent = plan.urls.length.toLocaleString() + ' tiles within chart coverage.';
    } catch(e) { $('regionEstimate').textContent = e.message; }
  }
  function setZoom() {
    const chart = chartNow();
    if (chart) {
      const z = clamp(Math.round(snapshot().zoom || 12), chart.minzoom, chart.maxzoom);
      $('regionMin').value = z; $('regionMax').value = Math.min(z + 1, chart.maxzoom);
    }
    estimate();
  }
  function reset() {
    const frame = snapshot();
    sources.replaceChildren();
    for (const chart of frame.rows.filter(c => c.available && c.serverCached && c.cacheable && c.kind !== 'style'))
      sources.add(new Option(chart.name, chart.id));
    if (Array.from(sources.options).some(o => o.value === frame.selected)) sources.value = frame.selected;
    setZoom();
    // Do not accept edits until the disclosure's asynchronous toggle has set the defaults.
    const available = Boolean(chartNow());
    for (const id of ['regionName', 'regionSource', 'regionMin', 'regionMax', 'regionSave', 'regionSeed'])
      $(id).disabled = !available;
    if (!available) $('regionEstimate').textContent = 'No compatible raster chart is available to save.';
  }
  const store = entry => localStorage.setItem(prefix + entry.id, JSON.stringify(entry));
  function entries() {
    return Object.keys(localStorage).filter(k => k.startsWith(prefix)).flatMap(k => {
      try { return [JSON.parse(localStorage.getItem(k))]; } catch { return []; }
    }).filter(r => r.server === snapshot().server);
  }
  function changedBuckets() {
    navigator.serviceWorker?.controller?.postMessage({type:'paloma-region-buckets'});
  }
  async function pi(server, path, body) {
    if (server !== snapshot().server) throw Error('Reconnect to the original Signal K server.');
    const response = await fetch(server + '/signalk/chart-tiles/cache/' + path, {
      method: body ? 'POST' : 'GET', headers: headers(!!body), cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      ...(body ? {body: JSON.stringify(body)} : {})
    });
    if (!response.ok) throw Error('Pi chart service HTTP ' + response.status + ' — ' + (await response.text()).slice(0, 120));
    return response.json();
  }
  async function download(r) {
    if (active) throw Error('Pause the active device download first.');
    if (!navigator.serviceWorker?.controller || !globalThis.caches) throw Error('Activate device caching to save this region.');
    const controller = new AbortController();
    active = {id:r.id, controller};
    try {
      const cache = await caches.open(prefix + r.id);
      changedBuckets();
      const {urls} = regionPlan(r.bounds, r.min, r.max, r.chart, tileURL);
      const result = await saveTiles(cache, urls, controller.signal, (saved, failed) => {
        message(r.name + ' · ' + saved + '/' + urls.length + ' on device' + (failed ? ' · ' + failed + ' missing' : ''));
      });
      if (result.error) message(result.saved + '/' + urls.length + ' saved. Retry missing tiles. ' + result.error);
    } finally { active = null; await render(); }
  }
  async function render() {
    const seq = ++latest;
    const nodes = [];
    const records = entries();
    let jobs;
    if (records.some(r => r.destination === 'Pi')) {
      try { jobs = await pi(snapshot().server, 'jobs'); } catch { /* status remains explicitly unknown */ }
    }
    for (const r of records) {
      const box = document.createElement('div'), label = document.createElement('div');
      box.append(label);
      let detail;
      if (r.destination === 'Pi') {
        const job = Array.isArray(jobs) && jobs.find(j => j.id === r.job && j.chartName === r.jobChart && j.regionName === r.jobArea);
        detail = job ? job.status + ' · ' + (job.cachedTiles + job.downloadedTiles) + '/' + job.totalTiles + ' tiles reported · ' + job.failedTiles + ' failed' : 'Job status unavailable';
      } else {
        let count;
        try {
          if (await caches.has(prefix + r.id)) count = (await (await caches.open(prefix + r.id)).keys()).length;
          else count = 0;
        } catch { /* Storage can be disabled by the browser */ }
        detail = count === undefined ? 'Storage unavailable' : count + '/' + r.total + ' saved';
        if (active?.id === r.id) box.append(button('Pause', () => active?.controller.abort()));
        else if (count !== r.total) box.append(button('Resume', async () => {
          await Promise.all([download(r), render()]);
        }));
      }
      label.textContent = r.name + ' · ' + r.chart.name + ' · z' + r.min + '–' + r.max + ' · ' + r.destination + ' · ' + detail;
      if (r.destination === 'Pi' || active?.id !== r.id) box.append(button(r.destination === 'Pi' ? 'Forget job' : 'Remove saved area', async () => {
        if (r.destination !== 'Pi') { await caches.delete(prefix + r.id); changedBuckets(); }
        localStorage.removeItem(prefix + r.id); await render();
      }));
      nodes.push(box);
    }
    if (seq === latest) list.replaceChildren(...nodes);
  }
  async function create(destination) {
    if (running) return;
    running = true;
    try {
      const { frame, chart, min, max, plan } = planned();
      const name = $('regionName').value.trim() || chart.name;
      const r = { id: globalThis.crypto.randomUUID?.() || String(Date.now()) + '-' + Math.random(), name,
        server:frame.server, chart, bounds:frame.bounds, min, max, total:plan.urls.length, destination };
      if (destination === 'Pi') {
        const job = await pi(frame.server, encodeURIComponent(chart.id), {action:'start', bbox:plan.bbox, minZoom:min, maxZoom:max});
        r.job = job.id; r.jobChart = job.chartName; r.jobArea = job.regionName;
        store(r); message('Pi download submitted.'); await render();
      } else {
        if (active || !navigator.serviceWorker?.controller || !globalThis.caches) throw Error('An active service worker and an idle device downloader are required.');
        store(r);
        await Promise.all([download(r), render()]);
      }
    } finally { running = false; }
  }
  for (const [id, target] of [['regionSave','Device'], ['regionSeed','Pi']])
    $(id).onclick = () => create(target).catch(e => message(e.message));
  sources.onchange = setZoom;
  $('regionMin').oninput = estimate; $('regionMax').oninput = estimate;
  panel.ontoggle = () => {
    clearInterval(timer);
    if (!panel.open) {
      // A reopen takes a new chart snapshot. A fast focus or click must not race it.
      for (const id of ['regionName', 'regionSource', 'regionMin', 'regionMax', 'regionSave', 'regionSeed'])
        $(id).disabled = true;
      return;
    }
    reset(); render().catch(e => message(e.message));
    timer = setInterval(() => { if (!document.hidden && panel.checkVisibility?.() !== false) render().catch(e => message(e.message)); }, 10000);
  };
}
