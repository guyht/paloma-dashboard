/* Browser registration diagnostics. Never changes trust, storage or tile rules. */
var PalomaDeviceCache = (function () {
  'use strict';
  function create(options) {
    var nav = options.navigator, sw = nav.serviceWorker, registration, pending, installing;
    var current = { state: 'idle', detail: 'Checking device cache…' };
    function set(state, detail) {
      current = { state: state, detail: detail };
      if (options.onChange) options.onChange(current);
    }
    function inspect() {
      if (sw.controller) set('controlled', 'Active on this page. Successful readable chart tiles can be saved; only retained tiles work offline.');
      else if (installing && installing.state === 'redundant' && registration && !registration.active && !registration.waiting) set('error', 'Offline shell installation failed. Check the connection and available device storage, then retry device caching.');
      else if (registration && registration.installing) set('installing', 'Installing the offline shell. Device tile caching is not active yet.');
      else if (registration && registration.waiting) set('waiting', 'Update waiting. Reload this page to activate device caching.');
      else if (registration && !registration.active) set('error', 'Offline shell installation failed: no active worker is available. Retry device caching.');
      else set('uncontrolled', 'Registered, but this page is not controlled yet. Reload to activate device caching.');
    }
    if (sw) sw.addEventListener('controllerchange', inspect);
    function start() {
      if (pending) return pending;
      if (!options.secure) { set('insecure', 'Device caching requires trusted HTTPS (localhost is also supported).'); return Promise.resolve(); }
      if (!sw) { set('unsupported', 'Service workers are unavailable in this browser. Device tile caching is disabled.'); return Promise.resolve(); }
      set('registering', 'Registering the offline shell…');
      pending = sw.register('sw.js').then(function (reg) {
        registration = reg;
        function watch() {
          if (reg.installing) { installing = reg.installing; installing.addEventListener('statechange', inspect); }
          inspect();
        }
        if (reg.addEventListener) reg.addEventListener('updatefound', watch);
        watch();
      }).catch(function (error) {
        set('error', (error.name || 'Error') + ': ' + (error.message || String(error)) +
          ' Device caching could not start. Certificate errors require a certificate trusted by this device.');
      }).finally(function () { pending = null; });
      return pending;
    }
    return { start: start, status: function () { return current; } };
  }
  return { create: create };
})();
