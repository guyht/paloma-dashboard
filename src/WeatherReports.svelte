<script lang="ts">
  import { Radar, Zap, RadioTower } from '@lucide/svelte';
  import type { ChartSession } from './chart-session.svelte';
  import type { Point } from './traffic';
  import { weatherTime } from './weather';
  import { radarScans, lightningTime, nearbyReports } from './marine-reports';
  let {
    tab = $bindable(),
    session,
    point,
    now,
    onreport,
    measuredWind,
  }: {
    tab: string;
    session: ChartSession;
    point?: Point;
    now: number;
    onreport: () => void;
    measuredWind?: number;
  } = $props();
  let error = $state(false),
    lightning = $state<{ url: string; time: number }>(),
    reports = $state('');
  $effect(() => () => {
    session.scans = [];
    session.radarPending = false;
  });
  const options = [
    ['Radar', Radar],
    ['Lightning', Zap],
    ['Stations', RadioTower],
  ] as const;

  let sector = $state('cam');
  const bucket = $derived(Math.floor(now / 300000));
  const minute = $derived(Math.floor(now / 60000) * 60000);
  const nearby = $derived(point ? nearbyReports(reports, point, minute) : []);
  $effect(() => {
    const mode = tab,
      area = sector;
    void bucket;
    error = false;
    session.radarPending = mode === 'Radar';
    if (mode !== 'Radar') session.scans = [];
    lightning = undefined;
    reports = '';
    if (!mode) return;
    const c = new AbortController();
    const signal = AbortSignal.any([c.signal, AbortSignal.timeout(12000)]);
    let url = '';
    async function update() {
      const endpoint =
        mode === 'Radar'
          ? 'https://api.rainviewer.com/public/weather-maps.json'
          : mode === 'Lightning'
            ? 'https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/' +
              area +
              '/EXTENT3/1000x1000.jpg'
            : 'weather/ndbc.txt';
      const r = await fetch(endpoint, {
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
      } else if (mode === 'Lightning') {
        const bytes = await r.arrayBuffer();
        signal.throwIfAborted();
        const time = lightningTime(bytes);
        if (Date.now() - time > 3600000 || time > Date.now()) throw Error();
        url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        lightning = { url, time };
      } else {
        const text = await r.text();
        signal.throwIfAborted();
        if (!text.startsWith('#STN')) throw Error();
        reports = text;
      }
    }
    void update()
      .catch(() => {
        if (!c.signal.aborted) error = true;
      })
      .finally(() => {
        if (!c.signal.aborted) session.radarPending = false;
      });
    return () => {
      c.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });
</script>

<div class="reports">
  <div class="tools">
    {#each options as [name, Icon]}
      <button
        aria-pressed={tab === name}
        onclick={() => {
          tab = tab === name ? '' : name;
          if (tab) onreport();
        }}
      >
        <Icon size={16} />{name}
      </button>
    {/each}
  </div>
  {#if tab}
    {#if tab === 'Stations'}
      <p>
        Boat · true wind {measuredWind !== undefined
          ? ((measuredWind * 3.6) / 1.852).toFixed(1) + ' kn'
          : 'unavailable'}
      </p>
      {#each nearby as r}
        <p>
          <a
            href={'https://www.ndbc.noaa.gov/station_page.php?station=' + r.id}
            target="_blank"
            rel="noreferrer"
          >
            NOAA {r.id}
          </a>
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
              : reports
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
      <select aria-label="GOES region" bind:value={sector}>
        <option value="cam">Central America</option><option value="car">
          Caribbean
        </option>
      </select>
      {#if lightning}
        <p>
          NOAA GOES-19 · {weatherTime(lightning.time)}<br />Flash extent density
          · regional satellite view
        </p>
        <a href={lightning.url} target="_blank" rel="noreferrer">
          <img src={lightning.url} alt="GOES lightning flash density" />
        </a>
      {:else}<p>
          {error
            ? 'No recent lightning image available'
            : 'Loading lightning image…'}
        </p>{/if}
      <a
        href={'https://www.star.nesdis.noaa.gov/GOES/sector_band.php?sat=G19&sector=' +
          sector +
          '&band=EXTENT3&length=12'}
        target="_blank"
        rel="noreferrer"
      >
        NOAA lightning loop ↗
      </a>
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
  .tools {
    display: flex;
    gap: 4px;
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font: inherit;
    font-weight: 600;
    flex: auto;
    min-height: 42px;
    cursor: pointer;
    border: 1px solid #64938d66;
    border-radius: 8px;
    color: inherit;
    background: transparent;
  }
  button[aria-pressed='true'] {
    background: #125f60;
    color: white;
  }
  img {
    width: 100%;
    border-radius: 8px;
  }
  a {
    color: inherit;
  }
  p {
    margin: 6px 0;
  }
</style>
