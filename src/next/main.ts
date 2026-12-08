import './theme.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/chivo-mono/400.css';
import { mount } from 'svelte';
import Shell from './Shell.svelte';
import { helm, tick } from './state.svelte';

tick();
setInterval(() => tick(), 15000);

const target = document.getElementById('app');
if (target) mount(Shell, { target });

// The shell is the only thing on screen until the data layer lands.
helm.connected = false;
