import './tailwind.css';
import { mount as mountUi } from 'svelte';
import PageTabs from './PageTabs.svelte';
import { startUsage } from './usage';
Object.assign(window,{ startPalomaUsage:startUsage });
import 'maplibre-gl/dist/maplibre-gl.css';
import './signalk';
import './chart';
import { setWorkerUrl } from 'maplibre-gl';
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { mountDepth } from './main.svelte';

setWorkerUrl(new URL(worker, import.meta.url).href);
const target = document.getElementById('depthCard');
if (!target) throw new Error('Missing depth instrument container');
Object.assign(window, { PalomaDepth: mountDepth(target) });

import { mountInstruments } from './instruments/mount.svelte';
Object.assign(window, { PalomaInstruments: mountInstruments() });

// The shared TimeAxis is used by two surfaces: the weather overlay (module
// side) and history playback (public/history.js, a classic script that runs
// before this bundle). Exposing the class lets both mount the same component
// with host 'weather' or 'history' instead of a second axis implementation.
import { TimeAxis } from './time-axis';
Object.assign(window, { PalomaTimeAxis: TimeAxis });

// Page navigation: standard bits-ui tabs, mounted into the shell.
const tabHost = document.getElementById('pageTabs');
if (tabHost) {
  mountUi(PageTabs, { target: tabHost, props: {
    pages: [{ id: 'chart', label: 'Chart' }, { id: 'energy', label: 'Energy' }, { id: 'vessel', label: 'Vessel' }],
    value: 'chart'
  } });
}
