import './theme.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/chivo-mono/400.css';
import { mount } from 'svelte';
import { setWorkerUrl } from 'maplibre-gl';
// Resolved from this bundle, so it works under /next/ and at the root alike.

// MapLibre renders vector sources only through its worker. Without this the map
// paints raster image sources and silently draws no GeoJSON at all.
setWorkerUrl(new URL('maplibre-gl-worker.mjs', import.meta.url).href);
import Shell from './Shell.svelte';
import { helm, tick } from './state.svelte';
import { signalk } from '../lib/signalk/client';

tick();
setInterval(() => tick(), 15000);

const target = document.getElementById('app');
if (target) mount(Shell, { target });

// One connection for the whole app. The chip reflects whether deltas are
// actually arriving, not whether a socket was opened.
signalk.subscribe(() => { helm.connected = signalk.hasData; });
signalk.connect();
