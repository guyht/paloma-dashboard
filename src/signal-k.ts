// This temporary deployment reads Paloma's instruments directly. Charts,
// forecast grids and the offline shell always stay with the webapp.
const openPlotter = 'https://paloma.manee-beaufort.ts.net:3000';

export function vesselConnection(readOnly: boolean) {
  return {
    readOnly,
    stream(page: string) {
      const url = new URL('/signalk/v1/stream?subscribe=none', readOnly ? openPlotter : page);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      return url;
    },
    async request(path: string, options: RequestInit = {}) {
      if (!readOnly) return fetch(path, options);
      if ((options.method ?? 'GET').toUpperCase() !== 'GET')
        throw Error('OpenPlotter is read-only.');
      const url = new URL(path, openPlotter);
      if (url.origin !== openPlotter ||
          !(url.pathname.startsWith('/signalk/') || url.pathname === '/plugins/hoekens-anchor-alarm/sessions'))
        throw Error('Unexpected OpenPlotter endpoint');
      return fetch(url, {
        signal: options.signal,
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      });
    },
  };
}

export const signalK = vesselConnection(import.meta.env?.VITE_PALOMA_OPENPLOTTER === '1');
