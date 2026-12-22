<script lang="ts">
  import { observation } from './observation-cache';
  import type { ChartSession } from './chart-session.svelte';
  import type { Point } from './traffic';
  import { weatherTime } from './weather';
  import { radarScans, nearbyReports, regionalWind } from './marine-reports';
  let {
    tab,
    session,
    point,
    now,
    measuredWind,
    climate,
  }: {
    tab: string;
    session: ChartSession;
    point?: Point;
    now: number;
    measuredWind?: number;
    climate: string;
  } = $props();
  let error = $state(false),
    reports = $state('');
  let regional = $state<Awaited<ReturnType<typeof regionalWind>>>();
  $effect(() => () => {
    session.scans = [];
    session.radarPending = false;
  });
  const bucket = $derived(Math.floor(now / 300000));
  const minute = $derived(Math.floor(now / 60000) * 60000);
  const nearby = $derived(point ? regional?.(point, minute) ?? nearbyReports(reports, point, minute) : []);
  $effect(() => {
    const mode = tab;
    void bucket;
    error = false;
    session.radarPending = mode === 'Radar';
    if (mode !== 'Radar') session.scans = [];
    reports = '';
    regional = undefined;
    if (!mode || mode==='Lightning') return;
    const c = new AbortController();
    const requestSignal = () => AbortSignal.any([c.signal, AbortSignal.timeout(12000)]);
    async function update() {
      const signal = requestSignal();
      const endpoint =
        mode === 'Radar'
          ? 'https://api.rainviewer.com/public/weather-maps.json'
            : 'weather/ndbc.txt';
      const r = observation(new URL(endpoint, document.baseURI).href, 'stations') ?? await fetch(endpoint, {
        signal,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      if (!r.ok) throw Error();
      if (mode === 'Radar') {
        const data = await r.json();
        signal.throwIfAborted();
        const frames = radarScans(data, Date.now());
        const scan = session.radar;
        const previous = scan?.historical
          ? frames.findIndex((f) => f.time === scan.time)
          : -1;
        session.scans = frames;
        session.scanIndex = previous < 0 ? frames.length - 1 : previous;
      } else {
        const text = await r.text();
        signal.throwIfAborted();
        if (!text.startsWith('#STN')) throw Error();
        reports = text;
      }
    }
    void update()
      .catch(async () => {
        if (mode === 'Stations' && !c.signal.aborted) {
          const fallbackSignal = requestSignal();
          const lookup = await regionalWind(fallbackSignal).catch(() => undefined);
          if (!fallbackSignal.aborted && lookup) {
            regional = lookup;
            return;
          }
        }
        if (!c.signal.aborted) error = true;
      })
      .finally(() => {
        if (!c.signal.aborted) session.radarPending = false;
      });
    return () => {
      c.abort();
    };
  });
</script>

<div class="reports">
  {#if tab}
    {#if tab === 'Stations'}
      <p>
        <b>Onboard now</b> · true wind {measuredWind !== undefined
          ? ((measuredWind * 3.6) / 1.852).toFixed(1) + ' kn'
          : 'unavailable'}
        {#if climate}<br />{climate}{/if}
      </p>
      <b>Regional reports</b>
      {#each nearby as r}
        <p>
          {#if r.airport}METAR {r.id}{:else}<a
            href={'https://www.ndbc.noaa.gov/station_page.php?station=' + r.id}
            target="_blank"
            rel="noreferrer"
          >
            NOAA {r.id}
          </a>{/if}
          · {Math.round(r.distance)} nm · {Math.floor(
            (minute - r.time) / 60000,
          )} min ago · {weatherTime(r.time)}<br />
          {#if r.wind !== undefined}Wind {r.wind} kn {r.direction !== undefined
              ? 'from ' + r.direction + '°'
              : ''}
            {r.gust !== undefined ? '· gust ' + r.gust + ' kn' : ''}{/if}
          {#if r.waves !== undefined}
            · Sea {r.waves} m {r.period ? r.period + ' s' : ''}{/if}
        </p>
      {:else}
        <p>
          {error
            ? 'Station file unavailable'
            : !point
              ? 'Pick a position'
              : reports || regional
                ? 'No reports within 500 nm in the last 2 h'
                : 'Loading stations…'}
        </p>
      {/each}
      <a href="https://www.ndbc.noaa.gov/" target="_blank" rel="noreferrer">
        NOAA buoy map ↗
      </a>
    {:else if tab === 'Radar'}
      <p
        class:scanTime={session.radar && now < session.radar.expires && !error}
      >
        {session.radar && now < session.radar.expires
          ? 'RainViewer · ' +
            weatherTime(session.radar.time) +
            (error ? ' · Refresh failed' : '')
          : session.radarPending
            ? 'Loading radar…'
            : 'No recent radar available'}
      </p>
      {#if session.radar && now < session.radar.expires}
        <div
          class="reflectivity"
          role="group"
          aria-label="Rain reflectivity in dBZ"
        >
          <div><b>Rain · dBZ</b><span>Weak to strong</span></div>
          <div class="scale"></div>
          <div class="ticks">
            {#each [15, 25, 35, 45, 55, 65] as value}<span>{value}</span>{/each}
          </div>
        </div>
      {/if}
      <small>
        Shaded areas lack coverage. A blank map cannot rule out rain. <a
          href="https://www.rainviewer.com/"
          target="_blank"
          rel="noreferrer"
        >
          RainViewer
        </a>
      </small>
    {:else}
      <p><b>Lightning · GOES-East</b></p>
      <p>Each bolt marks a satellite flash in the three minutes ending at the selected time. Zoom in to separate nearby flashes.</p>
      <p>White · under 1 min &nbsp; Gold · 1–2 min &nbsp; Orange · 2–3 min</p>
      <p>Drag back up to two hours. Play starts 15 minutes back from Live or resumes from your selection.</p>
      <p>Updates every 20 seconds while open. Gaps indicate missing observations. Flash locations are approximate and include in-cloud lightning. A blank map cannot rule out lightning.</p>
      <a href="https://www.nesdis.noaa.gov/our-satellites/currently-flying/goes-east-west/geostationary-lightning-mapper-glm" target="_blank" rel="noreferrer">NOAA GLM ↗</a>
      · <a href="./h5wasm-LICENSE.txt" target="_blank" rel="noreferrer">NIST h5wasm</a>
    {/if}
  {/if}
</div>

<style>
  .reports {
    padding-block: 7px;
    border-block: 1px solid #80969745;
    margin: 6px 0;
    font-size: 13px;
  }
  @media (max-width: 850px) and (orientation: portrait) {
    .reports {
      margin: 4px 0;
      padding-block: 0;
      border: 0;
    }
  }
  .reflectivity {
    margin: 8px 0;
    padding: 9px 12px;
    border-radius: 8px;
    background: #10252b;
    color: #e2efef;
    font-size: 12px;
  }
  .reflectivity div {
    display: flex;
    justify-content: space-between;
  }
  .ticks {
    font: 11px var(--font-mono);
  }
  /* RainViewer Universal Blue (scheme 2), rain only, 15–65 dBZ in 5 dBZ steps.
     https://www.rainviewer.com/files/rainviewer_api_colors_table.csv */
  .scale {
    height: 9px;
    border-radius: 3px;
    margin: 6px 0 3px;
    background: linear-gradient(
      to right,
      #88ddee,
      #00a3e0,
      #0077aa,
      #005588,
      #ffee00,
      #ffaa00,
      #ff4400,
      #c10000,
      #ffaaff,
      #ff77ff,
      #fff
    );
  }
  @media (max-width: 850px) and (orientation: portrait) {
    /* The transport already displays the selected scan time. */
    .scanTime,
    .reflectivity div:first-child span {
      display: none;
    }
    .reflectivity {
      display: grid;
      grid-template-columns: auto 1fr;
      align-items: center;
      column-gap: 10px;
      padding: 5px 9px;
      margin: 6px 0;
    }
    .reflectivity div:first-child {
      grid-row: span 2;
    }
    .scale {
      margin: 0 0 2px;
    }
  }
  a {
    color: inherit;
  }
  p {
    margin: 6px 0;
  }
</style>