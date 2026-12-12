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
    instant,
    onhour,
    measuredWind,
  }: {
    tab: string;
    session: ChartSession;
    point?: Point;
    now: number;
    instant?: number;
    onhour: (h: number) => void;
    measuredWind?: number;
  } = $props();
  let error = $state(false),
    lightning = $state<{ url: string; time: number }>(),
    reports = $state('');
  const options = [
    ['Radar', Radar],
    ['Lightning', Zap],
    ['Stations', RadioTower],
  ] as const;
  let scans = $state.raw<ReturnType<typeof radarScans>>([]);
  let sector = $state('cam');
  const bucket = $derived(Math.floor(now / 300000));
  const minute = $derived(Math.floor(now / 60000) * 60000);
  const nearby = $derived(point ? nearbyReports(reports, point, minute) : []);
  $effect(() => {
    const mode = tab,
      area = sector;
    void bucket;
    error = false;
    session.radar = undefined;
    scans = [];
    lightning = undefined;
    reports = '';
    if (!mode || instant !== undefined) return;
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
        scans = frames;
        session.radar = frames.at(-1);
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
    void update().catch(() => {
      if (!c.signal.aborted) error = true;
    });
    return () => {
      c.abort();
      session.radar = undefined;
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
          if (tab) onhour(0);
        }}
      >
        <Icon size={16} />{name}
      </button>
    {/each}
  </div>
  {#if tab}
    {#if instant !== undefined}<button onclick={() => onhour(0)}>
        Return to now for observations
      </button>
    {:else if tab === 'Stations'}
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
      <p>
        {error
          ? 'No recent radar available'
          : session.radar
            ? 'RainViewer · ' + weatherTime(session.radar.time)
            : 'Loading radar…'}
      </p>
      {#if session.radar && scans.length > 1}
        <div class="scans">
          <input
            type="range"
            aria-label="Radar scan"
            min="0"
            max={scans.length - 1}
            value={scans.indexOf(session.radar)}
            oninput={(event) =>
              (session.radar = scans[event.currentTarget.valueAsNumber])}
          />
          <button
            disabled={!session.radar.historical}
            onclick={() => (session.radar = scans.at(-1))}
          >
            Latest
          </button>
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
  .scans {
    display: flex;
    gap: 10px;
    align-items: center;
    margin-block: 6px;
  }
  .scans input {
    flex: 1;
    min-width: 0;
    height: 40px;
    accent-color: #267d77;
  }
  .scans button {
    flex: 0 0 74px;
  }
  .scans button:disabled {
    opacity: 0.6;
  }
  .reports {
    padding-block: 7px;
    border-block: 1px solid #80969745;
    margin: 6px 0;
    font-size: 13px;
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
