// Cross-origin isolation where the host cannot set response headers (GitHub Pages and other static hosts). The live
// engine shares memory between its worker and the audio worklet, which browsers allow only on a cross-origin-isolated
// page (src/transport/live.ts refuses to open otherwise). Loaded by a page, this file registers itself as the service
// worker of docs/, its folder, so it covers both instrument sites, and reloads once that worker controls the page; as
// the service worker, it adds COOP and COEP to every same-origin response. Where the server sends the headers itself
// (`make start`), nothing is registered.
// The same approach as defuss-drum-machine's docs/coi.js. HYPOTHESIS: on a host without the headers this page is
// isolated after one reload, as that project's tests/docs/browser.py verified for its copy; falsifier: serve
// docs/ without COOP and COEP and read crossOriginIsolated after the reload.
if (typeof window === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (e) => {
    const request = e.request;
    if (new URL(request.url).origin !== self.location.origin) return;
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
    e.respondWith(
      fetch(request).then((response) => {
        if (response.status === 0) return response;
        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }),
    );
  });
} else if (window.crossOriginIsolated) {
  sessionStorage.removeItem('defuss.coiReload');
} else if (window.isSecureContext && navigator.serviceWorker) {
  // One reload per tab session: if the page is still not isolated after it, the browser ignores the worker's headers.
  const reload = () => {
    if (sessionStorage.getItem('defuss.coiReload')) return;
    sessionStorage.setItem('defuss.coiReload', '1');
    location.reload();
  };
  navigator.serviceWorker.register(document.currentScript.src).then(
    () => (navigator.serviceWorker.controller ? reload() : navigator.serviceWorker.addEventListener('controllerchange', reload)),
    () => {},
  );
}
