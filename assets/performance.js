/* Progressive enhancement: text/navigation first; optional work when useful. */
(() => {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const constrainedNetwork = !!connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '');
  const lowPower = (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  const lite = !!(constrainedNetwork || lowPower);
  document.documentElement.dataset.performance = lite ? 'lite' : 'standard';

  const idle = callback => {
    if ('requestIdleCallback' in window) return window.requestIdleCallback(callback, {timeout: 1200});
    return window.setTimeout(callback, 150);
  };
  function whenNear(element, callback, margin = '240px 0px') {
    if (!element) return;
    if (!('IntersectionObserver' in window)) { idle(callback); return; }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      callback();
    }, {rootMargin: margin});
    observer.observe(element);
  }

  const resources = new Map();
  function loadResource(url, kind = 'script') {
    if (resources.has(url)) return resources.get(url);
    const promise = new Promise((resolve, reject) => {
      const node = document.createElement(kind === 'style' ? 'link' : 'script');
      let timer;
      const finish = error => {
        window.clearTimeout(timer);
        node.onload = node.onerror = null;
        if (error) { node.remove(); reject(error); } else resolve();
      };
      node.onload = () => finish();
      node.onerror = () => finish(new Error(`Unable to load ${url}`));
      if (kind === 'style') { node.rel = 'stylesheet'; node.href = url; }
      else { node.src = url; node.async = true; }
      timer = window.setTimeout(() => finish(new Error(`Timed out loading ${url}`)), 15000);
      document.head.appendChild(node);
    });
    resources.set(url, promise);
    promise.catch(() => { if (resources.get(url) === promise) resources.delete(url); });
    return promise;
  }

  let mapPromise = null;
  function loadMap() {
    if (mapPromise) return mapPromise;
    mapPromise = (async () => {
      const css = loadResource('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css', 'style');
      // Catch immediately: stylesheet failures must not create unhandled rejections.
      const leaflet = window.L ? Promise.resolve() :
        loadResource('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js');
      await Promise.all([css, leaflet]);
      if (!window.L) throw new Error('Leaflet did not initialize.');
      if (!lite && !window.L.markerClusterGroup) {
        try {
          await Promise.all([
            loadResource('https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.css', 'style'),
            loadResource('https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js')
          ]);
        } catch (error) { console.warn('Map clustering unavailable; using ordinary markers.', error); }
      }
    })();
    mapPromise.catch(() => { mapPromise = null; });
    return mapPromise;
  }

  window.florencePerformance = {lite, constrainedNetwork, idle, whenNear, loadMap};

  const canvas = document.getElementById('hero-particles');
  if (canvas) {
    // Two frames give static content a chance to paint before decoration starts.
    requestAnimationFrame(() => requestAnimationFrame(() => idle(() => {
      loadResource('assets/hero-particles.js?v=20261231perf1').catch(error => console.warn(error));
    })));
  }
})();
