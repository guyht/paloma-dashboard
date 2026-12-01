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
