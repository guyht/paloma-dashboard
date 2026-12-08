import './theme.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/chivo-mono/400.css';
import { mount } from 'svelte';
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
