import { mount } from 'svelte';
import App from './App.svelte';
import './helm.css';
mount(App, { target: document.getElementById('app')! });
