import { mount } from 'svelte';
import App from './App.svelte';
import './fonts.css';
import './helm.css';
import './responsive.css';
mount(App, { target: document.getElementById('app')! });

if (
  import.meta.env.PROD &&
  window.isSecureContext &&
  'serviceWorker' in navigator
) {
  navigator.serviceWorker.register('./helm-sw.js').catch((error) => {
    console.warn('Offline shell unavailable', error);
  });
}